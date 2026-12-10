// Relative imports: the database schema and seed script load this file outside SvelteKit.
import { UserError } from '../errors.ts';
import { SPACE_ZONE, spaceDate } from './space.ts';
import { CENTS_PER_DOLLAR, type BillingLineItem } from './billing.ts';
import type { EnumValue } from './enum.ts';
import type { carBayPolicyDto, carBayRatesDto } from '../remotes/dtos/settings.dto.ts';
import { DateTime } from 'luxon';
import type * as v from 'valibot';
import {
  areaClosure,
  dayHours,
  HOURS_AREA,
  DEFAULT_SPACE_HOURS,
  MINUTES_PER_HOUR,
  timeToMinutes,
  type HoursException,
  type HoursPeriod,
  type WeeklyHours,
} from './hours.ts';

const WEEKEND_DAYS = [6, 7];

export const CAR_BAY_TIER = {
  QUICK_JOB: 'quick_job',
  HOURLY: 'hourly',
  FULL_DAY: 'full_day',
} as const;

export type CarBayTier = EnumValue<typeof CAR_BAY_TIER>;

export const CAR_BAY_TIER_NAMES: Record<CarBayTier, string> = {
  [CAR_BAY_TIER.QUICK_JOB]: 'Quick Job',
  [CAR_BAY_TIER.HOURLY]: 'Hourly',
  [CAR_BAY_TIER.FULL_DAY]: 'Full Day',
};

export const CAR_BAY_STATUS = {
  CONFIRMED: 'confirmed',
  CANCELED: 'canceled',
  NO_SHOW: 'no_show',
} as const;

/** Members and non-members pay their own rate. Staff bookings are free, overruns included. */
export const CAR_BAY_CUSTOMER_TYPE = {
  MEMBER: 'member',
  NON_MEMBER: 'non_member',
  STAFF: 'staff',
} as const;

export type CarBayCustomerType = EnumValue<typeof CAR_BAY_CUSTOMER_TYPE>;

export const CAR_BAY_CUSTOMER_TYPE_NAMES: Record<CarBayCustomerType, string> = {
  [CAR_BAY_CUSTOMER_TYPE.MEMBER]: 'Member',
  [CAR_BAY_CUSTOMER_TYPE.NON_MEMBER]: 'Non-Member',
  [CAR_BAY_CUSTOMER_TYPE.STAFF]: 'Staff',
};

export function customerTypeFor(isMember: boolean): CarBayCustomerType {
  return isMember ? CAR_BAY_CUSTOMER_TYPE.MEMBER : CAR_BAY_CUSTOMER_TYPE.NON_MEMBER;
}

/** Customers can only book within the booking horizon; staff can book any date. */
export const CAR_BAY_BOOKER = {
  CUSTOMER: { enforceHorizon: true },
  STAFF: { enforceHorizon: false },
} as const;
export type CarBayBooker = EnumValue<typeof CAR_BAY_BOOKER>;
type BookingOptions = { enforceHorizon: boolean };

export const CAR_BAY_OVERRUN = {
  HOURLY: 'hourly',
  OVERNIGHT: 'overnight',
} as const;

/** The bay's open hours come from the space hours, not from this policy. */
export type CarBayPolicy = v.InferOutput<typeof carBayPolicyDto>;

export const DEFAULT_CAR_BAY_POLICY: CarBayPolicy = {
  quickJobMinutes: 90,
  hourlyMinHours: 2,
  fullDayMaxDays: 3,
  bufferMinutes: 30,
  publicHorizonDays: 7,
  refundCutoffHours: 12,
  reminderLeadHours: 24,
  storageDays: 3,
};

/** All amounts are in cents. */
export type CarBayRates = v.InferOutput<typeof carBayRatesDto>;
export type PricePair = CarBayRates[keyof CarBayRates];

export const DEFAULT_CAR_BAY_RATES: CarBayRates = {
  quickJob: { member: 1200, nonMember: 1800 },
  hourly: { member: 1000, nonMember: 1500 },
  fullDayWeekday: { member: 2500, nonMember: 3800 },
  fullDayWeekend: { member: 4500, nonMember: 7000 },
  overrunHourly: { member: 1500, nonMember: 2000 },
  overnightFee: { member: 3000, nonMember: 3000 },
};

