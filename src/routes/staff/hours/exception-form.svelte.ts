import { submitWithToast } from '$lib/frontend/form-submit';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import type { ClosureConflicts } from '$lib/remotes/dtos/hours.dto';
import { getClosureConflicts, saveHoursException } from '$lib/remotes/endpoints/hours.remote';
import {
  HOURS_AREA,
  type HoursArea,
  type HoursException,
  type HoursPeriod,
} from '$lib/utils/hours';
import ClosureConflictsModal from './ClosureConflictsModal.svelte';

export const DAY_MODE = {
  CLOSED: 'CLOSED',
  CUSTOM: 'CUSTOM',
} as const;

export type DayMode = (typeof DAY_MODE)[keyof typeof DAY_MODE];

const DEFAULT_PERIOD: HoursPeriod = { start: '10:00', end: '15:00' };
const ALL_AREAS = Object.values(HOURS_AREA);

export function hasConflicts(conflicts: ClosureConflicts) {
  return conflicts.carBay.length > 0 || conflicts.classes.length > 0 || conflicts.shifts.length > 0;
}

export class HoursExceptionForm {
  readonly id: string | undefined;
  name = $state('');
  startDate = $state('');
  endDate = $state('');
  mode = $state<DayMode>(DAY_MODE.CLOSED);
  periods = $state<HoursPeriod[]>([{ ...DEFAULT_PERIOD }]);
  closedAreas = $state<HoursArea[]>([...ALL_AREAS]);
  submitting = $state(false);

  constructor(exception?: HoursException) {
    this.id = exception?.id;
    if (!exception) return;
    this.name = exception.name;
    this.startDate = exception.startDate;
    this.endDate = exception.endDate;
    this.mode = exception.periods.length === 0 ? DAY_MODE.CLOSED : DAY_MODE.CUSTOM;
    if (exception.periods.length > 0) this.periods = structuredClone(exception.periods);
    this.closedAreas = [...exception.closedAreas];
  }

  canSubmit = $derived(
    this.name.trim() !== '' &&
      this.startDate !== '' &&
      this.endDate >= this.startDate &&
      (this.mode === DAY_MODE.CLOSED || this.periods.every((period) => period.start < period.end)),
  );

  setStartDate(date: string) {
    this.startDate = date;
    if (!this.endDate || this.endDate < date) this.endDate = date;
  }

  isAreaClosed(area: HoursArea) {
    return this.closedAreas.includes(area);
  }

  setAreaClosed(area: HoursArea, closed: boolean) {
    this.closedAreas = closed
      ? [...this.closedAreas, area]
      : this.closedAreas.filter((item) => item !== area);
  }

  addPeriod() {
    const last = this.periods.at(-1);
    this.periods.push(last ? { start: last.end, end: last.end } : { ...DEFAULT_PERIOD });
  }

  removePeriod(index: number) {
    this.periods.splice(index, 1);
  }

  toException() {
    return {
      id: this.id,
      name: this.name.trim(),
      startDate: this.startDate,
      endDate: this.endDate,
      periods: this.mode === DAY_MODE.CLOSED ? [] : $state.snapshot(this.periods),
      closedAreas: $state.snapshot(this.closedAreas),
    };
  }

  /** Shows who is booked on the closed days before it saves. Resolves to whether it saved. */
  async submit() {
    const exception = this.toException();
    this.submitting = true;
    try {
      const conflicts = await getClosureConflicts(exception);
      let cancelShifts = false;
      if (hasConflicts(conflicts)) {
        const choice = await modalManager.show(ClosureConflictsModal, {
          name: exception.name,
          conflicts,
        });
        if (!choice) return false;
        cancelShifts = choice.cancelShifts;
      }
      return await submitWithToast(() => saveHoursException({ exception, cancelShifts }), {
        success: `${exception.name} saved`,
        error: 'Error saving holiday hours',
      });
    } finally {
      this.submitting = false;
    }
  }
}
