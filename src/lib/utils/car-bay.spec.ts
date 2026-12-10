import { lineItemsTotal } from '$lib/utils/billing';
import { DateTime } from 'luxon';
import { describe, expect, it } from 'vitest';
import {
  CarBayRuleError,
  CarBayRules,
  DEFAULT_CAR_BAY_POLICY,
  DEFAULT_CAR_BAY_RATES,
  bookingLineItems,
  overrunLineItems,
} from './car-bay';
import { SPACE_ZONE } from '$lib/utils/space';
import { DEFAULT_SPACE_HOURS, HOURS_AREA } from '$lib/utils/hours';

// 2026-10-12 is a Monday.
const MONDAY = '2026-10-12';
const FRIDAY = '2026-10-16';
const SATURDAY = '2026-10-17';
const SUNDAY = '2026-10-18';

function at(iso: string) {
  return DateTime.fromISO(iso, { zone: SPACE_ZONE });
}

const SUNDAY_BEFORE = at('2026-10-11T09:00');
const PUBLIC = { enforceHorizon: true };
const STAFF = { enforceHorizon: false };
const rules = new CarBayRules(DEFAULT_CAR_BAY_POLICY);

describe('openWindow', () => {
  it('opens weekdays from 4 PM to 9 PM', () => {
    const { open, close } = rules.openWindow(MONDAY);
    expect(open.toFormat('HH:mm')).toBe('16:00');
    expect(close.toFormat('HH:mm')).toBe('21:00');
  });

  it('opens weekends from noon to 9 PM', () => {
    expect(rules.openWindow(SATURDAY).open.toFormat('HH:mm')).toBe('12:00');
    expect(rules.openWindow(SUNDAY).open.toFormat('HH:mm')).toBe('12:00');
  });

  it('offers a start slot for every open hour', () => {
    expect(rules.slotHours(MONDAY)).toEqual([16, 17, 18, 19, 20]);
    expect(rules.slotHours(SATURDAY)).toHaveLength(9);
  });
});