export type CarBayRequest =
  | { tier: typeof CAR_BAY_TIER.QUICK_JOB; date: string; startHour: number }
  | { tier: typeof CAR_BAY_TIER.HOURLY; date: string; startHour: number; hours: number }
  | { tier: typeof CAR_BAY_TIER.FULL_DAY; date: string; days: number };

export type CarBayOverrun =
  | { kind: typeof CAR_BAY_OVERRUN.HOURLY; hours: number }
  | { kind: typeof CAR_BAY_OVERRUN.OVERNIGHT; nights: number; extraDays: number };

export type CarBayPeriod = { startAt: DateTime; endAt: DateTime };

/** The span of time something takes the bay out of use, including any turnover after it. */
export type CarBayBlock = { startAt: DateTime; blockedUntil: DateTime };

export type CarBayClosureRequest = {
  startDate: string;
  startHour: number;
  endDate: string;
  endHour: number;
};

export class CarBayRuleError extends UserError {}

export class CarBaySlotTakenError extends CarBayRuleError {
  constructor() {
    super('That time was just booked by someone else. Please pick another time.');
  }
}

function day(date: string) {
  const parsed = DateTime.fromISO(date, { zone: SPACE_ZONE });
  if (!parsed.isValid) throw new CarBayRuleError('Invalid date');
  return parsed.startOf('day');
}

export function isWeekend(date: string) {
  return WEEKEND_DAYS.includes(day(date).weekday);
}

export function consecutiveDates(date: string, days: number) {
  return Array.from({ length: days }, (_, i) => day(date).plus({ days: i }).toISODate()!);
}

export function toPeriod(booking: { startAt: string; endAt: string }): CarBayPeriod {
  return {
    startAt: DateTime.fromISO(booking.startAt, { zone: SPACE_ZONE }),
    endAt: DateTime.fromISO(booking.endAt, { zone: SPACE_ZONE }),
  };
}

export function toBlock(entry: { startAt: string; blockedUntil: string }): CarBayBlock {
  return {
    startAt: DateTime.fromISO(entry.startAt, { zone: SPACE_ZONE }),
    blockedUntil: DateTime.fromISO(entry.blockedUntil, { zone: SPACE_ZONE }),
  };
}

/** The space hours the bay follows: the weekly hours and the holidays. */
export type SpaceHoursView = { weekly: WeeklyHours; exceptions: HoursException[] };

const DEFAULT_HOURS: SpaceHoursView = { weekly: DEFAULT_SPACE_HOURS, exceptions: [] };

const PAST_CLOSING_MESSAGE = 'The booking runs past closing time';

/** 9–12 and 12–5 become 9–5, so a booking can run from one into the other. */
function joinTouchingPeriods(periods: HoursPeriod[]) {
  const joined: HoursPeriod[] = [];
  for (const period of periods.toSorted((a, b) => a.start.localeCompare(b.start))) {
    const previous = joined.at(-1);
    if (previous && period.start <= previous.end) {
      if (period.end > previous.end) previous.end = period.end;
    } else {
      joined.push({ ...period });
    }
  }
  return joined;
}

/** Each open period in whole hours: a :30 open rounds up and a :30 close rounds down. */
function bayRanges(periods: HoursPeriod[]) {
  return joinTouchingPeriods(periods)
    .map((period) => ({
      openHour: Math.ceil(timeToMinutes(period.start) / MINUTES_PER_HOUR),
      closeHour: Math.floor(timeToMinutes(period.end) / MINUTES_PER_HOUR),
    }))
    .filter(({ openHour, closeHour }) => closeHour > openHour);
}

/** Bay slots are whole hours, so a :30 open rounds up and a :30 close rounds down. */
function bayHours(periods: HoursPeriod[]) {
  const ranges = bayRanges(periods);
  if (ranges.length === 0) return null;
  return {
    openHour: Math.min(...ranges.map((range) => range.openHour)),
    closeHour: Math.max(...ranges.map((range) => range.closeHour)),
  };
}

export class CarBayRules {
  readonly policy: CarBayPolicy;
  readonly hours: SpaceHoursView;

