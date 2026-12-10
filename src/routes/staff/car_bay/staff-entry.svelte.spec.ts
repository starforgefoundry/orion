import { staffBookCarBay, staffCloseCarBay } from '$lib/remotes/endpoints/car-bay.remote';
import { SPACE_ZONE } from '$lib/utils/space';
import { CarBayRules, DEFAULT_CAR_BAY_POLICY, type CarBayBlock } from '$lib/utils/car-bay';
import { DEFAULT_SPACE_HOURS, MINUTES_PER_HOUR, timeToMinutes } from '$lib/utils/hours';
import { DateTime } from 'luxon';
import { describe, expect, it, vi } from 'vitest';
import { CarBayClosureForm, StaffBookingEntry } from './staff-entry.svelte';

vi.mock('$lib/remotes/endpoints/car-bay.remote', () => ({
  staffBookCarBay: vi.fn(),
  staffCloseCarBay: vi.fn(),
}));

vi.mock('$lib/frontend/form-submit', () => ({
  submitWithToast: async (action: () => Promise<unknown>) => {
    await action();
    return true;
  },
}));

// A weekday, when the bay opens at 16:00 and closes at 21:00.
const MONDAY = '2026-10-12';
const TUESDAY = '2026-10-13';
const FUTURE_MONDAY = '2030-10-14';
const OPEN_HOUR = timeToMinutes(DEFAULT_SPACE_HOURS.MON[0].start) / MINUTES_PER_HOUR;
const CLOSE_HOUR = timeToMinutes(DEFAULT_SPACE_HOURS.MON[0].end) / MINUTES_PER_HOUR;

function at(hour: number, date = MONDAY) {
  return DateTime.fromISO(date, { zone: SPACE_ZONE }).set({ hour });
}

function context(blocks: CarBayBlock[] = []) {
  return { rules: new CarBayRules(DEFAULT_CAR_BAY_POLICY), blocks: () => blocks };
}

describe(CarBayClosureForm.name, () => {
  it('starts as a one hour closure at the chosen slot', () => {
    const form = new CarBayClosureForm(context(), { date: MONDAY, startHour: OPEN_HOUR });

    expect(form.fits).toBe(true);
    expect(form.period?.startAt.toISO()).toBe(at(OPEN_HOUR).toISO());
    expect(form.period?.endAt.toISO()).toBe(at(OPEN_HOUR + 1).toISO());
  });

  it('pushes the end back when the start moves past it', () => {
    const form = new CarBayClosureForm(context(), { date: MONDAY, startHour: OPEN_HOUR });

    form.setStartHour(OPEN_HOUR + 2);

    expect(form.endHour).toBe(OPEN_HOUR + 3);
    expect(form.period?.startAt.toISO()).toBe(at(OPEN_HOUR + 2).toISO());
  });

  it('moves the end date along with a later start date', () => {
    const form = new CarBayClosureForm(context(), { date: MONDAY, startHour: OPEN_HOUR });

    form.setStartDate(TUESDAY);

    expect(form.endDate).toBe(TUESDAY);
  });

  it('only offers end hours that stop before the next booking', () => {
    const booking = { startAt: at(OPEN_HOUR + 2), blockedUntil: at(OPEN_HOUR + 3) };
    const form = new CarBayClosureForm(context([booking]), {
      date: MONDAY,
      startHour: OPEN_HOUR,
    });

    expect(form.endHourOptions).toEqual([OPEN_HOUR + 1, OPEN_HOUR + 2]);
  });

  it('does not fit once it ends after closing time', () => {
    const form = new CarBayClosureForm(context(), { date: MONDAY, startHour: OPEN_HOUR });

    form.endHour = CLOSE_HOUR + 1;

    expect(form.fits).toBe(false);
    expect(form.period).toBeNull();
  });

  it('closes the bay with the closure request and reason', async () => {
    const form = new CarBayClosureForm(context(), { date: MONDAY, startHour: OPEN_HOUR });
    form.reason = 'Lift inspection';

    await form.submit();

    expect(staffCloseCarBay).toHaveBeenCalledWith({
      startDate: MONDAY,
      startHour: OPEN_HOUR,
      endDate: MONDAY,
      endHour: OPEN_HOUR + 1,
      reason: 'Lift inspection',
    });
    expect(form.submitting).toBe(false);
  });
});

describe(StaffBookingEntry.name, () => {
  it('books staff with only the time they picked', async () => {
    const entry = new StaffBookingEntry(context(), { date: FUTURE_MONDAY, startHour: OPEN_HOUR });

    expect(entry.canSubmit).toBe(true);
    await entry.submit();

    expect(staffBookCarBay).toHaveBeenCalledWith({ request: entry.booking.request });
    expect(entry.submitting).toBe(false);
  });

  it('cannot submit a time that does not fit', () => {
    const entry = new StaffBookingEntry(context(), {
      date: FUTURE_MONDAY,
      startHour: CLOSE_HOUR,
    });

    expect(entry.canSubmit).toBe(false);
  });
});
