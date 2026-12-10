import type { HoursExceptionDto } from '$lib/remotes/dtos/hours.dto';
import type { WeeklyShift } from '$lib/server/db/schema';
import { HOURS_AREA, DEFAULT_SPACE_HOURS, type HoursException } from '$lib/utils/hours';
import { CAR_BAY_TIER } from '$lib/utils/car-bay';
import { SPACE_ZONE } from '$lib/utils/space';
import { factory } from '$test/factory';
import { newTestService, stubSettings, type ServiceMocks } from '$test/utils';
import { DateTime } from 'luxon';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/utils/background', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/server/utils/background')>()),
  // Tests check what the service saves. Background work must not fail the test run later.
  runInBackground: vi.fn((task: Promise<unknown>) => void task.catch(() => undefined)),
}));
import { HoursService } from './hours.service';

const STAFF_EMAIL = 'staff@starforgefoundry.com';
const LOCATION_ID = 'location-1';
// 2026-12-21 is a Monday.
const MONDAY = DateTime.fromISO('2026-12-21T09:00', { zone: SPACE_ZONE });

const christmas: HoursException = {
  id: 'christmas',
  name: 'Christmas',
  startDate: '2026-12-24',
  endDate: '2026-12-25',
  periods: [],
  closedAreas: [HOURS_AREA.CAR_BAY],
};

function dto(overrides: Partial<HoursExceptionDto> = {}): HoursExceptionDto {
  const { id: _id, ...fields } = christmas;
  return { ...fields, ...overrides };
}

function spaceTime(iso: string) {
  return DateTime.fromISO(iso, { zone: SPACE_ZONE });
}

function weeklyShift(overrides: Partial<WeeklyShift>): WeeklyShift {
  return {
    id: 'shift-1',
    semesterId: 'fall',
    staffEmail: 'max@example.com',
    weekday: 4,
    startTime: '16:00',
    endTime: '19:00',
    fromDate: '2026-08-24',
    untilDate: '2026-12-31',
    ...overrides,
  };
}

