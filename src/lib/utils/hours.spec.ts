import { describe, expect, it } from 'vitest';
import {
  areaClosure,
  closureMessage,
  dayHours,
  DEFAULT_SPACE_HOURS,
  formatPeriodShort,
  HOURS_AREA,
  overlappingPeriods,
  periodsAreValid,
  uncoveredPeriods,
  type HoursException,
} from './hours';

// 2026-12-21 is a Monday.
const MONDAY = '2026-12-21';
const CHRISTMAS = '2026-12-25';

const christmas: HoursException = {
  id: 'christmas',
  name: 'Christmas',
  startDate: '2026-12-24',
  endDate: '2026-12-26',
  periods: [],
  closedAreas: [HOURS_AREA.CAR_BAY],
};

describe('dayHours', () => {
  it('uses the regular hours for the weekday', () => {
    expect(dayHours(DEFAULT_SPACE_HOURS, [], MONDAY).periods).toEqual(DEFAULT_SPACE_HOURS.MON);
  });

  it('uses the exception on its days', () => {
    const day = dayHours(DEFAULT_SPACE_HOURS, [christmas], CHRISTMAS);

    expect(day.periods).toEqual([]);
    expect(day.exception).toBe(christmas);
  });
});

describe('areaClosure', () => {
  it('finds an exception that closes the area on the date', () => {
    expect(areaClosure([christmas], CHRISTMAS, HOURS_AREA.CAR_BAY)).toBe(christmas);
  });

  it('ignores an exception that leaves the area open', () => {
    expect(areaClosure([christmas], CHRISTMAS, HOURS_AREA.CLASSES)).toBeUndefined();
  });

  it('ignores dates outside the exception', () => {
    expect(areaClosure([christmas], MONDAY, HOURS_AREA.CAR_BAY)).toBeUndefined();
  });
});

describe('closureMessage', () => {
  it('names the holiday and the day after it', () => {
    expect(closureMessage(christmas)).toBe(
      'Closed for Christmas. We open again on Sunday, December 27.',
    );
  });
});

describe('uncoveredPeriods', () => {
  it('returns the open times that no shift covers', () => {
    const open = [{ start: '16:00', end: '21:00' }];
    const shifts = [
      { start: '16:00', end: '17:00' },
      { start: '18:00', end: '19:00' },
    ];

    expect(uncoveredPeriods(open, shifts)).toEqual([
      { start: '17:00', end: '18:00' },
      { start: '19:00', end: '21:00' },
    ]);
  });
});

describe('overlappingPeriods', () => {
  it('returns the times two periods share', () => {
    expect(
      overlappingPeriods([
        { start: '16:00', end: '19:00' },
        { start: '18:00', end: '21:00' },
      ]),
    ).toEqual([{ start: '18:00', end: '19:00' }]);
  });
});

describe('periodsAreValid', () => {
  it('accepts periods that only touch', () => {
    expect(
      periodsAreValid([
        { start: '09:00', end: '12:00' },
        { start: '12:00', end: '17:00' },
      ]),
    ).toBe(true);
  });

  it('rejects periods that overlap, in any order', () => {
    expect(
      periodsAreValid([
        { start: '14:00', end: '18:00' },
        { start: '09:00', end: '15:00' },
      ]),
    ).toBe(false);
  });

  it('rejects a period that closes before it opens', () => {
    expect(periodsAreValid([{ start: '18:00', end: '09:00' }])).toBe(false);
  });
});

describe('formatPeriodShort', () => {
  it('shows AM or PM once when both times share it', () => {
    expect(formatPeriodShort({ start: '12:30', end: '17:00' })).toBe('12:30–5 PM');
  });

  it('shows AM and PM when they differ', () => {
    expect(formatPeriodShort({ start: '11:00', end: '14:00' })).toBe('11 AM – 2 PM');
  });
});
