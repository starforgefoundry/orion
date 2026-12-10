import type {
  ClosureConflicts,
  HoursExceptionDto,
  ShiftConflict,
  SquareHoursSyncStatus,
} from '$lib/remotes/dtos/hours.dto';
import { BaseService } from '$lib/server/services/base.service';
import { forEachSettled, runInBackground } from '$lib/server/utils/background';
import { StaffCalendarSync } from '$lib/server/utils/staff-calendar';
import { singleFlight } from '$lib/server/utils/single-flight';
import type { ShiftChange } from '$lib/server/db/schema';
import { NotFoundError } from '$lib/errors';
import {
  CAR_BAY_TIER,
  CAR_BAY_TIER_NAMES,
  formatPeriod as formatCarBayPeriod,
} from '$lib/utils/car-bay';
import {
  dayHours,
  formatPeriods,
  formatPeriodShort,
  formatPeriodTime,
  HOURS_AREA,
  uncoveredPeriods,
  weekdayOf,
  type HoursException,
  type WeeklyHours,
} from '$lib/utils/hours';
import { datesBetween, shiftsOn, type DatedShift } from '$lib/utils/shifts';
import { SPACE_NAME, SPACE_ZONE, spaceDate } from '$lib/utils/space';
import { toShiftChangeView, toWeeklyShiftView } from '$lib/server/repositories/shift.repository';
import { DateTime } from 'luxon';

/** Square shows one week of hours, so Orion sends the next 7 days each night. */
const SQUARE_DAYS = 7;
const SQUARE_NO_LOCATION_MESSAGE = 'Choose a Square location in Settings first';
const DAY_LABEL_FORMAT = 'EEE, MMM d';
/** How far ahead the public hours calendar shows. */
const HOURS_CALENDAR_DAYS = 60;
const HOURS_CALENDAR_SETTING = 'hoursCalendar' as const;
const HOURS_CALENDAR_SUMMARY = `${SPACE_NAME} Hours`;
const HOURS_CALENDAR_DESCRIPTION = `Open hours and holidays at ${SPACE_NAME}.`;

type TimeRange = { startAt: DateTime; endAt: DateTime };

function startOfSpaceDay(date: string) {
  return DateTime.fromISO(date, { zone: SPACE_ZONE }).startOf('day');
}

/** The parts of `range` that no item in `taken` covers. */
function freeRanges(range: TimeRange, taken: TimeRange[]): TimeRange[] {
  const free: TimeRange[] = [];
  let cursor = range.startAt;
  for (const block of taken.toSorted((a, b) => a.startAt.toMillis() - b.startAt.toMillis())) {
    if (block.endAt <= cursor || block.startAt >= range.endAt) continue;
    if (block.startAt > cursor) free.push({ startAt: cursor, endAt: block.startAt });
    if (block.endAt > cursor) cursor = block.endAt;
  }
  if (cursor < range.endAt) free.push({ startAt: cursor, endAt: range.endAt });
  return free;
}

function spaceTime(date: string, time: string) {
  return DateTime.fromISO(`${date}T${time}`, { zone: SPACE_ZONE });
}

/**
 * Whether the time range falls outside the exception's open hours on any of its days.
 * A booking that runs overnight only needs the open hours of each day it covers.
 * With `spansGaps`, the range can cover the closed gaps between a day's open periods.
 */
function isOutsideHours(range: TimeRange, exception: HoursExceptionDto, spansGaps = false) {
  return datesBetween(exception.startDate, exception.endDate).some((date) => {
    const dayStart = startOfSpaceDay(date);
    const dayEnd = dayStart.plus({ days: 1 });
    if (range.endAt <= dayStart || range.startAt >= dayEnd) return false;
    if (exception.periods.length === 0) return true;
    const open = exception.periods
      .map((period) => ({
        startAt: spaceTime(date, period.start),
        endAt: spaceTime(date, period.end),
      }))
      .toSorted((a, b) => a.startAt.toMillis() - b.startAt.toMillis());
    const firstOpen = open[0].startAt;
    const lastClose = open.at(-1)!.endAt;
    const start = range.startAt < dayStart ? firstOpen : range.startAt;
    const end = range.endAt > dayEnd ? lastClose : range.endAt;
    if (start >= end) return false;
    const allowed = spansGaps ? [{ startAt: firstOpen, endAt: lastClose }] : open;
    return !allowed.some((period) => period.startAt <= start && end <= period.endAt);
  });
}