describe('resolvePeriod', () => {
  it('fixes a Quick Job at 90 minutes', () => {
    const period = rules.resolvePeriod(
      { tier: 'quick_job', date: MONDAY, startHour: 16 },
      SUNDAY_BEFORE,
      PUBLIC,
    );
    expect(period.endAt.toFormat('HH:mm')).toBe('17:30');
  });

  it('rejects a Quick Job that would run past closing', () => {
    expect(() =>
      rules.resolvePeriod(
        { tier: 'quick_job', date: MONDAY, startHour: 20 },
        SUNDAY_BEFORE,
        PUBLIC,
      ),
    ).toThrow(CarBayRuleError);
  });

  it('rejects starts outside the open window', () => {
    expect(() =>
      rules.resolvePeriod(
        { tier: 'quick_job', date: MONDAY, startHour: 12 },
        SUNDAY_BEFORE,
        PUBLIC,
      ),
    ).toThrow('closed');
  });

  it('requires at least 2 hours for Hourly', () => {
    expect(() =>
      rules.resolvePeriod(
        { tier: 'hourly', date: MONDAY, startHour: 16, hours: 1 },
        SUNDAY_BEFORE,
        PUBLIC,
      ),
    ).toThrow('at least 2 hours');
  });

  it('rejects partial hours for Hourly', () => {
    expect(() =>
      rules.resolvePeriod(
        { tier: 'hourly', date: MONDAY, startHour: 16, hours: 2.5 },
        SUNDAY_BEFORE,
        PUBLIC,
      ),
    ).toThrow('whole hours');
  });

  it('caps Hourly at the open window', () => {
    expect(
      rules
        .resolvePeriod(
          { tier: 'hourly', date: MONDAY, startHour: 16, hours: 5 },
          SUNDAY_BEFORE,
          PUBLIC,
        )
        .endAt.toFormat('HH:mm'),
    ).toBe('21:00');
    expect(() =>
      rules.resolvePeriod(
        { tier: 'hourly', date: MONDAY, startHour: 16, hours: 6 },
        SUNDAY_BEFORE,
        PUBLIC,
      ),
    ).toThrow('past closing');
  });

  it('rejects an Hourly booking that runs past midnight into the next day', () => {
    for (const hours of [4, 24]) {
      expect(() =>
        rules.resolvePeriod(
          { tier: 'hourly', date: MONDAY, startHour: 20, hours },
          SUNDAY_BEFORE,
          STAFF,
        ),
      ).toThrow('past closing');
    }
  });

  it('books the entire window for a Full Day', () => {
    const period = rules.resolvePeriod(
      { tier: 'full_day', date: SATURDAY, days: 1 },
      SUNDAY_BEFORE,
      PUBLIC,
    );
    expect(period.startAt.toISO()).toBe(rules.openWindow(SATURDAY).open.toISO());
    expect(period.endAt.toISO()).toBe(rules.openWindow(SATURDAY).close.toISO());
  });

  it('spans consecutive Full Days and rejects more than 3', () => {
    const period = rules.resolvePeriod(
      { tier: 'full_day', date: FRIDAY, days: 3 },
      SUNDAY_BEFORE,
      STAFF,
    );
    expect(period.endAt.toISODate()).toBe(SUNDAY);
    expect(() =>
      rules.resolvePeriod({ tier: 'full_day', date: FRIDAY, days: 4 }, SUNDAY_BEFORE, STAFF),
    ).toThrow('1 to 3');
  });

  it('lets a walk-in book the hour already in progress', () => {
    const now = at(`${MONDAY}T16:20`);
    expect(() =>
      rules.resolvePeriod({ tier: 'quick_job', date: MONDAY, startHour: 16 }, now, PUBLIC),
    ).not.toThrow();
  });

  it('rejects an hour that has already finished', () => {
    const now = at(`${MONDAY}T17:00`);
    expect(() =>
      rules.resolvePeriod({ tier: 'quick_job', date: MONDAY, startHour: 16 }, now, PUBLIC),
    ).toThrow('already passed');
  });

  it('lets a walk-in take a Full Day until closing', () => {
    const now = at(`${MONDAY}T20:30`);
    expect(() =>
      rules.resolvePeriod({ tier: 'full_day', date: MONDAY, days: 1 }, now, PUBLIC),
    ).not.toThrow();
  });

  it('limits public bookings to 7 days out but not staff bookings', () => {
    const now = at(`${MONDAY}T09:00`);
    const lastDay = { tier: 'quick_job', date: '2026-10-19', startHour: 16 } as const;
    const tooFar = { tier: 'quick_job', date: '2026-10-20', startHour: 16 } as const;

    expect(() => rules.resolvePeriod(lastDay, now, PUBLIC)).not.toThrow();
    expect(() => rules.resolvePeriod(tooFar, now, PUBLIC)).toThrow('7 days');
    expect(() => rules.resolvePeriod(tooFar, now, STAFF)).not.toThrow();
  });

  it('applies the horizon to the last day of a multi-day booking', () => {
    const now = at(`${MONDAY}T09:00`);
    expect(() =>
      rules.resolvePeriod({ tier: 'full_day', date: '2026-10-18', days: 3 }, now, PUBLIC),
    ).toThrow('7 days');
  });
});

describe('periodsConflict', () => {
  const quickJob = { startAt: at(`${SATURDAY}T12:00`), endAt: at(`${SATURDAY}T13:30`) };

  it('keeps the bay closed for 30 minutes after a booking ends', () => {
    const inBuffer = { startAt: at(`${SATURDAY}T13:45`), endAt: at(`${SATURDAY}T15:45`) };
    const afterBuffer = { startAt: at(`${SATURDAY}T14:00`), endAt: at(`${SATURDAY}T16:00`) };

    expect(rules.periodsConflict(quickJob, inBuffer)).toBe(true);
    expect(rules.periodsConflict(quickJob, afterBuffer)).toBe(false);
  });

  it('needs the buffer before an existing booking too', () => {
    const before = { startAt: at(`${SATURDAY}T12:00`), endAt: at(`${SATURDAY}T14:00`) };
    const after = { startAt: at(`${SATURDAY}T14:00`), endAt: at(`${SATURDAY}T16:00`) };
    expect(rules.periodsConflict(after, before)).toBe(true);
  });
});