describe(HoursService.name, () => {
  let sut: HoursService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(HoursService));
    stubSettings(mocks.settingsRepository, {
      spaceHours: DEFAULT_SPACE_HOURS,
      printRequestSquare: { locationId: LOCATION_ID },
    });
    mocks.settingsRepository.setSetting.mockImplementation(async (_key, value) => value);
    mocks.shiftRepository.getWeeklyShiftsInRange.mockResolvedValue([]);
    mocks.shiftRepository.getChangesInRange.mockResolvedValue([]);
    mocks.userRepository.getAll.mockResolvedValue([]);
    mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([]);
    mocks.classRepository.getScheduledWithBookingsInRange.mockResolvedValue([]);
    mocks.squareRepository.updateLocationHours.mockResolvedValue();
    mocks.googleCalendarRepository.isConfigured.mockReturnValue(false);
  });

  describe('saveException', () => {
    beforeEach(() => {
      mocks.hoursRepository.saveExceptionAlone.mockResolvedValue(christmas);
      mocks.carBayRepository.replaceExceptionClosures.mockResolvedValue();
    });

    it('closes the car bay around the closures staff made by hand', async () => {
      const manual = factory.carBayClosure({
        startAt: spaceTime('2026-12-24T16:00'),
        endAt: spaceTime('2026-12-24T18:00'),
      });
      mocks.carBayRepository.getManualClosuresInRange.mockResolvedValue([manual]);

      await sut.saveException(dto(), false, STAFF_EMAIL);

      const [, closures] = mocks.carBayRepository.replaceExceptionClosures.mock.calls[0];
      expect(closures.map(({ startAt, endAt }) => [startAt.toISO(), endAt.toISO()])).toEqual([
        [spaceTime('2026-12-24T00:00').toISO(), manual.startAt.toISO()],
        [manual.endAt.toISO(), spaceTime('2026-12-26T00:00').toISO()],
      ]);
    });

    it('removes its car bay closures when the car bay stays open', async () => {
      mocks.hoursRepository.saveExceptionAlone.mockResolvedValue({ ...christmas, closedAreas: [] });

      await sut.saveException(dto({ closedAreas: [] }), false, STAFF_EMAIL);

      expect(mocks.carBayRepository.replaceExceptionClosures).toHaveBeenCalledWith(
        christmas.id,
        [],
      );
    });

    it('gives each shift on a closed day the day off when asked', async () => {
      mocks.carBayRepository.getManualClosuresInRange.mockResolvedValue([]);
      mocks.shiftRepository.getWeeklyShiftsInRange.mockResolvedValue([weeklyShift({})]);
      mocks.shiftRepository.upsertChange.mockResolvedValue({} as never);

      await sut.saveException(dto(), true, STAFF_EMAIL);

      expect(mocks.shiftRepository.upsertChange).toHaveBeenCalledWith(
        expect.objectContaining({ date: '2026-12-24', weeklyShiftId: 'shift-1', isRemoved: true }),
      );
    });
  });

  describe('getConflicts', () => {
    it('lists every car bay booking when the car bay closes', async () => {
      mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([
        factory.carBayBooking({
          startAt: spaceTime('2026-12-24T13:00'),
          endAt: spaceTime('2026-12-24T14:00'),
        }),
      ]);

      const closed = await sut.getConflicts(dto({ periods: [{ start: '12:00', end: '16:00' }] }));

      expect(closed.carBay).toHaveLength(1);
    });

    it('lists car bay bookings outside shorter special hours', async () => {
      const inside = factory.carBayBooking({
        id: 'inside',
        startAt: spaceTime('2026-12-24T13:00'),
        endAt: spaceTime('2026-12-24T15:00'),
      });
      const runsLate = factory.carBayBooking({
        id: 'runs-late',
        startAt: spaceTime('2026-12-24T17:00'),
        endAt: spaceTime('2026-12-24T20:00'),
      });
      mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([inside, runsLate]);

      const conflicts = await sut.getConflicts(
        dto({ closedAreas: [], periods: [{ start: '12:00', end: '16:00' }] }),
      );

      expect(conflicts.carBay.map((booking) => booking.id)).toEqual(['runs-late']);
    });

    it('lets a Full Day booking run overnight and across a midday gap', async () => {
      const fullDay = factory.carBayBooking({
        id: 'full-day',
        tier: CAR_BAY_TIER.FULL_DAY,
        startAt: spaceTime('2026-12-24T09:00'),
        endAt: spaceTime('2026-12-25T17:00'),
      });
      const hourly = factory.carBayBooking({
        id: 'hourly',
        startAt: spaceTime('2026-12-24T11:00'),
        endAt: spaceTime('2026-12-24T14:00'),
      });
      mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([fullDay, hourly]);

      const conflicts = await sut.getConflicts(
        dto({
          closedAreas: [],
          periods: [
            { start: '09:00', end: '12:00' },
            { start: '13:00', end: '17:00' },
          ],
        }),
      );

      expect(conflicts.carBay.map((booking) => booking.id)).toEqual(['hourly']);
    });

    it('lists an overnight booking that runs past the special hours', async () => {
      mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([
        factory.carBayBooking({
          tier: CAR_BAY_TIER.FULL_DAY,
          startAt: spaceTime('2026-12-23T16:00'),
          endAt: spaceTime('2026-12-24T21:00'),
        }),
      ]);

      const conflicts = await sut.getConflicts(
        dto({ closedAreas: [], periods: [{ start: '12:00', end: '16:00' }] }),
      );

      expect(conflicts.carBay).toHaveLength(1);
    });

    it('lists shifts that fall outside the special hours', async () => {
      mocks.shiftRepository.getWeeklyShiftsInRange.mockResolvedValue([weeklyShift({})]);

      const shortDay = await sut.getConflicts(
        dto({ closedAreas: [], periods: [{ start: '16:00', end: '18:00' }] }),
      );
      const fullDay = await sut.getConflicts(
        dto({ closedAreas: [], periods: [{ start: '16:00', end: '21:00' }] }),
      );

      expect(shortDay.shifts).toHaveLength(1);
      expect(fullDay.shifts).toEqual([]);
    });
  });

  describe('syncSquare', () => {
    it('sends the next 7 days as weekly hours, with holidays as closed days', async () => {
      mocks.hoursRepository.getExceptionsInRange.mockResolvedValue([christmas]);
      mocks.squareRepository.updateLocationHours.mockResolvedValue();

      const status = await sut.syncSquare(MONDAY);

      const [locationId, periods] = mocks.squareRepository.updateLocationHours.mock.calls[0];
      expect(status.ok).toBe(true);
      expect(locationId).toBe(LOCATION_ID);
      expect(periods.map((period) => period.dayOfWeek)).toEqual([
        'MON',
        'TUE',
        'WED',
        'SAT',
        'SUN',
      ]);
    });

    it('reports a missing Square location without calling Square', async () => {
      stubSettings(mocks.settingsRepository, { printRequestSquare: { locationId: '' } });

      const status = await sut.syncSquare(MONDAY);

      expect(status.ok).toBe(false);
      expect(mocks.squareRepository.updateLocationHours).not.toHaveBeenCalled();
    });
  });
});