function dayLabel(date: string) {
  return DateTime.fromISO(date).toFormat(DAY_LABEL_FORMAT);
}

export class HoursService extends BaseService {
  async getWeeklyHours() {
    return await this.settingsRepository.getSetting('spaceHours');
  }

  async setWeeklyHours(weekly: WeeklyHours) {
    await this.settingsRepository.setSetting('spaceHours', weekly);
    this.publishInBackground();
    return weekly;
  }

  async getUpcomingExceptions(now: DateTime = DateTime.now()) {
    return await this.hoursRepository.getExceptionsFrom(spaceDate(now));
  }

  async getSquareSyncStatus() {
    return await this.settingsRepository.getSetting('squareHoursSync');
  }

  /** Saves the exception, then closes the car bay and cancels shifts as it says. */
  async saveException(dto: HoursExceptionDto, cancelShifts: boolean, staffEmail: string) {
    const { id, ...fields } = dto;
    // One exception per day keeps every page, Square and the calendars on the same hours.
    const exception = await this.hoursRepository.saveExceptionAlone(id, fields, staffEmail);
    if (!exception) throw new NotFoundError('Holiday hours not found');

    await this.syncCarBayClosures(exception, staffEmail);
    if (cancelShifts) await this.cancelShifts(exception);
    this.publishInBackground();
    return exception;
  }

  async deleteException(id: string) {
    const exception = await this.hoursRepository.deleteException(id);
    if (!exception) throw new NotFoundError('Holiday hours not found');
    this.publishInBackground();
    return exception;
  }

  /** Bookings, classes and shifts that the exception closes. Nothing changes. */
  async getConflicts(exception: HoursExceptionDto): Promise<ClosureConflicts> {
    const [carBay, classes, shifts] = await Promise.all([
      this.carBayConflicts(exception),
      this.classConflicts(exception),
      this.shiftConflicts(exception),
    ]);
    return { carBay, classes, shifts };
  }

  /** Bookings and classes on closed days that staff still need to cancel or move. */
  async getNeedsAttention(now: DateTime = DateTime.now()) {
    const exceptions = await this.getUpcomingExceptions(now);
    const conflicts = await Promise.all(
      exceptions.map((exception) => this.getConflicts(exception)),
    );
    const unique = <T extends { id: string }>(items: T[]) => [
      ...new Map(items.map((item) => [item.id, item])).values(),
    ];
    return {
      carBay: unique(conflicts.flatMap((item) => item.carBay)),
      classes: unique(conflicts.flatMap((item) => item.classes)),
      shifts: [],
    } satisfies ClosureConflicts;
  }

  /** Sends the hours to Square and to the hours calendar. The nightly job also calls this. */
  async publishHours(now: DateTime = DateTime.now()) {
    await Promise.all([this.syncSquare(now), this.syncHoursCalendar(now)]);
  }

  private publishInBackground() {
    runInBackground(this.publishHours(), 'publish hours to Square and Google Calendar');
  }

  /** Sends the next 7 days of hours to Square as its weekly hours. */
  async syncSquare(now: DateTime = DateTime.now()): Promise<SquareHoursSyncStatus> {
    const status = await this.pushHoursToSquare(now);
    await this.settingsRepository.setSetting('squareHoursSync', status);
    return status;
  }

