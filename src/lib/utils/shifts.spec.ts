import { describe, expect, it } from 'vitest';
import {
  datesBetween,
  shiftsOn,
  staffOffOn,
  type ShiftChangeView,
  type WeeklyShiftView,
} from './shifts';

// 2026-12-10 is a Thursday.
const THURSDAY = '2026-12-10';
const THURSDAY_WEEKDAY = 4;

const brandon: WeeklyShiftView = {
  id: 'brandon-thu',
  semesterId: 'fall',
  staffEmail: 'brandon@example.com',
  weekday: THURSDAY_WEEKDAY,
  period: { start: '16:00', end: '19:00' },
  fromDate: '2026-08-24',
  untilDate: '2026-12-18',
};

function change(overrides: Partial<ShiftChangeView>): ShiftChangeView {
  return {
    id: 'change',
    date: THURSDAY,
    weeklyShiftId: brandon.id,
    staffEmail: brandon.staffEmail,
    period: brandon.period,
    isRemoved: false,
    ...overrides,
  };
}

describe('shiftsOn', () => {
  it('repeats a weekly shift on its weekday', () => {
    expect(shiftsOn(THURSDAY, [brandon], [])).toEqual([
      {
        id: `${brandon.id}:${THURSDAY}`,
        date: THURSDAY,
        staffEmail: brandon.staffEmail,
        period: brandon.period,
        weeklyShiftId: brandon.id,
        changeId: null,
      },
    ]);
  });

  it('skips dates after the shift ends', () => {
    expect(shiftsOn('2026-12-24', [brandon], [])).toEqual([]);
  });

  it('applies a one-time swap', () => {
    const swap = change({ id: 'swap', staffEmail: 'max@example.com' });

    const [shift] = shiftsOn(THURSDAY, [brandon], [swap]);

    expect(shift.staffEmail).toBe('max@example.com');
    expect(shift.changeId).toBe('swap');
  });

  it('drops a shift for a day off', () => {
    expect(shiftsOn(THURSDAY, [brandon], [change({ isRemoved: true })])).toEqual([]);
  });

  it('adds a one-time extra shift', () => {
    const extra = change({ id: 'extra', weeklyShiftId: null, staffEmail: 'max@example.com' });

    expect(shiftsOn(THURSDAY, [], [extra]).map((shift) => shift.staffEmail)).toEqual([
      'max@example.com',
    ]);
  });
});

describe('staffOffOn', () => {
  it('lists the staff with a day off', () => {
    expect(staffOffOn(THURSDAY, [change({ isRemoved: true })])).toEqual([brandon.staffEmail]);
  });
});

describe('datesBetween', () => {
  it('includes both ends', () => {
    expect(datesBetween('2026-12-30', '2027-01-01')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
  });
});
