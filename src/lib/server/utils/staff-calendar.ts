import type { ShiftChange, User, WeeklyShift } from '$lib/server/db/schema';
import type { GoogleEventBody } from '$lib/server/repositories/google-calendar.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import { forEachSettled } from '$lib/server/utils/background';
import { singleFlight } from '$lib/server/utils/single-flight';
import { SPACE_NAME, SPACE_ZONE } from '$lib/utils/space';
import { DateTime } from 'luxon';

const STAFF_SCHEDULE_SETTING = 'staffScheduleCalendar' as const;
const STAFF_SCHEDULE_SUMMARY = `${SPACE_NAME} Staff Schedule`;
const STAFF_SCHEDULE_DESCRIPTION = 'All staff shifts. Orion keeps this calendar up to date.';

/**
 * Google accepts event ids made of the letters a to v and digits. Our ids are UUIDs, which only use
 * hex digits, so each id gets a prefix from that alphabet (no w, x, y or z) to keep the kinds apart.
 */
const EVENT_ID_PREFIX = { WEEKLY: 'shiftrepeat', CHANGE: 'shiftonce' } as const;
const BACKFILL_YEARS = 1;
const GOOGLE_DATE_FORMAT = "yyyyMMdd'T'HHmmss";
const UTC_SUFFIX = 'Z';
const WEEKLY_RULE = 'RRULE:FREQ=WEEKLY';

export function personalCalendarSummary(name: string) {
  return `${name} - ${SPACE_NAME} Schedule`;
}

export function personalCalendarDescription(user: Pick<User, 'name' | 'email'>) {
  return `Shifts and classes for ${user.name} (${user.email}). Orion keeps this calendar up to date.`;
}

function eventId(prefix: string, id: string) {
  return `${prefix}${id.replaceAll('-', '').toLowerCase()}`;
}

function spaceTime(date: string, time: string) {
  return DateTime.fromISO(`${date}T${time}`, { zone: SPACE_ZONE });
}

function eventTime(time: DateTime) {
  return { dateTime: time.toISO()!, timeZone: SPACE_ZONE };
}

/** The first date on or after `fromDate` that falls on the shift's weekday. */
function firstDate(shift: Pick<WeeklyShift, 'weekday' | 'fromDate'>) {
  const from = DateTime.fromISO(shift.fromDate);
  const offset = (shift.weekday - from.weekday + 7) % 7;
  return from.plus({ days: offset }).toISODate()!;
}

type CalendarRepositories = Pick<
  ServiceRepositories,
  'googleCalendarRepository' | 'shiftRepository' | 'userRepository' | 'settingsRepository'
>;

/** Writes shifts to each person's calendar and to the shared staff schedule calendar. */
export class StaffCalendarSync {
  constructor(private readonly repositories: CalendarRepositories) {}

  private get google() {
    return this.repositories.googleCalendarRepository;
  }

  /** Re-writes a weekly shift and its one-time changes, or removes them if the shift is gone. */
  async syncWeeklyShift(weeklyShiftId: string) {
    if (!this.google.isConfigured()) return;
    const shift = await this.repositories.shiftRepository.getWeeklyShiftById(weeklyShiftId);
    if (!shift) return;
    const changes = await this.repositories.shiftRepository.getChangesForWeeklyShifts([shift.id]);
    const calendars = await this.calendarsFor(shift.staffEmail);
    const name = await this.staffName(shift.staffEmail);

    await forEachSettled(
      calendars,
      (calendarId) =>
        this.google.putEvent(
          calendarId,
          eventId(EVENT_ID_PREFIX.WEEKLY, shift.id),
          this.weeklyEvent(shift, changes, name),
        ),
      () => `sync weekly shift ${shift.id} to calendar`,
    );
    await forEachSettled(
      changes,
      (change) => this.writeChange(change),
      (change) => `sync shift change ${change.id}`,
    );
  }

  async syncChange(changeId: string) {
    if (!this.google.isConfigured()) return;
    const change = await this.repositories.shiftRepository.getChangeById(changeId);
    if (!change) return;
    if (change.weeklyShiftId) {
      await this.syncWeeklyShift(change.weeklyShiftId);
      return;
    }
    await this.writeChange(change);
  }

  /** Removes the events of a weekly shift and its changes, before the rows are deleted. */
  async removeWeeklyShift(shift: WeeklyShift, changes: ShiftChange[]) {
    if (!this.google.isConfigured()) return;
    const calendars = await this.calendarsFor(shift.staffEmail);
    await forEachSettled(
      calendars,
      (calendarId) =>
        this.google.deleteEvent(calendarId, eventId(EVENT_ID_PREFIX.WEEKLY, shift.id)),
      () => `remove weekly shift ${shift.id} from calendar`,
    );
    await forEachSettled(
      changes,
      (change) => this.removeChange(change),
      (change) => `remove shift change ${change.id}`,
    );
  }

