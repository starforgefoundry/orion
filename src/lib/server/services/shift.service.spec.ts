import { ConflictError, UserError } from '$lib/errors';
import type { Semester, WeeklyShift } from '$lib/server/db/schema';
import { SHIFT_SCOPE } from '$lib/utils/shifts';
import { factory } from '$test/factory';
import { newTestService, type ServiceMocks } from '$test/utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { ShiftService } from './shift.service';

const STAFF_EMAIL = 'alex@starforgefoundry.com';
// 2026-12-07 is a Monday.
const MONDAY = '2026-12-07';
const MONDAY_WEEKDAY = 1;
const PERIOD = { start: '16:00', end: '21:00' };

const fall: Semester = {
  id: 'fall',
  name: 'Fall 2026',
  startDate: '2026-08-24',
  endDate: '2026-12-18',
};

function weeklyShift(overrides: Partial<WeeklyShift> = {}): WeeklyShift {
  return {
    id: 'shift-1',
    semesterId: fall.id,
    staffEmail: STAFF_EMAIL,
    weekday: MONDAY_WEEKDAY,
    startTime: '16:00',
    endTime: '19:00',
    fromDate: fall.startDate,
    untilDate: fall.endDate,
    ...overrides,
  };
}

describe(ShiftService.name, () => {
  let sut: ShiftService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(ShiftService));
    mocks.userRepository.getByEmail.mockResolvedValue(factory.user({ email: STAFF_EMAIL }));
    mocks.shiftRepository.getSemesters.mockResolvedValue([fall]);
    mocks.shiftRepository.getChangesForWeeklyShifts.mockResolvedValue([]);
    mocks.googleCalendarRepository.isConfigured.mockReturnValue(false);
    mocks.shiftRepository.getChangeOn.mockResolvedValue(undefined as never);
    mocks.shiftRepository.deleteChangeOn.mockResolvedValue(undefined as never);
    mocks.shiftRepository.deleteChangesOutside.mockResolvedValue([]);
  });

  describe('saveShift', () => {
    it('adds a weekly shift from the date to the end of the semester', async () => {
      mocks.shiftRepository.createWeeklyShifts.mockResolvedValue([weeklyShift()]);

      await sut.saveShift({
        scope: SHIFT_SCOPE.FOLLOWING,
        date: MONDAY,
        staffEmail: STAFF_EMAIL,
        period: PERIOD,
      });

      expect(mocks.shiftRepository.createWeeklyShifts).toHaveBeenCalledWith([
        expect.objectContaining({
          semesterId: fall.id,
          weekday: MONDAY_WEEKDAY,
          fromDate: MONDAY,
          untilDate: fall.endDate,
        }),
      ]);
    });

    it('clears the one-time change on the date a weekly edit starts', async () => {
      const current = weeklyShift();
      mocks.shiftRepository.getWeeklyShiftById.mockResolvedValue(current);
      mocks.shiftRepository.updateWeeklyShift.mockResolvedValue(current);
      mocks.shiftRepository.createWeeklyShifts.mockResolvedValue([weeklyShift({ id: 'shift-2' })]);
      mocks.shiftRepository.moveChangesFrom.mockResolvedValue();

      await sut.saveShift({
        scope: SHIFT_SCOPE.FOLLOWING,
        date: MONDAY,
        staffEmail: STAFF_EMAIL,
        period: PERIOD,
        weeklyShiftId: current.id,
      });

      expect(mocks.shiftRepository.deleteChangeOn).toHaveBeenCalledWith(current.id, MONDAY);
    });

    it('ends the old weekly shift and starts a new one for the rest of the semester', async () => {
      const current = weeklyShift();
      const replacement = weeklyShift({ id: 'shift-2', fromDate: MONDAY });
      mocks.shiftRepository.getWeeklyShiftById.mockResolvedValue(current);
      mocks.shiftRepository.updateWeeklyShift.mockResolvedValue(current);
      mocks.shiftRepository.createWeeklyShifts.mockResolvedValue([replacement]);
      mocks.shiftRepository.moveChangesFrom.mockResolvedValue();

      await sut.saveShift({
        scope: SHIFT_SCOPE.FOLLOWING,
        date: MONDAY,
        staffEmail: STAFF_EMAIL,
        period: PERIOD,
        weeklyShiftId: current.id,
      });

      expect(mocks.shiftRepository.updateWeeklyShift).toHaveBeenCalledWith(current.id, {
        untilDate: '2026-12-06',
      });
      expect(mocks.shiftRepository.createWeeklyShifts).toHaveBeenCalledWith([
        expect.objectContaining({
          fromDate: MONDAY,
          untilDate: current.untilDate,
          endTime: '21:00',
        }),
      ]);
      expect(mocks.shiftRepository.moveChangesFrom).toHaveBeenCalledWith(
        current.id,
        replacement.id,
        MONDAY,
      );
    });

    it('saves a one-date change on the weekly shift', async () => {
      mocks.shiftRepository.upsertChange.mockResolvedValue({} as never);

      await sut.saveShift({
        scope: SHIFT_SCOPE.ONE_DATE,
        date: MONDAY,
        staffEmail: STAFF_EMAIL,
        period: PERIOD,
        weeklyShiftId: 'shift-1',
      });

      expect(mocks.shiftRepository.upsertChange).toHaveBeenCalledWith(
        expect.objectContaining({ date: MONDAY, weeklyShiftId: 'shift-1', isRemoved: false }),
      );
    });

    it('rejects a weekly shift outside every semester', async () => {
      await expect(
        sut.saveShift({
          scope: SHIFT_SCOPE.FOLLOWING,
          date: '2026-12-28',
          staffEmail: STAFF_EMAIL,
          period: PERIOD,
        }),
      ).rejects.toBeInstanceOf(UserError);
    });

    it('rejects a person who is not staff', async () => {
      mocks.userRepository.getByEmail.mockResolvedValue(
        factory.user({ email: 'guest@example.com' }),
      );

      await expect(
        sut.saveShift({
          scope: SHIFT_SCOPE.ONE_DATE,
          date: MONDAY,
          staffEmail: 'guest@example.com',
          period: PERIOD,
        }),
      ).rejects.toThrow('Shifts are only for staff');
    });
  });

  describe('removeShift', () => {
    it('ends a weekly shift the day before the date', async () => {
      mocks.shiftRepository.getWeeklyShiftById.mockResolvedValue(weeklyShift());
      mocks.shiftRepository.updateWeeklyShift.mockResolvedValue(weeklyShift());
      mocks.shiftRepository.deleteChangesFrom.mockResolvedValue([]);

      await sut.removeShift({
        scope: SHIFT_SCOPE.FOLLOWING,
        date: MONDAY,
        weeklyShiftId: 'shift-1',
      });

      expect(mocks.shiftRepository.updateWeeklyShift).toHaveBeenCalledWith('shift-1', {
        untilDate: '2026-12-06',
      });
    });

    it('deletes a weekly shift removed from its first day', async () => {
      mocks.shiftRepository.getWeeklyShiftById.mockResolvedValue(weeklyShift({ fromDate: MONDAY }));
      mocks.shiftRepository.deleteWeeklyShift.mockResolvedValue(weeklyShift());

      await sut.removeShift({
        scope: SHIFT_SCOPE.FOLLOWING,
        date: MONDAY,
        weeklyShiftId: 'shift-1',
      });

      expect(mocks.shiftRepository.deleteWeeklyShift).toHaveBeenCalledWith('shift-1');
    });

    it('gives the person one day off', async () => {
      mocks.shiftRepository.getWeeklyShiftById.mockResolvedValue(weeklyShift());
      mocks.shiftRepository.upsertChange.mockResolvedValue({} as never);

      await sut.removeShift({
        scope: SHIFT_SCOPE.ONE_DATE,
        date: MONDAY,
        weeklyShiftId: 'shift-1',
      });

      expect(mocks.shiftRepository.upsertChange).toHaveBeenCalledWith(
        expect.objectContaining({ date: MONDAY, weeklyShiftId: 'shift-1', isRemoved: true }),
      );
    });
  });

  describe('saveSemester', () => {
    it('rejects a semester that overlaps another', async () => {
      await expect(
        sut.saveSemester({ name: 'Winter', startDate: '2026-12-01', endDate: '2027-01-10' }),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('moves shifts that ran to the old last day to the new last day', async () => {
      const shift = weeklyShift();
      mocks.shiftRepository.updateSemester.mockResolvedValue({ ...fall, endDate: '2026-12-11' });
      mocks.shiftRepository.getWeeklyShiftsForSemester.mockResolvedValue([shift]);
      mocks.shiftRepository.updateWeeklyShift.mockResolvedValue(shift);

      await sut.saveSemester({ ...fall, endDate: '2026-12-11' });

      expect(mocks.shiftRepository.updateWeeklyShift).toHaveBeenCalledWith(shift.id, {
        fromDate: fall.startDate,
        untilDate: '2026-12-11',
      });
    });

    it('drops the one-time changes outside the shorter semester', async () => {
      const shift = weeklyShift();
      mocks.shiftRepository.updateSemester.mockResolvedValue({ ...fall, endDate: '2026-12-11' });
      mocks.shiftRepository.getWeeklyShiftsForSemester.mockResolvedValue([shift]);
      mocks.shiftRepository.updateWeeklyShift.mockResolvedValue(shift);

      await sut.saveSemester({ ...fall, endDate: '2026-12-11' });

      expect(mocks.shiftRepository.deleteChangesOutside).toHaveBeenCalledWith(
        shift.id,
        fall.startDate,
        '2026-12-11',
      );
    });

    it('copies the shifts that last to the end of the source semester', async () => {
      const spring = {
        id: 'spring',
        name: 'Spring 2027',
        startDate: '2027-01-11',
        endDate: '2027-05-07',
      };
      mocks.shiftRepository.createSemester.mockResolvedValue(spring);
      mocks.shiftRepository.getSemesterById.mockResolvedValue(fall);
      mocks.shiftRepository.getWeeklyShiftsForSemester.mockResolvedValue([
        weeklyShift(),
        weeklyShift({ id: 'ended', untilDate: '2026-10-01' }),
      ]);
      mocks.shiftRepository.createWeeklyShifts.mockResolvedValue([]);

      await sut.saveSemester({ ...spring, id: undefined, copyFromId: fall.id });

      const [copies] = mocks.shiftRepository.createWeeklyShifts.mock.calls[0];
      expect(copies).toEqual([
        expect.objectContaining({
          semesterId: spring.id,
          fromDate: spring.startDate,
          untilDate: spring.endDate,
        }),
      ]);
    });
  });
});
