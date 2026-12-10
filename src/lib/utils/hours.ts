import type { EnumValue } from './enum.ts';
import { DateTime } from 'luxon';

const PERIOD_TIME_FORMAT = 'HH:mm';
const DISPLAY_TIME_FORMAT = 'h:mm a';
const DISPLAY_HOUR_FORMAT = 'h a';
const MERIDIEM_FORMAT = 'a';
const HOUR_ONLY_FORMAT = 'h';
const HOUR_MINUTE_FORMAT = 'h:mm';

export const WEEKDAY = {
  MON: 'MON',
  TUE: 'TUE',
  WED: 'WED',
  THU: 'THU',
  FRI: 'FRI',
  SAT: 'SAT',
  SUN: 'SUN',
} as const;

export type Weekday = EnumValue<typeof WEEKDAY>;

/** In Luxon weekday order, where Monday is 1. */
export const WEEKDAYS: Weekday[] = Object.values(WEEKDAY);

export const WEEKDAY_NAMES: Record<Weekday, string> = {
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
  SUN: 'Sunday',
};

export const HOURS_AREA = {
  PRINT_REQUESTS: 'PRINT_REQUESTS',
  CLASSES: 'CLASSES',
  CAR_BAY: 'CAR_BAY',
  SERVICE_REQUESTS: 'SERVICE_REQUESTS',
} as const;

export type HoursArea = EnumValue<typeof HOURS_AREA>;

export const HOURS_AREA_NAMES: Record<HoursArea, string> = {
  PRINT_REQUESTS: 'Print requests',
  CLASSES: 'Classes',
  CAR_BAY: 'Car bay',
  SERVICE_REQUESTS: 'Service requests',
};

/** Local "HH:mm" times. */
export type HoursPeriod = { start: string; end: string };

export type WeeklyHours = Record<Weekday, HoursPeriod[]>;

const DEFAULT_WEEKDAY_HOURS: HoursPeriod[] = [{ start: '16:00', end: '21:00' }];
const DEFAULT_WEEKEND_HOURS: HoursPeriod[] = [{ start: '12:00', end: '21:00' }];

/** The hours before staff set any. The same as the first car bay hours. */
export const DEFAULT_SPACE_HOURS: WeeklyHours = {
  MON: DEFAULT_WEEKDAY_HOURS,
  TUE: DEFAULT_WEEKDAY_HOURS,
  WED: DEFAULT_WEEKDAY_HOURS,
  THU: DEFAULT_WEEKDAY_HOURS,
  FRI: DEFAULT_WEEKDAY_HOURS,
  SAT: DEFAULT_WEEKEND_HOURS,
  SUN: DEFAULT_WEEKEND_HOURS,
};

export type HoursException = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  /** Empty means closed all day. */
  periods: HoursPeriod[];
  closedAreas: HoursArea[];
};

export type DayHours = {
  date: string;
  periods: HoursPeriod[];
  exception?: HoursException;
};

export function weekdayOf(date: string): Weekday {
  return WEEKDAYS[DateTime.fromISO(date).weekday - 1];
}

export function exceptionOn(exceptions: HoursException[], date: string) {
  return exceptions.find((exception) => exception.startDate <= date && date <= exception.endDate);
}

const REOPEN_DATE_FORMAT = 'EEEE, MMMM d';

/** "Closed for Christmas. We open again on Sunday, December 27." */
export function closureMessage(exception: Pick<HoursException, 'name' | 'endDate'>) {
  const reopensOn = DateTime.fromISO(exception.endDate).plus({ days: 1 });
  return `Closed for ${exception.name}. We open again on ${reopensOn.toFormat(REOPEN_DATE_FORMAT)}.`;
}

/** The exception that closes `area` on `date`, if any. */
export function areaClosure(exceptions: HoursException[], date: string, area: HoursArea) {
  return exceptions.find(
    (exception) =>
      exception.startDate <= date &&
      date <= exception.endDate &&
      exception.closedAreas.includes(area),
  );
}

export function dayHours(
  weekly: WeeklyHours,
  exceptions: HoursException[],
  date: string,
): DayHours {
  const exception = exceptionOn(exceptions, date);
  return {
    date,
    periods: exception ? exception.periods : weekly[weekdayOf(date)],
    exception,
  };
}

export const MINUTES_PER_HOUR = 60;

/** Minutes after midnight for a "HH:mm" time. */
export function timeToMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * MINUTES_PER_HOUR + minutes;
}