  async removeChange(change: ShiftChange) {
    if (!this.google.isConfigured()) return;
    const calendars = await this.calendarsFor(change.staffEmail);
    await forEachSettled(
      calendars,
      (calendarId) =>
        this.google.deleteEvent(calendarId, eventId(EVENT_ID_PREFIX.CHANGE, change.id)),
      () => `remove shift change ${change.id} from calendar`,
    );
  }

  /** Fills a person's calendar with their shifts and gives it the current name. */
  async backfillPerson(user: User) {
    if (!this.google.isConfigured() || !user.googleCalendarId) return;
    await this.google.renameCalendar(user.googleCalendarId, personalCalendarSummary(user.name));
    const [weekly, changes] = await Promise.all([
      this.repositories.shiftRepository.getWeeklyShiftsForStaff(user.email),
      this.repositories.shiftRepository.getChangesForStaff(user.email),
    ]);
    await this.syncAll(weekly, changes);
  }

  /** The shared staff schedule calendar, made the first time someone asks for it. */
  async staffScheduleCalendarId() {
    return await singleFlight(STAFF_SCHEDULE_SETTING, () => this.findOrCreateStaffSchedule());
  }

  private async findOrCreateStaffSchedule() {
    const { settingsRepository } = this.repositories;
    const saved = await settingsRepository.getSetting(STAFF_SCHEDULE_SETTING);
    if (saved.calendarId) return saved.calendarId;

    const staffScheduleId = await this.google.createCalendar(
      STAFF_SCHEDULE_SUMMARY,
      STAFF_SCHEDULE_DESCRIPTION,
    );
    await settingsRepository.setSetting(STAFF_SCHEDULE_SETTING, { calendarId: staffScheduleId });
    const today = DateTime.now().setZone(SPACE_ZONE);
    const fromDate = today.toISODate()!;
    const untilDate = today.plus({ years: BACKFILL_YEARS }).toISODate()!;
    const [weekly, changes] = await Promise.all([
      this.repositories.shiftRepository.getWeeklyShiftsInRange(fromDate, untilDate),
      this.repositories.shiftRepository.getChangesInRange(fromDate, untilDate),
    ]);
    await this.syncAll(weekly, changes);
    return staffScheduleId;
  }

  private async syncAll(weekly: WeeklyShift[], changes: ShiftChange[]) {
    await forEachSettled(
      weekly,
      (shift) => this.syncWeeklyShift(shift.id),
      (shift) => `backfill shift ${shift.id}`,
    );
    // A swap can give this person a shift from someone else's weekly shift, so every change counts.
    const worked = changes.filter((change) => !change.isRemoved);
    await forEachSettled(
      worked,
      (change) => this.writeChange(change),
      (change) => `backfill shift change ${change.id}`,
    );
  }

  private async writeChange(change: ShiftChange) {
    if (change.isRemoved) {
      await this.removeChange(change);
      return;
    }
    const calendars = await this.calendarsFor(change.staffEmail);
    const name = await this.staffName(change.staffEmail);
    const body: GoogleEventBody = {
      summary: `${name} shift (one time)`,
      start: eventTime(spaceTime(change.date, change.startTime)),
      end: eventTime(spaceTime(change.date, change.endTime)),
    };
    await forEachSettled(
      calendars,
      (calendarId) =>
        this.google.putEvent(calendarId, eventId(EVENT_ID_PREFIX.CHANGE, change.id), body),
      () => `sync shift change ${change.id} to calendar`,
    );
  }

  private weeklyEvent(shift: WeeklyShift, changes: ShiftChange[], name: string): GoogleEventBody {
    const date = firstDate(shift);
    const until = DateTime.fromISO(shift.untilDate, { zone: SPACE_ZONE }).endOf('day').toUTC();
    const skipped = changes.map(
      (change) =>
        `EXDATE;TZID=${SPACE_ZONE}:${spaceTime(change.date, shift.startTime).toFormat(GOOGLE_DATE_FORMAT)}`,
    );
    return {
      summary: `${name} shift`,
      start: eventTime(spaceTime(date, shift.startTime)),
      end: eventTime(spaceTime(date, shift.endTime)),
      recurrence: [
        `${WEEKLY_RULE};UNTIL=${until.toFormat(GOOGLE_DATE_FORMAT)}${UTC_SUFFIX}`,
        ...skipped,
      ],
    };
  }

  /** The person's own calendar, if they made one, and the shared staff schedule. */
  private async calendarsFor(staffEmail: string) {
    const [user, shared] = await Promise.all([
      this.repositories.userRepository.getByEmail(staffEmail),
      this.repositories.settingsRepository.getSetting(STAFF_SCHEDULE_SETTING),
    ]);
    return [user?.googleCalendarId, shared.calendarId].filter((id): id is string => !!id);
  }

  private async staffName(staffEmail: string) {
    return (await this.repositories.userRepository.getByEmail(staffEmail))?.name ?? staffEmail;
  }
}
