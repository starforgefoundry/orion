import { enumValues } from '$lib/utils/enum';
import { HOURS_AREA, periodsOverlap, WEEKDAYS } from '$lib/utils/hours';
import * as v from 'valibot';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_NAME_LENGTH = 100;

const isoDate = v.pipe(v.string(), v.isoDate());
const localTime = v.pipe(v.string(), v.regex(TIME_PATTERN, 'Use HH:mm times'));

export const hoursPeriodDto = v.pipe(
  v.object({ start: localTime, end: localTime }),
  v.check((period) => period.start < period.end, 'The close time must be after the open time'),
);

const periodsDto = v.pipe(
  v.array(hoursPeriodDto),
  v.check((periods) => !periodsOverlap(periods), 'Open times on one day cannot overlap'),
);

export const weeklyHoursDto = v.object(
  Object.fromEntries(WEEKDAYS.map((day) => [day, periodsDto])) as Record<
    (typeof WEEKDAYS)[number],
    typeof periodsDto
  >,
);

const hoursAreaDto = v.picklist(enumValues(HOURS_AREA));

const exceptionFields = {
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_NAME_LENGTH)),
  startDate: isoDate,
  endDate: isoDate,
  periods: periodsDto,
  closedAreas: v.array(hoursAreaDto),
};

const DATES_MESSAGE = 'The last day must be on or after the first day';

export const hoursExceptionDto = v.pipe(
  v.object({ id: v.optional(v.string()), ...exceptionFields }),
  v.check((dto) => dto.endDate >= dto.startDate, DATES_MESSAGE),
);

export type HoursExceptionDto = v.InferOutput<typeof hoursExceptionDto>;

export const saveHoursExceptionDto = v.object({
  exception: hoursExceptionDto,
  cancelShifts: v.boolean(),
});

export type SaveHoursExceptionDto = v.InferOutput<typeof saveHoursExceptionDto>;

export const closureConflictsQueryDto = hoursExceptionDto;

export const hoursExceptionIdDto = v.object({ id: v.string() });

export type ContactPerson = { name: string; phone: string; email: string };

export type CarBayConflict = ContactPerson & { id: string; when: string; tier: string };

export type ClassConflict = {
  id: string;
  name: string;
  when: string;
  attendees: (ContactPerson & { quantity: number })[];
};

export type ShiftConflict = { id: string; staffName: string; when: string };

export type ClosureConflicts = {
  carBay: CarBayConflict[];
  classes: ClassConflict[];
  shifts: ShiftConflict[];
};

export type SquareHoursSyncStatus = { syncedAt: string; ok: boolean; message: string };