  private async pushHoursToSquare(now: DateTime): Promise<SquareHoursSyncStatus> {
    const syncedAt = now.toISO()!;
    const { locationId } = await this.settingsRepository.getSetting('printRequestSquare');
    if (!locationId) return { syncedAt, ok: false, message: SQUARE_NO_LOCATION_MESSAGE };

    const today = spaceDate(now);
    const lastDay = DateTime.fromISO(today)
      .plus({ days: SQUARE_DAYS - 1 })
      .toISODate()!;
    const [weekly, exceptions] = await Promise.all([
      this.getWeeklyHours(),
      this.hoursRepository.getExceptionsInRange(today, lastDay),
    ]);
    const periods = datesBetween(today, lastDay).flatMap((date) =>
      dayHours(weekly, exceptions, date).periods.map((period) => ({
        dayOfWeek: weekdayOf(date),
        startLocalTime: period.start,
        endLocalTime: period.end,
      })),
    );

    try {
      await this.squareRepository.updateLocationHours(locationId, periods);
      return { syncedAt, ok: true, message: '' };
    } catch (error) {
      console.error('Failed to send hours to Square:', error);
      return { syncedAt, ok: false, message: 'Square did not accept the hours' };
    }
  }

  private async syncCarBayClosures(exception: HoursException, staffEmail: string) {
    if (!exception.closedAreas.includes(HOURS_AREA.CAR_BAY)) {
      await this.carBayRepository.replaceExceptionClosures(exception.id, []);
      return;
    }
    const range = {
      startAt: startOfSpaceDay(exception.startDate),
      endAt: startOfSpaceDay(exception.endDate).plus({ days: 1 }),
    };
    const manual = await this.carBayRepository.getManualClosuresInRange(range.startAt, range.endAt);
    const pieces = freeRanges(range, manual);
    await this.carBayRepository.replaceExceptionClosures(
      exception.id,
      pieces.map((piece) => ({ ...piece, reason: exception.name, createdByEmail: staffEmail })),
    );
  }

  /** All bookings when the car bay closes. Otherwise the ones outside the special hours. */
  private async carBayConflicts(exception: HoursExceptionDto) {
    const bookings = await this.carBayRepository.getConfirmedInRange(
      startOfSpaceDay(exception.startDate),
      startOfSpaceDay(exception.endDate).plus({ days: 1 }),
    );
    const closed = exception.closedAreas.includes(HOURS_AREA.CAR_BAY);
    const affected = closed
      ? bookings
      : bookings.filter((booking) =>
          isOutsideHours(booking, exception, booking.tier === CAR_BAY_TIER.FULL_DAY),
        );
    return affected.map((booking) => ({
      id: booking.id,
      name: booking.customerName,
      phone: booking.customerPhone,
      email: booking.customerEmail,
      when: formatCarBayPeriod(booking),
      tier: CAR_BAY_TIER_NAMES[booking.tier],
    }));
  }

  private async classConflicts(exception: HoursExceptionDto) {
    const instances = await this.classRepository.getScheduledWithBookingsInRange(
      exception.startDate,
      exception.endDate,
    );
    const closed = exception.closedAreas.includes(HOURS_AREA.CLASSES);
    const affected = closed
      ? instances
      : instances.filter((instance) => {
          const startAt = spaceTime(instance.date, instance.startTime);
          const endAt = startAt.plus({ minutes: instance.durationMinutes });
          return isOutsideHours({ startAt, endAt }, exception);
        });
    return affected.map((instance) => ({
      id: instance.id,
      name: instance.className,
      when: `${dayLabel(instance.date)}, ${formatPeriodTime(instance.startTime)}`,
      attendees: instance.bookings.map((booking) => ({
        name: booking.customerName,
        phone: booking.customerPhone,
        email: booking.customerEmail,
        quantity: booking.quantity,
      })),
    }));
  }

  /** Shifts on the exception's days that fall outside its open hours. */
  private async shiftsOutsideHours(exception: HoursExceptionDto): Promise<DatedShift[]> {
    const [weekly, changes] = await Promise.all([
      this.shiftRepository.getWeeklyShiftsInRange(exception.startDate, exception.endDate),
      this.shiftRepository.getChangesInRange(exception.startDate, exception.endDate),
    ]);
    const weeklyViews = weekly.map(toWeeklyShiftView);
    const changeViews = changes.map(toShiftChangeView);
    return datesBetween(exception.startDate, exception.endDate).flatMap((date) =>
      shiftsOn(date, weeklyViews, changeViews).filter(
        (shift) => uncoveredPeriods([shift.period], exception.periods).length > 0,
      ),
    );
  }