describe('requestFits', () => {
  const booked = [
    rules.bookingBlock({ startAt: at(`${SATURDAY}T14:00`), endAt: at(`${SATURDAY}T16:00`) }),
  ];

  it('fits a request that clears the booking and its buffer', () => {
    const request = { tier: 'hourly', date: SATURDAY, startHour: 17, hours: 2 } as const;
    expect(rules.requestFits(request, booked, SUNDAY_BEFORE, PUBLIC)).toBe(true);
  });

  it('does not fit a request that runs into a booking', () => {
    const request = { tier: 'hourly', date: SATURDAY, startHour: 12, hours: 2 } as const;
    expect(rules.requestFits(request, booked, SUNDAY_BEFORE, PUBLIC)).toBe(false);
  });

  it('does not fit a Full Day on a day with any booking', () => {
    const request = { tier: 'full_day', date: SATURDAY, days: 1 } as const;
    expect(rules.requestFits(request, booked, SUNDAY_BEFORE, PUBLIC)).toBe(false);
  });

  it('does not fit a request that breaks a rule', () => {
    const request = { tier: 'hourly', date: SATURDAY, startHour: 20, hours: 2 } as const;
    expect(rules.requestFits(request, [], SUNDAY_BEFORE, PUBLIC)).toBe(false);
  });

  it('lets a booking start right when a closure ends', () => {
    const closed = [
      rules.closureBlock({ startAt: at(`${SATURDAY}T12:00`), endAt: at(`${SATURDAY}T14:00`) }),
    ];
    const request = { tier: 'quick_job', date: SATURDAY, startHour: 14 } as const;
    expect(rules.requestFits(request, closed, SUNDAY_BEFORE, PUBLIC)).toBe(true);
  });
});

describe('closures', () => {
  function sameDay(date: string, startHour: number, endHour: number) {
    return { startDate: date, startHour, endDate: date, endHour };
  }

  it('closes the bay between whole hours', () => {
    const period = rules.resolveClosure(sameDay(SATURDAY, 13, 17));
    expect(period.startAt.toFormat('HH:mm')).toBe('13:00');
    expect(period.endAt.toFormat('HH:mm')).toBe('17:00');
  });

  it('can close until closing time but not past it', () => {
    expect(rules.closureFits(sameDay(MONDAY, 16, 21), [])).toBe(true);
    expect(rules.closureFits(sameDay(MONDAY, 16, 22), [])).toBe(false);
  });

  it('rejects a closure that ends before it starts', () => {
    expect(() => rules.resolveClosure(sameDay(MONDAY, 18, 18))).toThrow(CarBayRuleError);
  });

  it('closes the bay across several days', () => {
    const period = rules.resolveClosure({
      startDate: FRIDAY,
      startHour: 16,
      endDate: SUNDAY,
      endHour: 21,
    });
    expect(period.startAt.toISO()).toBe(at(`${FRIDAY}T16:00`).toISO());
    expect(period.endAt.toISO()).toBe(at(`${SUNDAY}T21:00`).toISO());
  });

  it('ends a multi-day closure within the last day open hours', () => {
    const request = { startDate: FRIDAY, startHour: 16, endDate: SATURDAY, endHour: 12 };
    expect(rules.closureFits(request, [])).toBe(false);
    expect(rules.closureFits({ ...request, endHour: 13 }, [])).toBe(true);
  });

  it('rejects a closure that ends on an earlier day', () => {
    expect(() =>
      rules.resolveClosure({ startDate: SATURDAY, startHour: 13, endDate: FRIDAY, endHour: 21 }),
    ).toThrow(CarBayRuleError);
  });

  it('cannot close over a booking or its buffer', () => {
    const booked = [
      rules.bookingBlock({ startAt: at(`${MONDAY}T16:00`), endAt: at(`${MONDAY}T17:30`) }),
    ];
    expect(rules.closureFits(sameDay(MONDAY, 17, 19), booked)).toBe(false);
    expect(rules.closureFits(sameDay(MONDAY, 18, 19), booked)).toBe(true);
  });

  it('cannot close several days over a booking on a middle day', () => {
    const booked = [
      rules.bookingBlock({ startAt: at(`${SATURDAY}T12:00`), endAt: at(`${SATURDAY}T13:30`) }),
    ];
    const request = { startDate: FRIDAY, startHour: 16, endDate: SUNDAY, endHour: 21 };
    expect(rules.closureFits(request, booked)).toBe(false);
  });
});