  constructor(policy: CarBayPolicy, hours: SpaceHoursView = DEFAULT_HOURS) {
    this.policy = policy;
    this.hours = hours;
  }

  /** Every set of hours the bay can have, for the rows of a week grid. */
  get #allHours() {
    const periods = [
      ...Object.values(this.hours.weekly).flat(),
      ...this.hours.exceptions.flatMap((exception) => exception.periods),
    ];
    return bayHours(periods);
  }

  get earliestOpenHour() {
    return this.#allHours?.openHour ?? 0;
  }

  get latestCloseHour() {
    return this.#allHours?.closeHour ?? 0;
  }

  isClosedOn(date: string) {
    return this.#hoursOn(date) === null;
  }

  #hoursOn(date: string) {
    return bayHours(this.#periodsOn(date));
  }

  /** A holiday that closes the bay leaves it closed even when the space is open. */
  #periodsOn(date: string) {
    if (areaClosure(this.hours.exceptions, date, HOURS_AREA.CAR_BAY)) return [];
    return dayHours(this.hours.weekly, this.hours.exceptions, date).periods;
  }

  /** On a closed day the window is empty: it opens and closes at the same time. */
  openWindow(date: string) {
    const start = day(date);
    const hours = this.#hoursOn(date);
    if (!hours) return { open: start, close: start };
    return {
      open: start.set({ hour: hours.openHour }),
      close: start.set({ hour: hours.closeHour }),
    };
  }

  /** The whole-hour open periods on a day. A day can have a closed gap between them. */
  #rangesOn(date: string) {
    return bayRanges(this.#periodsOn(date));
  }

  slotHours(date: string) {
    return this.#rangesOn(date).flatMap(({ openHour, closeHour }) =>
      Array.from({ length: closeHour - openHour }, (_, i) => openHour + i),
    );
  }

  #rangeAt(date: string, startHour: number) {
    return this.#rangesOn(date).find(
      ({ openHour, closeHour }) => startHour >= openHour && startHour < closeHour,
    );
  }

  #startOfSlot(date: string, startHour: number) {
    if (!Number.isInteger(startHour) || !this.#rangeAt(date, startHour)) {
      throw new CarBayRuleError('The bay is closed at that time');
    }
    return day(date).set({ hour: startHour });
  }

  /** A Quick Job or Hourly booking must end before the open period it starts in closes. */
  #assertInOnePeriod(date: string, startHour: number, endAt: DateTime) {
    const range = this.#rangeAt(date, startHour);
    if (!range || endAt > day(date).set({ hour: range.closeHour })) {
      throw new CarBayRuleError(PAST_CLOSING_MESSAGE);
    }
  }

  #periodFor(request: CarBayRequest): CarBayPeriod {
    if (request.tier === CAR_BAY_TIER.QUICK_JOB) {
      const startAt = this.#startOfSlot(request.date, request.startHour);
      const endAt = startAt.plus({ minutes: this.policy.quickJobMinutes });
      this.#assertInOnePeriod(request.date, request.startHour, endAt);
      return { startAt, endAt };
    }

    if (request.tier === CAR_BAY_TIER.HOURLY) {
      if (!Number.isInteger(request.hours)) {
        throw new CarBayRuleError('Hourly bookings are whole hours only');
      }
      if (request.hours < this.policy.hourlyMinHours) {
        throw new CarBayRuleError(
          `Hourly bookings are at least ${this.policy.hourlyMinHours} hours`,
        );
      }
      const startAt = this.#startOfSlot(request.date, request.startHour);
      const endAt = startAt.plus({ hours: request.hours });
      this.#assertInOnePeriod(request.date, request.startHour, endAt);
      return { startAt, endAt };
    }

    const maxDays = this.policy.fullDayMaxDays;
    if (!Number.isInteger(request.days) || request.days < 1 || request.days > maxDays) {
      throw new CarBayRuleError(`Full Day bookings span 1 to ${maxDays} days`);
    }
    const dates = consecutiveDates(request.date, request.days);
    if (dates.some((date) => this.isClosedOn(date))) {
      throw new CarBayRuleError('The space is closed on one of those days');
    }
    return {
      startAt: this.openWindow(dates[0]).open,
      endAt: this.openWindow(dates.at(-1)!).close,
    };
  }

  resolvePeriod(request: CarBayRequest, now: DateTime, options: BookingOptions): CarBayPeriod {
    const period = this.#periodFor(request);
    const lastDate =
      request.tier === CAR_BAY_TIER.FULL_DAY
        ? consecutiveDates(request.date, request.days).at(-1)!
        : request.date;

    if (period.endAt > this.openWindow(lastDate).close) {
      throw new CarBayRuleError(PAST_CLOSING_MESSAGE);
    }

    const latestStart =
      request.tier === CAR_BAY_TIER.FULL_DAY
        ? this.openWindow(request.date).close
        : period.startAt.plus({ hours: 1 });
    if (latestStart <= now) {
      throw new CarBayRuleError('That time has already passed');
    }

    const horizon = this.policy.publicHorizonDays;
    const lastBookableDay = day(spaceDate(now)).plus({ days: horizon });
    if (options.enforceHorizon && period.endAt.startOf('day') > lastBookableDay) {
      throw new CarBayRuleError(`Bookings can be made up to ${horizon} days in advance`);
    }

    return period;
  }

  blockedUntil(endAt: DateTime) {
    return endAt.plus({ minutes: this.policy.bufferMinutes });
  }

  bookingBlock(period: CarBayPeriod): CarBayBlock {
    return { startAt: period.startAt, blockedUntil: this.blockedUntil(period.endAt) };
  }

  closureBlock(period: CarBayPeriod): CarBayBlock {
    return { startAt: period.startAt, blockedUntil: period.endAt };
  }

  scheduleBlocks(schedule: {
    bookings: { startAt: string; blockedUntil: string }[];
    closures: { startAt: string; endAt: string }[];
  }): CarBayBlock[] {
    return [
      ...schedule.bookings.map(toBlock),
      ...schedule.closures.map((closure) => this.closureBlock(toPeriod(closure))),
    ];
  }

  bookingConflicts(period: CarBayPeriod, block: CarBayBlock) {
    return period.startAt < block.blockedUntil && block.startAt < this.blockedUntil(period.endAt);
  }

  periodsConflict(a: CarBayPeriod, b: CarBayPeriod) {
    return this.bookingConflicts(a, this.bookingBlock(b));
  }

  requestFits(
    request: CarBayRequest,
    existing: CarBayBlock[],
    now: DateTime,
    options: BookingOptions,
  ) {
    return this.#fitsWithoutRuleError(() => {
      const period = this.resolvePeriod(request, now, options);
      return !existing.some((block) => this.bookingConflicts(period, block));
    });
  }

  resolveClosure(request: CarBayClosureRequest): CarBayPeriod {
    const startAt = this.#startOfSlot(request.startDate, request.startHour);
    const { open, close } = this.openWindow(request.endDate);
    const endAt =
      Number.isInteger(request.endHour) &&
      request.endHour > open.hour &&
      request.endHour <= close.hour &&
      open.set({ hour: request.endHour });
    if (!endAt || endAt <= startAt) {
      throw new CarBayRuleError('A closure ends after it starts and by closing time');
    }
    return { startAt, endAt };
  }

  closureFits(request: CarBayClosureRequest, existing: CarBayBlock[]) {
    return this.#fitsWithoutRuleError(() => {
      const period = this.resolveClosure(request);
      return !existing.some(
        (block) => period.startAt < block.blockedUntil && block.startAt < period.endAt,
      );
    });
  }

  #fitsWithoutRuleError(check: () => boolean) {
    try {
      return check();
    } catch (error) {
      if (error instanceof CarBayRuleError) return false;
      throw error;
    }
  }

  isRefundable(startAt: DateTime, now: DateTime) {
    return now <= startAt.minus({ hours: this.policy.refundCutoffHours });
  }

  clipToDay(block: CarBayBlock, date: string) {
    const { open, close } = this.openWindow(date);
    const start = DateTime.max(block.startAt, open);
    const end = DateTime.min(block.blockedUntil, close);
    return start < end ? { start, end } : null;
  }
}

