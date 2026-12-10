import { ConflictError, NotFoundError, UserError } from '$lib/errors';
import type {
  RemoveShiftDto,
  SaveShiftDto,
  SemesterDto,
  StaffMemberView,
} from '$lib/remotes/dtos/shift.dto';
import { isStaffEmail } from '$lib/server/auth/staff';
import type { Semester, WeeklyShift } from '$lib/server/db/schema';
import {
  toSemesterView,
  toShiftChangeView,
  toWeeklyShiftView,
} from '$lib/server/repositories/shift.repository';
import { BaseService } from '$lib/server/services/base.service';
import { runInBackground } from '$lib/server/utils/background';
import { StaffCalendarSync } from '$lib/server/utils/staff-calendar';
import { dayBefore, semesterOn, SHIFT_SCOPE, staffColor, weekdayOfDate } from '$lib/utils/shifts';

const NO_SEMESTER_MESSAGE = 'That date is not in a semester. Add a semester first.';
const OVERLAP_MESSAGE = 'Semesters cannot overlap';
const NOT_STAFF_MESSAGE = 'Shifts are only for staff';
const SHIFT_NOT_FOUND_MESSAGE = 'Shift not found';
const SEMESTER_NOT_FOUND_MESSAGE = 'Semester not found';

function overlaps(
  a: Pick<Semester, 'startDate' | 'endDate'>,
  b: Pick<Semester, 'startDate' | 'endDate'>,
) {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** Keeps a weekly shift inside its semester when the semester's dates change. */
function fitToSemester(shift: WeeklyShift, before: Semester, after: SemesterDto) {
  const fromDate = shift.fromDate === before.startDate ? after.startDate : shift.fromDate;
  const untilDate = shift.untilDate === before.endDate ? after.endDate : shift.untilDate;
  return {
    fromDate: fromDate < after.startDate ? after.startDate : fromDate,
    untilDate: untilDate > after.endDate ? after.endDate : untilDate,
  };
}

export class ShiftService extends BaseService {
  /** Staff, with a color each. Staff without a saved color get one from the palette. */
  async getStaff(): Promise<StaffMemberView[]> {
    const users = await this.userRepository.getAll();
    return users
      .filter((user) => isStaffEmail(user.email))
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((user, index) => ({
        email: user.email,
        name: user.name,
        color: user.color ?? staffColor(index),
      }));
  }

  async setStaffColor(email: string, color: string) {
    await this.requireStaff(email);
    await this.userRepository.setColor(email, color);
  }

  async getSemesters() {
    return (await this.shiftRepository.getSemesters()).map(toSemesterView);
  }

  /** The semesters, plus the weekly shifts and one-time changes from `startDate` to `endDate`. */
  async getSchedule(startDate: string, endDate: string) {
    const [semesters, weekly, changes] = await Promise.all([
      this.getSemesters(),
      this.shiftRepository.getWeeklyShiftsInRange(startDate, endDate),
      this.shiftRepository.getChangesInRange(startDate, endDate),
    ]);
    return {
      semesters,
      weekly: weekly.map(toWeeklyShiftView),
      changes: changes.map(toShiftChangeView),
    };
  }

  async saveSemester(dto: SemesterDto) {
    const semesters = await this.shiftRepository.getSemesters();
    const others = semesters.filter((semester) => semester.id !== dto.id);
    if (others.some((semester) => overlaps(semester, dto)))
      throw new ConflictError(OVERLAP_MESSAGE);

    const fields = { name: dto.name, startDate: dto.startDate, endDate: dto.endDate };
    if (!dto.id) {
      const created = await this.shiftRepository.createSemester(fields);
      if (dto.copyFromId) await this.copyShifts(dto.copyFromId, created);
      return toSemesterView(created);
    }

    const before = semesters.find((semester) => semester.id === dto.id);
    if (!before) throw new NotFoundError(SEMESTER_NOT_FOUND_MESSAGE);
    const updated = await this.shiftRepository.updateSemester(dto.id, fields);
    await this.fitShiftsToSemester(before, dto);
    return toSemesterView(updated);
  }

  async saveShift(dto: SaveShiftDto) {
    await this.requireStaff(dto.staffEmail);
    if (dto.scope === SHIFT_SCOPE.ONE_DATE) {
      const previous = await this.currentChange(dto);
      const change = await this.saveOneDate(dto);
      this.syncInBackground(async () => {
        if (previous && previous.staffEmail !== change.staffEmail) {
          await this.calendar.removeChange(previous);
        }
        await this.calendar.syncChange(change.id);
      });
      return;
    }
    const semester = semesterOn(await this.getSemesters(), dto.date);
    if (!semester) throw new UserError(NO_SEMESTER_MESSAGE);

    const fields = {
      staffEmail: dto.staffEmail,
      startTime: dto.period.start,
      endTime: dto.period.end,
    };
    if (!dto.weeklyShiftId) {
      const [created] = await this.shiftRepository.createWeeklyShifts([
        {
          ...fields,
          semesterId: semester.id,
          weekday: weekdayOfDate(dto.date),
          fromDate: dto.date,
          untilDate: semester.endDate,
        },
      ]);
      this.syncInBackground(() => this.calendar.syncWeeklyShift(created.id));
      return;
    }

    const current = await this.requireWeeklyShift(dto.weeklyShiftId);
    // The edit starts on this date, so a one-time change there would hide it.
    const cleared = await this.shiftRepository.deleteChangeOn(current.id, dto.date);
    if (cleared) this.syncInBackground(() => this.calendar.removeChange(cleared));
    if (dto.date <= current.fromDate) {
      await this.shiftRepository.updateWeeklyShift(current.id, fields);
      this.syncInBackground(() => this.syncStaffChange(current, current.id));
      return;
    }
    await this.shiftRepository.updateWeeklyShift(current.id, { untilDate: dayBefore(dto.date) });
    const [replacement] = await this.shiftRepository.createWeeklyShifts([
      {
        ...fields,
        semesterId: current.semesterId,
        weekday: current.weekday,
        fromDate: dto.date,
        untilDate: current.untilDate,
      },
    ]);
    await this.shiftRepository.moveChangesFrom(current.id, replacement.id, dto.date);
    this.syncInBackground(async () => {
      await this.calendar.syncWeeklyShift(current.id);
      await this.calendar.syncWeeklyShift(replacement.id);
    });
  }

  async removeShift(dto: RemoveShiftDto) {
    if (dto.scope === SHIFT_SCOPE.FOLLOWING && dto.weeklyShiftId) {
      const current = await this.requireWeeklyShift(dto.weeklyShiftId);
      if (dto.date <= current.fromDate) {
        const changes = await this.shiftRepository.getChangesForWeeklyShifts([current.id]);
        await this.shiftRepository.deleteWeeklyShift(current.id);
        this.syncInBackground(() => this.calendar.removeWeeklyShift(current, changes));
        return;
      }
      await this.shiftRepository.updateWeeklyShift(current.id, { untilDate: dayBefore(dto.date) });
      const removed = await this.shiftRepository.deleteChangesFrom(current.id, dto.date);
      this.syncInBackground(async () => {
        await this.calendar.syncWeeklyShift(current.id);
        await Promise.all(removed.map((change) => this.calendar.removeChange(change)));
      });
      return;
    }

    if (dto.weeklyShiftId) {
      const current = await this.requireWeeklyShift(dto.weeklyShiftId);
      const previous = await this.shiftRepository.getChangeOn(current.id, dto.date);
      // A swap's event is on the substitute's calendar, not on the weekly owner's.
      if (previous) this.syncInBackground(() => this.calendar.removeChange(previous));
      await this.shiftRepository.upsertChange({
        date: dto.date,
        weeklyShiftId: current.id,
        staffEmail: current.staffEmail,
        startTime: current.startTime,
        endTime: current.endTime,
        isRemoved: true,
      });
      this.syncInBackground(() => this.calendar.syncWeeklyShift(current.id));
      return;
    }

    if (!dto.changeId) throw new NotFoundError(SHIFT_NOT_FOUND_MESSAGE);
    const removed = await this.shiftRepository.deleteChange(dto.changeId);
    if (removed) this.syncInBackground(() => this.calendar.removeChange(removed));
  }

  /** The "add to Google Calendar" link for the staff schedule. Null without Google. */
  async getStaffScheduleLink() {
    if (!this.googleCalendarRepository.isConfigured()) return null;
    const calendarId = await this.calendar.staffScheduleCalendarId();
    return this.googleCalendarRepository.buildAddCalendarUrl(calendarId);
  }

  /** Puts a person's shifts on their own calendar, which the class calendar code makes. */
  async backfillPersonalCalendar(email: string) {
    const user = await this.userRepository.getByEmail(email);
    if (user) await this.calendar.backfillPerson(user);
  }

  private get calendar() {
    return new StaffCalendarSync(this);
  }

  private syncInBackground(sync: () => Promise<unknown>) {
    runInBackground(sync(), 'sync shifts to Google Calendar');
  }

  /** A shift that moves to another person must leave the old person's calendar. */
  private async syncStaffChange(before: WeeklyShift, weeklyShiftId: string) {
    const after = await this.shiftRepository.getWeeklyShiftById(weeklyShiftId);
    if (after && after.staffEmail !== before.staffEmail) {
      const changes = await this.shiftRepository.getChangesForWeeklyShifts([weeklyShiftId]);
      await this.calendar.removeWeeklyShift(before, changes);
    }
    await this.calendar.syncWeeklyShift(weeklyShiftId);
  }

  /** The one-time change that a one-date save replaces, if any. */
  private async currentChange(dto: SaveShiftDto) {
    if (dto.changeId) return await this.shiftRepository.getChangeById(dto.changeId);
    if (dto.weeklyShiftId)
      return await this.shiftRepository.getChangeOn(dto.weeklyShiftId, dto.date);
    return undefined;
  }

  private async saveOneDate(dto: SaveShiftDto) {
    const fields = {
      staffEmail: dto.staffEmail,
      startTime: dto.period.start,
      endTime: dto.period.end,
      isRemoved: false,
    };
    if (dto.changeId) {
      const updated = await this.shiftRepository.updateChange(dto.changeId, fields);
      if (!updated) throw new NotFoundError(SHIFT_NOT_FOUND_MESSAGE);
      return updated;
    }
    return await this.shiftRepository.upsertChange({
      ...fields,
      date: dto.date,
      weeklyShiftId: dto.weeklyShiftId ?? null,
    });
  }

  /** Copies the weekly shifts that are still active at the end of the source semester. */
  private async copyShifts(sourceId: string, target: Semester) {
    const source = await this.shiftRepository.getSemesterById(sourceId);
    if (!source) throw new NotFoundError(SEMESTER_NOT_FOUND_MESSAGE);
    const shifts = await this.shiftRepository.getWeeklyShiftsForSemester(sourceId);
    const copies = await this.shiftRepository.createWeeklyShifts(
      shifts
        .filter((shift) => shift.untilDate === source.endDate)
        .map((shift) => ({
          semesterId: target.id,
          staffEmail: shift.staffEmail,
          weekday: shift.weekday,
          startTime: shift.startTime,
          endTime: shift.endTime,
          fromDate: target.startDate,
          untilDate: target.endDate,
        })),
    );
    this.syncInBackground(async () => {
      for (const copy of copies) await this.calendar.syncWeeklyShift(copy.id);
    });
  }

  private async fitShiftsToSemester(before: Semester, after: SemesterDto) {
    const shifts = await this.shiftRepository.getWeeklyShiftsForSemester(before.id);
    for (const shift of shifts) {
      const dates = fitToSemester(shift, before, after);
      if (dates.fromDate > dates.untilDate) {
        const changes = await this.shiftRepository.getChangesForWeeklyShifts([shift.id]);
        await this.shiftRepository.deleteWeeklyShift(shift.id);
        this.syncInBackground(() => this.calendar.removeWeeklyShift(shift, changes));
      } else if (dates.fromDate !== shift.fromDate || dates.untilDate !== shift.untilDate) {
        await this.shiftRepository.updateWeeklyShift(shift.id, dates);
        const dropped = await this.shiftRepository.deleteChangesOutside(
          shift.id,
          dates.fromDate,
          dates.untilDate,
        );
        this.syncInBackground(async () => {
          await this.calendar.syncWeeklyShift(shift.id);
          await Promise.all(dropped.map((change) => this.calendar.removeChange(change)));
        });
      }
    }
  }

  private async requireWeeklyShift(id: string) {
    const shift = await this.shiftRepository.getWeeklyShiftById(id);
    if (!shift) throw new NotFoundError(SHIFT_NOT_FOUND_MESSAGE);
    return shift;
  }

  private async requireStaff(email: string) {
    const user = await this.userRepository.getByEmail(email);
    if (!user || !isStaffEmail(user.email)) throw new UserError(NOT_STAFF_MESSAGE);
    return user;
  }
}

export const shiftService = new ShiftService();