describe('bookingLineItems', () => {
  const rates = DEFAULT_CAR_BAY_RATES;

  it('prices a Quick Job by membership', () => {
    const request = { tier: 'quick_job', date: MONDAY, startHour: 16 } as const;
    expect(lineItemsTotal(bookingLineItems(request, rates, true))).toBe(1200);
    expect(lineItemsTotal(bookingLineItems(request, rates, false))).toBe(1800);
  });

  it('prices Hourly per hour', () => {
    const request = { tier: 'hourly', date: SATURDAY, startHour: 12, hours: 3 } as const;
    expect(lineItemsTotal(bookingLineItems(request, rates, true))).toBe(3000);
    expect(lineItemsTotal(bookingLineItems(request, rates, false))).toBe(4500);
  });

  it('prices each Full Day at its own rate and adds a fee for each night between', () => {
    const request = { tier: 'full_day', date: FRIDAY, days: 3 } as const;
    const items = bookingLineItems(request, rates, true);

    expect(items.map((item) => item.unitAmount)).toEqual([2500, 4500, 4500, 3000]);
    expect(items.at(-1)?.quantity).toBe(2);
    expect(lineItemsTotal(items)).toBe(2500 + 4500 + 4500 + 2 * 3000);
  });

  it('adds no overnight fee to a single Full Day', () => {
    const items = bookingLineItems({ tier: 'full_day', date: MONDAY, days: 1 }, rates, false);
    expect(lineItemsTotal(items)).toBe(3800);
  });

  it('makes a weekday Full Day cheaper than Hourly past 2.5 hours', () => {
    const fullDay = bookingLineItems({ tier: 'full_day', date: MONDAY, days: 1 }, rates, true);
    const threeHours = bookingLineItems(
      { tier: 'hourly', date: MONDAY, startHour: 16, hours: 3 },
      rates,
      true,
    );
    expect(lineItemsTotal(fullDay)).toBeLessThan(lineItemsTotal(threeHours));
  });
});

describe('overrunLineItems', () => {
  const rates = DEFAULT_CAR_BAY_RATES;

  it('bills open-hours overrun per started hour', () => {
    const items = overrunLineItems({ kind: 'hourly', hours: 2 }, MONDAY, rates, false);
    expect(lineItemsTotal(items)).toBe(4000);
  });

  it('bills a flat overnight fee', () => {
    const items = overrunLineItems(
      { kind: 'overnight', nights: 1, extraDays: 0 },
      MONDAY,
      rates,
      true,
    );
    expect(lineItemsTotal(items)).toBe(3000);
  });

  it('adds the Full Day rate of each extra day after the booking', () => {
    const items = overrunLineItems(
      { kind: 'overnight', nights: 2, extraDays: 2 },
      FRIDAY,
      rates,
      true,
    );
    expect(lineItemsTotal(items)).toBe(2 * 3000 + 4500 + 4500);
  });

  it('rejects more extra days than nights', () => {
    expect(() =>
      overrunLineItems({ kind: 'overnight', nights: 1, extraDays: 2 }, FRIDAY, rates, true),
    ).toThrow(CarBayRuleError);
  });
});