function rate(pair: PricePair, isMember: boolean) {
  return isMember ? pair.member : pair.nonMember;
}

function memberLabel(isMember: boolean) {
  return isMember ? 'Member' : 'Non-member';
}

function fullDayRate(date: string, rates: CarBayRates) {
  return isWeekend(date) ? rates.fullDayWeekend : rates.fullDayWeekday;
}

function fullDayLineItem(date: string, rates: CarBayRates, isMember: boolean): BillingLineItem {
  const kind = isWeekend(date) ? 'Weekend' : 'Weekday';
  return {
    name: `Car Bay - Full Day ${kind}, ${day(date).toFormat('MMM d')} (${memberLabel(isMember)})`,
    quantity: 1,
    unitAmount: rate(fullDayRate(date, rates), isMember),
  };
}

function overnightLineItem(nights: number, rates: CarBayRates, isMember: boolean): BillingLineItem {
  return {
    name: `Car Bay - Overnight Fee (${memberLabel(isMember)})`,
    quantity: nights,
    unitAmount: rate(rates.overnightFee, isMember),
  };
}

export function bookingLineItems(
  request: CarBayRequest,
  rates: CarBayRates,
  isMember: boolean,
): BillingLineItem[] {
  const label = memberLabel(isMember);

  if (request.tier === CAR_BAY_TIER.QUICK_JOB) {
    return [
      {
        name: `Car Bay - Quick Job (${label})`,
        quantity: 1,
        unitAmount: rate(rates.quickJob, isMember),
      },
    ];
  }

  if (request.tier === CAR_BAY_TIER.HOURLY) {
    return [
      {
        name: `Car Bay - Hourly (${label})`,
        quantity: request.hours,
        unitAmount: rate(rates.hourly, isMember),
      },
    ];
  }

  const items = consecutiveDates(request.date, request.days).map((date) =>
    fullDayLineItem(date, rates, isMember),
  );
  const nights = request.days - 1;
  return nights > 0 ? [...items, overnightLineItem(nights, rates, isMember)] : items;
}

