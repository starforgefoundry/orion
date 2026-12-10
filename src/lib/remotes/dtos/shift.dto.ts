import { hoursPeriodDto } from '$lib/remotes/dtos/hours.dto';
import { enumValues } from '$lib/utils/enum';
import { SHIFT_SCOPE } from '$lib/utils/shifts';
import * as v from 'valibot';

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const MAX_NAME_LENGTH = 60;
const DATES_MESSAGE = 'The last day must be after the first day';

const isoDate = v.pipe(v.string(), v.isoDate());
const scopeDto = v.picklist(enumValues(SHIFT_SCOPE));
const optionalId = v.optional(v.string());

export const shiftWeekDto = v.object({ startDate: isoDate, endDate: isoDate });

export const saveShiftDto = v.object({
  scope: scopeDto,
  date: isoDate,
  staffEmail: v.pipe(v.string(), v.email()),
  period: hoursPeriodDto,
  /** Set when the shift being edited repeats each week. */
  weeklyShiftId: optionalId,
  /** Set when the shift being edited already has a one-time change. */
  changeId: optionalId,
});

export type SaveShiftDto = v.InferOutput<typeof saveShiftDto>;

export const removeShiftDto = v.object({
  scope: scopeDto,
  date: isoDate,
  weeklyShiftId: optionalId,
  changeId: optionalId,
});

export type RemoveShiftDto = v.InferOutput<typeof removeShiftDto>;

export const semesterDto = v.pipe(
  v.object({
    id: optionalId,
    name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_NAME_LENGTH)),
    startDate: isoDate,
    endDate: isoDate,
    /** For a new semester: copy the weekly shifts of this semester. */
    copyFromId: optionalId,
  }),
  v.check((dto) => dto.endDate > dto.startDate, DATES_MESSAGE),
);

export type SemesterDto = v.InferOutput<typeof semesterDto>;

export const staffColorDto = v.object({
  email: v.pipe(v.string(), v.email()),
  color: v.pipe(v.string(), v.regex(HEX_COLOR_PATTERN, 'Use a color like #3366ff')),
});

export type StaffMemberView = { email: string; name: string; color: string };