describe('isRefundable', () => {
  const startAt = at(`${MONDAY}T16:00`);

  it('refunds up to 12 hours before the start', () => {
    expect(rules.isRefundable(startAt, at(`${MONDAY}T04:00`))).toBe(true);
    expect(rules.isRefundable(startAt, at(`${MONDAY}T04:01`))).toBe(false);
  });
});

describe('clipToDay', () => {
  it('splits a multi-day booking into each day of the window', () => {
    const block = rules.bookingBlock({
      startAt: rules.openWindow(FRIDAY).open,
      endAt: rules.openWindow(SATURDAY).close,
    });

    expect(rules.clipToDay(block, FRIDAY)?.start.toFormat('HH:mm')).toBe('16:00');
    expect(rules.clipToDay(block, SATURDAY)?.start.toFormat('HH:mm')).toBe('12:00');
    expect(rules.clipToDay(block, SUNDAY)).toBeNull();
  });

  it('includes the buffer after a booking', () => {
    const block = rules.bookingBlock({
      startAt: at(`${MONDAY}T16:00`),
      endAt: at(`${MONDAY}T17:30`),
    });
    expect(rules.clipToDay(block, MONDAY)?.end.toFormat('HH:mm')).toBe('18:00');
  });
});

describe('custom policy', () => {
  const custom = new CarBayRules(
    {
      ...DEFAULT_CAR_BAY_POLICY,
      quickJobMinutes: 60,
      hourlyMinHours: 3,
      bufferMinutes: 60,
      publicHorizonDays: 3,
    },
    { weekly: { ...DEFAULT_SPACE_HOURS, MON: [{ start: '17:00', end: '22:00' }] }, exceptions: [] },
  );

  it('uses the space hours', () => {
    expect(custom.slotHours(MONDAY)).toEqual([17, 18, 19, 20, 21]);
  });

  it('uses the configured Quick Job length and Hourly minimum', () => {
    const quickJob = custom.resolvePeriod(
      { tier: 'quick_job', date: MONDAY, startHour: 17 },
      SUNDAY_BEFORE,
      PUBLIC,
    );
    expect(quickJob.endAt.toFormat('HH:mm')).toBe('18:00');
    expect(() =>
      custom.resolvePeriod(
        { tier: 'hourly', date: MONDAY, startHour: 17, hours: 2 },
        SUNDAY_BEFORE,
        PUBLIC,
      ),
    ).toThrow('at least 3 hours');
  });

  it('uses the configured buffer and horizon', () => {
    const booked = { startAt: at(`${MONDAY}T17:00`), endAt: at(`${MONDAY}T18:00`) };
    const next = { startAt: at(`${MONDAY}T18:30`), endAt: at(`${MONDAY}T19:30`) };
    expect(custom.periodsConflict(booked, next)).toBe(true);
    expect(() =>
      custom.resolvePeriod(
        { tier: 'quick_job', date: '2026-10-15', startHour: 17 },
        SUNDAY_BEFORE,
        PUBLIC,
      ),
    ).toThrow('3 days');
  });
});