  private async shiftConflicts(exception: HoursExceptionDto): Promise<ShiftConflict[]> {
    const [shifts, users] = await Promise.all([
      this.shiftsOutsideHours(exception),
      this.userRepository.getAll(),
    ]);
    const nameOf = (email: string) => users.find((user) => user.email === email)?.name ?? email;
    return shifts.map((shift) => ({
      id: shift.id,
      staffName: nameOf(shift.staffEmail),
      when: `${dayLabel(shift.date)}, ${formatPeriodShort(shift.period)}`,
    }));
  }

  private async cancelShifts(exception: HoursException) {
    const shifts = await this.shiftsOutsideHours(exception);
    const calendar = new StaffCalendarSync(this);
    const weeklyShiftIds = new Set<string>();
    const removedChanges: ShiftChange[] = [];
    for (const shift of shifts) {
      if (shift.weeklyShiftId) {
        await this.shiftRepository.upsertChange({
          date: shift.date,
          weeklyShiftId: shift.weeklyShiftId,
          staffEmail: shift.staffEmail,
          startTime: shift.period.start,
          endTime: shift.period.end,
          isRemoved: true,
        });
        weeklyShiftIds.add(shift.weeklyShiftId);
      } else if (shift.changeId) {
        const removed = await this.shiftRepository.deleteChange(shift.changeId);
        if (removed) removedChanges.push(removed);
      }
    }
    runInBackground(
      Promise.all([
        ...[...weeklyShiftIds].map((id) => calendar.syncWeeklyShift(id)),
        ...removedChanges.map((change) => calendar.removeChange(change)),
      ]),
      'sync canceled shifts to Google Calendar',
    );
  }

  /** The "add to Google Calendar" link for the public hours calendar. Null without Google. */
  async getHoursCalendarLink(now: DateTime = DateTime.now()) {
    if (!this.googleCalendarRepository.isConfigured()) return null;
    const calendarId = await singleFlight(HOURS_CALENDAR_SETTING, () => this.hoursCalendarId(now));
    return this.googleCalendarRepository.buildAddCalendarUrl(calendarId);
  }

  private async hoursCalendarId(now: DateTime) {
    const saved = await this.settingsRepository.getSetting(HOURS_CALENDAR_SETTING);
    if (saved.calendarId) return saved.calendarId;

    const calendarId = await this.googleCalendarRepository.createCalendar(
      HOURS_CALENDAR_SUMMARY,
      HOURS_CALENDAR_DESCRIPTION,
    );
    await this.settingsRepository.setSetting(HOURS_CALENDAR_SETTING, { calendarId });
    await this.syncHoursCalendar(now);
    return calendarId;
  }

  /** Writes one all-day event for each of the next days: the open hours or the holiday. */
  async syncHoursCalendar(now: DateTime = DateTime.now()) {
    if (!this.googleCalendarRepository.isConfigured()) return;
    const { calendarId: hoursId } =
      await this.settingsRepository.getSetting(HOURS_CALENDAR_SETTING);
    if (!hoursId) return;

    const today = spaceDate(now);
    const lastDay = DateTime.fromISO(today)
      .plus({ days: HOURS_CALENDAR_DAYS - 1 })
      .toISODate()!;
    const [weekly, exceptions] = await Promise.all([
      this.getWeeklyHours(),
      this.hoursRepository.getExceptionsInRange(today, lastDay),
    ]);
    await forEachSettled(
      datesBetween(today, lastDay),
      (date) => {
        const day = dayHours(weekly, exceptions, date);
        const hours = day.periods.length > 0 ? `Open ${formatPeriods(day.periods)}` : 'Closed';
        return this.googleCalendarRepository.putEvent(hoursId, hoursEventId(date), {
          summary: day.exception ? `${day.exception.name}: ${hours}` : hours,
          start: { date },
          end: { date: DateTime.fromISO(date).plus({ days: 1 }).toISODate()! },
        });
      },
      (date) => `write hours for ${date} to Google Calendar`,
    );
  }
}

/** Google event ids allow only the letters a to v and digits. */
function hoursEventId(date: string) {
  return `hours${date.replaceAll('-', '')}`;
}

export const hoursService = new HoursService();