export function formatPeriodTime(time: string) {
  const parsed = DateTime.fromFormat(time, PERIOD_TIME_FORMAT);
  return parsed.toFormat(parsed.minute === 0 ? DISPLAY_HOUR_FORMAT : DISPLAY_TIME_FORMAT);
}

export function formatPeriod(period: HoursPeriod) {
  return `${formatPeriodTime(period.start)} – ${formatPeriodTime(period.end)}`;
}

/** "4–6 PM" when both times share AM or PM, else "11 AM – 2 PM". */
export function formatPeriodShort(period: HoursPeriod) {
  const start = DateTime.fromFormat(period.start, PERIOD_TIME_FORMAT);
  const end = DateTime.fromFormat(period.end, PERIOD_TIME_FORMAT);
  if (start.toFormat(MERIDIEM_FORMAT) !== end.toFormat(MERIDIEM_FORMAT))
    return formatPeriod(period);
  const startText = start.toFormat(start.minute === 0 ? HOUR_ONLY_FORMAT : HOUR_MINUTE_FORMAT);
  return `${startText}–${formatPeriodTime(period.end)}`;
}

const SHORT_WEEKDAY_NAMES: Record<Weekday, string> = {
  MON: 'Mon',
  TUE: 'Tue',
  WED: 'Wed',
  THU: 'Thu',
  FRI: 'Fri',
  SAT: 'Sat',
  SUN: 'Sun',
};

/** "Open Mon–Fri 4 PM – 9 PM, Sat–Sun 12 PM – 9 PM." Days in a row with the same hours join. */
export function weeklyHoursSummary(weekly: WeeklyHours) {
  const groups: { first: Weekday; last: Weekday; hours: string }[] = [];
  for (const day of WEEKDAYS) {
    if (weekly[day].length === 0) continue;
    const hours = formatPeriods(weekly[day]);
    const previous = groups.at(-1);
    const follows = previous && WEEKDAYS.indexOf(day) === WEEKDAYS.indexOf(previous.last) + 1;
    if (previous && follows && previous.hours === hours) previous.last = day;
    else groups.push({ first: day, last: day, hours });
  }
  if (groups.length === 0) return 'Closed for now.';
  const parts = groups.map(({ first, last, hours }) => {
    const days =
      first === last
        ? SHORT_WEEKDAY_NAMES[first]
        : `${SHORT_WEEKDAY_NAMES[first]}–${SHORT_WEEKDAY_NAMES[last]}`;
    return `${days} ${hours}`;
  });
  return `Open ${parts.join(', ')}.`;
}

export function formatPeriods(periods: HoursPeriod[]) {
  if (periods.length === 0) return 'Closed';
  return periods.map(formatPeriod).join(', ');
}

/** Each period closes after it opens, and no two periods share time. */
export function periodsAreValid(periods: HoursPeriod[]) {
  return periods.every((period) => period.start < period.end) && !periodsOverlap(periods);
}

/** Whether any two periods share time. Periods that only touch do not overlap. */
export function periodsOverlap(periods: HoursPeriod[]) {
  const sorted = periods.toSorted((a, b) => a.start.localeCompare(b.start));
  return sorted.some((period, index) => index > 0 && period.start < sorted[index - 1].end);
}

/** The times that two or more of `periods` cover. */
export function overlappingPeriods(periods: HoursPeriod[]) {
  return periods.flatMap((first, index) =>
    periods.slice(index + 1).flatMap((second) => {
      const start = first.start > second.start ? first.start : second.start;
      const end = first.end < second.end ? first.end : second.end;
      return start < end ? [{ start, end }] : [];
    }),
  );
}

/** The open times in `periods` that no item in `covered` overlaps. */
export function uncoveredPeriods(periods: HoursPeriod[], covered: HoursPeriod[]) {
  const sorted = covered.toSorted((a, b) => a.start.localeCompare(b.start));
  return periods.flatMap((period) => {
    const gaps: HoursPeriod[] = [];
    let cursor = period.start;
    for (const cover of sorted) {
      if (cover.end <= cursor || cover.start >= period.end) continue;
      if (cover.start > cursor) gaps.push({ start: cursor, end: cover.start });
      if (cover.end > cursor) cursor = cover.end;
    }
    if (cursor < period.end) gaps.push({ start: cursor, end: period.end });
    return gaps;
  });
}
