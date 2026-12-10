import type { EnumValue } from '$lib/utils/enum';
import type { HoursPeriod } from '$lib/utils/hours';
import { DateTime } from 'luxon';

export const SHIFT_SCOPE = {
  FOLLOWING: 'FOLLOWING',
  ONE_DATE: 'ONE_DATE',
} as const;

export type ShiftScope = EnumValue<typeof SHIFT_SCOPE>;

/** How many staff can work at the same time. */
export const STAFF_SLOTS = 2;

/** Colors for staff who have not chosen one. They stay apart in light and dark mode. */
const STAFF_COLOR_PALETTE = [
  '#3b82f6',
  '#16a34a',
  '#a855f7',
  '#f59e0b',
  '#0891b2',
  '#db2777',
  '#65a30d',
  '#6366f1',
];

export function staffColor(index: number) {
  return STAFF_COLOR_PALETTE[index % STAFF_COLOR_PALETTE.length];
}

export type SemesterView = { id: string; name: string; startDate: string; endDate: string };

/** A shift that repeats each week from `fromDate` until `untilDate`. */
export type WeeklyShiftView = {
  id: string;
  semesterId: string;
  staffEmail: string;
  weekday: number;
  period: HoursPeriod;
  fromDate: string;
  untilDate: string;
};

/** A change to one date: a swap, a day off or an extra shift. */
export type ShiftChangeView = {
  id: string;
  date: string;
  weeklyShiftId: string | null;
  staffEmail: string;
  period: HoursPeriod;
  isRemoved: boolean;
};

/** One shift on one date, as the schedule shows it. */
export type DatedShift = {
  id: string;
  date: string;
  staffEmail: string;
  period: HoursPeriod;
  weeklyShiftId: string | null;
  changeId: string | null;
};

export function weekdayOfDate(date: string) {
  return DateTime.fromISO(date).weekday;
}

export function dayBefore(date: string) {
  return DateTime.fromISO(date).minus({ days: 1 }).toISODate()!;
}

export function semesterOn(semesters: SemesterView[], date: string) {
  return semesters.find((semester) => semester.startDate <= date && date <= semester.endDate);
}

function repeatsOn(shift: WeeklyShiftView, date: string) {
  return shift.weekday === weekdayOfDate(date) && shift.fromDate <= date && date <= shift.untilDate;
}

/** The shifts on `date`, with one-time changes applied. */
export function shiftsOn(
  date: string,
  weekly: WeeklyShiftView[],
  changes: ShiftChangeView[],
): DatedShift[] {
  const changesOnDate = changes.filter((change) => change.date === date);

  const repeating = weekly
    .filter((shift) => repeatsOn(shift, date))
    .flatMap((shift): DatedShift[] => {
      const change = changesOnDate.find((item) => item.weeklyShiftId === shift.id);
      if (change?.isRemoved) return [];
      return [
        {
          id: `${shift.id}:${date}`,
          date,
          staffEmail: change?.staffEmail ?? shift.staffEmail,
          period: change?.period ?? shift.period,
          weeklyShiftId: shift.id,
          changeId: change?.id ?? null,
        },
      ];
    });

  const extra = changesOnDate
    .filter((change) => !change.weeklyShiftId && !change.isRemoved)
    .map((change) => ({
      id: change.id,
      date,
      staffEmail: change.staffEmail,
      period: change.period,
      weeklyShiftId: null,
      changeId: change.id,
    }));

  return [...repeating, ...extra];
}

/** The staff who have a day off on `date`. */
export function staffOffOn(date: string, changes: ShiftChangeView[]) {
  return changes
    .filter((change) => change.date === date && change.isRemoved)
    .map((change) => change.staffEmail);
}

/** Every date from `startDate` to `endDate`, both included. */
export function datesBetween(startDate: string, endDate: string) {
  const dates: string[] = [];
  for (
    let day = DateTime.fromISO(startDate);
    day.toISODate()! <= endDate;
    day = day.plus({ days: 1 })
  ) {
    dates.push(day.toISODate()!);
  }
  return dates;
}
