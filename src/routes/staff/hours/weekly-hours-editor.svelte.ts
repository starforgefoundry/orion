import { submitWithToast } from '$lib/frontend/form-submit';
import { setWeeklyHours } from '$lib/remotes/endpoints/hours.remote';
import { WEEKDAYS, type HoursPeriod, type Weekday, type WeeklyHours } from '$lib/utils/hours';

const DEFAULT_PERIOD: HoursPeriod = { start: '10:00', end: '18:00' };

export class WeeklyHoursEditor {
  #saved = $state<WeeklyHours>();
  weekly = $state<WeeklyHours>();
  saving = $state(false);

  readonly weekdays: Weekday[] = WEEKDAYS;

  constructor(initial: WeeklyHours) {
    this.#saved = structuredClone(initial);
    this.weekly = structuredClone(initial);
  }

  isDirty = $derived(JSON.stringify(this.weekly) !== JSON.stringify(this.#saved));

  isValid = $derived(
    WEEKDAYS.every((day) => this.periods(day).every((period) => period.start < period.end)),
  );

  periods(day: Weekday) {
    return this.weekly?.[day] ?? [];
  }

  isOpen(day: Weekday) {
    return this.periods(day).length > 0;
  }

  setOpen(day: Weekday, open: boolean) {
    if (!this.weekly) return;
    this.weekly[day] = open ? [{ ...DEFAULT_PERIOD }] : [];
  }

  addPeriod(day: Weekday) {
    if (!this.weekly) return;
    const last = this.weekly[day].at(-1);
    this.weekly[day].push(last ? { start: last.end, end: last.end } : { ...DEFAULT_PERIOD });
  }

  removePeriod(day: Weekday, index: number) {
    this.weekly?.[day].splice(index, 1);
  }

  reset() {
    this.weekly = structuredClone($state.snapshot(this.#saved));
  }

  async save() {
    if (!this.weekly) return;
    const weekly = $state.snapshot(this.weekly);
    this.saving = true;
    const saved = await submitWithToast(() => setWeeklyHours(weekly), {
      success: 'Hours saved. Square updates in a moment.',
      error: 'Error saving hours',
    });
    this.saving = false;
    if (saved) this.#saved = weekly;
  }
}