export function overrunLineItems(
  overrun: CarBayOverrun,
  bookingEndDate: string,
  rates: CarBayRates,
  isMember: boolean,
): BillingLineItem[] {
  if (overrun.kind === CAR_BAY_OVERRUN.HOURLY) {
    if (!Number.isInteger(overrun.hours) || overrun.hours < 1) {
      throw new CarBayRuleError('Overrun is billed in whole hours');
    }
    return [
      {
        name: `Car Bay - Overrun (${memberLabel(isMember)})`,
        quantity: overrun.hours,
        unitAmount: rate(rates.overrunHourly, isMember),
      },
    ];
  }

  if (!Number.isInteger(overrun.nights) || overrun.nights < 1) {
    throw new CarBayRuleError('Overnight charges need at least one night');
  }
  if (!Number.isInteger(overrun.extraDays) || overrun.extraDays < 0) {
    throw new CarBayRuleError('Extra days must be zero or more');
  }
  if (overrun.extraDays > overrun.nights) {
    throw new CarBayRuleError('Each extra day follows a night on the property');
  }

  const extraDates = consecutiveDates(bookingEndDate, overrun.extraDays + 1).slice(1);
  return [
    overnightLineItem(overrun.nights, rates, isMember),
    ...extraDates.map((date) => fullDayLineItem(date, rates, isMember)),
  ];
}

export function formatPeriod({ startAt, endAt }: CarBayPeriod) {
  const start = startAt.setZone(SPACE_ZONE);
  const end = endAt.setZone(SPACE_ZONE);

  if (start.hasSame(end, 'day')) {
    return `${start.toFormat('EEEE, MMMM d')}, ${start.toFormat('h:mm a')} – ${end.toFormat('h:mm a')}`;
  }
  return `${start.toFormat('EEE, MMM d, h:mm a')} – ${end.toFormat('EEE, MMM d, h:mm a')}`;
}

export function formatDollars(cents: number) {
  return `$${(cents / CENTS_PER_DOLLAR).toFixed(cents % CENTS_PER_DOLLAR === 0 ? 0 : 2)}`;
}

export function formatHour(hour: number) {
  return DateTime.fromObject({ hour }).toFormat('h a');
}
