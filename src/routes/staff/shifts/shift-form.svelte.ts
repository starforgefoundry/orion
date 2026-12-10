import type { HoursPeriod } from '$lib/utils/hours';
import { SHIFT_SCOPE, type DatedShift, type ShiftScope } from '$lib/utils/shifts';

const DEFAULT_PERIOD: HoursPeriod = { start: '16:00', end: '21:00' };

export type ShiftChoice = {
  scope: ShiftScope;
  date: string;
  staffEmail: string;
  period: HoursPeriod;
};

export class ShiftForm {
  readonly isEdit: boolean;
  /** A one-time extra shift has no weekly pattern to change. */
  readonly canRepeat: boolean;
  staffEmail = $state('');
  date = $state('');
  period = $state<HoursPeriod>({ ...DEFAULT_PERIOD });
  scope = $state<ShiftScope>(SHIFT_SCOPE.FOLLOWING);

  constructor(options: { shift?: DatedShift; date?: string; period?: HoursPeriod }) {
    const { shift, date, period } = options;
    this.isEdit = Boolean(shift);
    this.canRepeat = !shift || shift.weeklyShiftId !== null;
    if (!this.canRepeat) this.scope = SHIFT_SCOPE.ONE_DATE;
    this.staffEmail = shift?.staffEmail ?? '';
    this.date = shift?.date ?? date ?? '';
    const initialPeriod = shift?.period ?? period;
    if (initialPeriod) this.period = { ...initialPeriod };
  }

  canSubmit = $derived(
    this.staffEmail !== '' && this.date !== '' && this.period.start < this.period.end,
  );

  toChoice(): ShiftChoice {
    return {
      scope: this.scope,
      date: this.date,
      staffEmail: this.staffEmail,
      period: $state.snapshot(this.period),
    };
  }
}
