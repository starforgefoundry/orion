import type { ShiftChange, WeeklyShift } from '$lib/server/db/schema';
import { factory } from '$test/factory';
import { newServiceMocks, stubSettings, type ServiceMocks } from '$test/utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { StaffCalendarSync } from './staff-calendar';

const STAFF_EMAIL = 'alex@starforgefoundry.com';
const PERSONAL_CALENDAR = 'personal-calendar';
const TEAM_CALENDAR = 'team-calendar';
const SHIFT_ID = '00000000-0000-4000-8000-000000000001';
const CHANGE_ID = '00000000-0000-4000-8000-000000000002';

const shift: WeeklyShift = {
  id: SHIFT_ID,
  semesterId: 'fall',
  staffEmail: STAFF_EMAIL,
  weekday: 1,
  startTime: '16:00',
  endTime: '19:00',
  // A Wednesday, so the first Monday shift is 2026-08-31.
  fromDate: '2026-08-26',
  untilDate: '2026-12-18',
};

const dayOff: ShiftChange = {
  id: CHANGE_ID,
  date: '2026-12-07',
  weeklyShiftId: SHIFT_ID,
  staffEmail: STAFF_EMAIL,
  startTime: '16:00',
  endTime: '19:00',
  isRemoved: true,
};

describe(StaffCalendarSync.name, () => {
  let mocks: ServiceMocks;
  let sut: StaffCalendarSync;

  beforeEach(() => {
    mocks = newServiceMocks();
    sut = new StaffCalendarSync(mocks);
    mocks.googleCalendarRepository.isConfigured.mockReturnValue(true);
    mocks.googleCalendarRepository.putEvent.mockResolvedValue();
    mocks.googleCalendarRepository.deleteEvent.mockResolvedValue();
    mocks.userRepository.getByEmail.mockResolvedValue(
      factory.user({ email: STAFF_EMAIL, name: 'Alex', googleCalendarId: PERSONAL_CALENDAR }),
    );
    stubSettings(mocks.settingsRepository, {
      staffScheduleCalendar: { calendarId: TEAM_CALENDAR },
    });
    mocks.shiftRepository.getWeeklyShiftById.mockResolvedValue(shift);
    mocks.shiftRepository.getChangesForWeeklyShifts.mockResolvedValue([dayOff]);
  });

  it('writes a weekly event to the personal and the staff calendars', async () => {
    await sut.syncWeeklyShift(SHIFT_ID);

    const calendars = mocks.googleCalendarRepository.putEvent.mock.calls.map(([id]) => id);
    expect(calendars).toEqual([PERSONAL_CALENDAR, TEAM_CALENDAR]);
  });

  it('repeats each week until the last day and skips the changed dates', async () => {
    await sut.syncWeeklyShift(SHIFT_ID);

    const [, eventId, event] = mocks.googleCalendarRepository.putEvent.mock.calls[0];
    expect(eventId).toMatch(/^[a-v0-9]+$/);
    expect(event.start).toEqual({
      dateTime: '2026-08-31T16:00:00.000-05:00',
      timeZone: 'America/Chicago',
    });
    expect(event.recurrence).toEqual([
      'RRULE:FREQ=WEEKLY;UNTIL=20261219T055959Z',
      'EXDATE;TZID=America/Chicago:20261207T160000',
    ]);
  });

  it('removes the event of a day off', async () => {
    await sut.syncWeeklyShift(SHIFT_ID);

    expect(mocks.googleCalendarRepository.deleteEvent).toHaveBeenCalledTimes(2);
  });

  it('puts shifts a person took through a swap on their new calendar', async () => {
    const swap = { ...dayOff, isRemoved: false };
    mocks.googleCalendarRepository.renameCalendar.mockResolvedValue();
    mocks.shiftRepository.getWeeklyShiftsForStaff.mockResolvedValue([]);
    mocks.shiftRepository.getChangesForStaff.mockResolvedValue([swap]);

    await sut.backfillPerson(
      factory.user({ email: STAFF_EMAIL, name: 'Alex', googleCalendarId: PERSONAL_CALENDAR }),
    );

    const written = mocks.googleCalendarRepository.putEvent.mock.calls.map(([, , event]) => event);
    expect(written).toContainEqual(expect.objectContaining({ summary: 'Alex shift (one time)' }));
  });

  it('does nothing when Google Calendar is not set up', async () => {
    mocks.googleCalendarRepository.isConfigured.mockReturnValue(false);

    await sut.syncWeeklyShift(SHIFT_ID);

    expect(mocks.googleCalendarRepository.putEvent).not.toHaveBeenCalled();
  });
});
