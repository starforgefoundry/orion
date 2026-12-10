import { MINUTES_PER_HOUR, timeToMinutes, type HoursPeriod } from '$lib/utils/hours';

const DEFAULT_RANGE = { startHour: 12, endHour: 21 };

/** Stripes for the times when the space is closed. */
export const CLOSED_PATTERN =
  'repeating-linear-gradient(135deg, color-mix(in srgb, var(--foreground) 14%, transparent) 0 5px, color-mix(in srgb, var(--foreground) 6%, transparent) 5px 10px)';
const SLOTS_PER_HOUR = 2;

export type TimeRange = { startHour: number; endHour: number };

/** A position along the time axis, as percents of the whole axis. */
export type AxisPosition = { offset: number; size: number };

export type PlacedBlock<T> = AxisPosition & { item: T; lane: number };

/** The whole hours that show all the given periods. */
export function visibleRange(periods: HoursPeriod[]): TimeRange {
  if (periods.length === 0) return DEFAULT_RANGE;
  const starts = periods.map((period) => timeToMinutes(period.start));
  const ends = periods.map((period) => timeToMinutes(period.end));
  return {
    startHour: Math.floor(Math.min(...starts) / MINUTES_PER_HOUR),
    endHour: Math.ceil(Math.max(...ends) / MINUTES_PER_HOUR),
  };
}

export function rangeHours(range: TimeRange) {
  return Array.from({ length: range.endHour - range.startHour }, (_, i) => range.startHour + i);
}

export function rangeSlotCount(range: TimeRange) {
  return (range.endHour - range.startHour) * SLOTS_PER_HOUR;
}

export function placePeriod(period: HoursPeriod, range: TimeRange): AxisPosition {
  const rangeStart = range.startHour * MINUTES_PER_HOUR;
  const rangeLength = (range.endHour - range.startHour) * MINUTES_PER_HOUR;
  const start = timeToMinutes(period.start) - rangeStart;
  const end = timeToMinutes(period.end) - rangeStart;
  return { offset: (start / rangeLength) * 100, size: ((end - start) / rangeLength) * 100 };
}

/** Puts each item in the first lane that is free. Items that touch only at an edge share a lane. */
export function placeBlocks<T>(
  items: T[],
  periodOf: (item: T) => HoursPeriod,
  range: TimeRange,
): PlacedBlock<T>[] {
  const sorted = items.toSorted((a, b) => periodOf(a).start.localeCompare(periodOf(b).start));
  const laneEnds: string[] = [];
  return sorted.map((item) => {
    const period = periodOf(item);
    let lane = laneEnds.findIndex((end) => end <= period.start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = period.end;
    return { item, lane, ...placePeriod(period, range) };
  });
}