describe('space hours', () => {
  const HOLIDAY = {
    id: 'holiday',
    name: 'Holiday',
    startDate: SATURDAY,
    endDate: SATURDAY,
    periods: [],
    closedAreas: [],
  };

  it('closes each day at its own time', () => {
    const custom = new CarBayRules(DEFAULT_CAR_BAY_POLICY, {
      weekly: { ...DEFAULT_SPACE_HOURS, SAT: [{ start: '12:00', end: '18:00' }] },
      exceptions: [],
    });

    expect(custom.openWindow(MONDAY).close.toFormat('HH:mm')).toBe('21:00');
    expect(custom.openWindow(SATURDAY).close.toFormat('HH:mm')).toBe('18:00');
    expect(custom.slotHours(SATURDAY)).toEqual([12, 13, 14, 15, 16, 17]);
  });

  describe('a day with a closed gap', () => {
    const custom = new CarBayRules(DEFAULT_CAR_BAY_POLICY, {
      weekly: {
        ...DEFAULT_SPACE_HOURS,
        MON: [
          { start: '09:30', end: '12:00' },
          { start: '14:00', end: '17:30' },
        ],
      },
      exceptions: [],
    });

    it('has whole-hour slots only in the open periods', () => {
      expect(custom.slotHours(MONDAY)).toEqual([10, 11, 14, 15, 16]);
    });

    it('rejects a booking that runs into the gap', () => {
      expect(() =>
        custom.resolvePeriod(
          { tier: 'hourly', date: MONDAY, startHour: 10, hours: 3 },
          SUNDAY_BEFORE,
          PUBLIC,
        ),
      ).toThrow('runs past closing time');
    });

    it('accepts a booking inside one open period', () => {
      const period = custom.resolvePeriod(
        { tier: 'hourly', date: MONDAY, startHour: 14, hours: 3 },
        SUNDAY_BEFORE,
        PUBLIC,
      );
      expect(period.endAt.toFormat('HH:mm')).toBe('17:00');
    });
  });

  it('accepts a booking that runs from one open period into the next when they touch', () => {
    const custom = new CarBayRules(DEFAULT_CAR_BAY_POLICY, {
      weekly: {
        ...DEFAULT_SPACE_HOURS,
        MON: [
          { start: '09:00', end: '12:00' },
          { start: '12:00', end: '17:00' },
        ],
      },
      exceptions: [],
    });

    const period = custom.resolvePeriod(
      { tier: 'hourly', date: MONDAY, startHour: 11, hours: 2 },
      SUNDAY_BEFORE,
      PUBLIC,
    );

    expect(period.endAt.toFormat('HH:mm')).toBe('13:00');
  });

  it('has no slots on a holiday and rejects a Full Day that covers it', () => {
    const custom = new CarBayRules(DEFAULT_CAR_BAY_POLICY, {
      weekly: DEFAULT_SPACE_HOURS,
      exceptions: [HOLIDAY],
    });

    expect(custom.slotHours(SATURDAY)).toEqual([]);
    expect(() =>
      custom.resolvePeriod({ tier: 'full_day', date: FRIDAY, days: 2 }, SUNDAY_BEFORE, PUBLIC),
    ).toThrow('closed on one of those days');
  });

  it('stays closed on a holiday that closes the car bay while the space is open', () => {
    const custom = new CarBayRules(DEFAULT_CAR_BAY_POLICY, {
      weekly: DEFAULT_SPACE_HOURS,
      exceptions: [
        {
          ...HOLIDAY,
          periods: [{ start: '12:00', end: '18:00' }],
          closedAreas: [HOURS_AREA.CAR_BAY],
        },
      ],
    });

    expect(custom.isClosedOn(SATURDAY)).toBe(true);
    expect(custom.slotHours(SATURDAY)).toEqual([]);
  });
});

describe('overnight fee by membership', () => {
  const rates = {
    ...DEFAULT_CAR_BAY_RATES,
    overnightFee: { member: 3000, nonMember: 4500 },
  };

  it('charges the non-member overnight fee to non-members', () => {
    const items = overrunLineItems(
      { kind: 'overnight', nights: 1, extraDays: 0 },
      MONDAY,
      rates,
      false,
    );
    expect(lineItemsTotal(items)).toBe(4500);
  });

  it('charges the member overnight fee between multi-day Full Days', () => {
    const items = bookingLineItems({ tier: 'full_day', date: FRIDAY, days: 2 }, rates, true);
    expect(items.at(-1)?.unitAmount).toBe(3000);
  });
});
