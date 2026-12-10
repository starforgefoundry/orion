import { submitWithToast } from '$lib/frontend/form-submit';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import { getSpaceHours } from '$lib/remotes/endpoints/hours.remote';
import {
  getShiftSchedule,
  getShiftStaff,
  removeShift,
  saveShift,
} from '$lib/remotes/endpoints/shift.remote';
import {
  dayHours,
  overlappingPeriods,
  uncoveredPeriods,
  type DayHours,
  type HoursPeriod,
} from '$lib/utils/hours';
import {
  semesterOn,
  shiftsOn,
  STAFF_SLOTS,
  staffOffOn,
  type DatedShift,
  type ShiftScope,
} from '$lib/utils/shifts';
import { SPACE_ZONE, spaceDate } from '$lib/utils/space';
import { DateTime } from 'luxon';
import SemestersModal from './SemestersModal.svelte';
import { placeBlocks, placePeriod, rangeHours, rangeSlotCount, visibleRange } from './shift-layout';
import type { ShiftChoice } from './shift-form.svelte';
import ShiftModal, { SHIFT_ACTION } from './ShiftModal.svelte';
import StaffColorsModal from './StaffColorsModal.svelte';

export type ScheduleDay = ShiftSchedule['days'][number];

const DAYS_IN_WEEK = 7;
const SHORT_DATE_FORMAT = 'MMM d';
const SAVE_MESSAGES = { success: 'Shift saved', error: 'Error saving the shift' };
const REMOVE_MESSAGES = { success: 'Shift removed', error: 'Error removing the shift' };

export class ShiftSchedule {
  readonly today = spaceDate(DateTime.now());
  readonly staffQuery = getShiftStaff();
  readonly hoursQuery = getSpaceHours();
  weekStart = $state(DateTime.now().setZone(SPACE_ZONE).startOf('week'));

  dates = $derived(
    Array.from(
      { length: DAYS_IN_WEEK },
      (_, offset) => this.weekStart.plus({ days: offset }).toISODate()!,
    ),
  );

  scheduleQuery = $derived(
    getShiftSchedule({ startDate: this.dates[0], endDate: this.dates[DAYS_IN_WEEK - 1] }),
  );

  staff = $derived(this.staffQuery.current ?? []);
  semesters = $derived(this.scheduleQuery.current?.semesters ?? []);

  weekLabel = $derived(
    `${this.weekStart.toFormat(SHORT_DATE_FORMAT)} – ${this.weekStart.plus({ days: DAYS_IN_WEEK - 1 }).toFormat('MMM d, yyyy')}`,
  );

  /** The semester of the first day in the week that has one. */
  semester = $derived(
    this.dates.map((date) => semesterOn(this.semesters, date)).find((semester) => semester),
  );

  semesterLabel = $derived(
    this.semester
      ? `${DateTime.fromISO(this.semester.startDate).toFormat(SHORT_DATE_FORMAT)} – ${DateTime.fromISO(this.semester.endDate).toFormat(SHORT_DATE_FORMAT)}`
      : '',
  );

  isLoaded = $derived(
    this.scheduleQuery.current !== undefined && this.hoursQuery.current !== undefined,
  );

  shifts = $derived.by(() => {
    const schedule = this.scheduleQuery.current;
    if (!schedule) return [];
    return this.dates.flatMap((date) => shiftsOn(date, schedule.weekly, schedule.changes));
  });

  #hours = $derived.by(() => {
    const hours = this.hoursQuery.current;
    if (!hours) return [];
    return this.dates.map((date) => dayHours(hours.weekly, hours.exceptions, date));
  });

  range = $derived(
    visibleRange([
      ...this.#hours.flatMap((day) => day.periods),
      ...this.shifts.map((shift) => shift.period),
    ]),
  );

  hourMarks = $derived(rangeHours(this.range));
  slotCount = $derived(rangeSlotCount(this.range));

  days = $derived(this.#hours.map((hours) => this.#layoutDay(hours)));

  #layoutDay(hours: DayHours) {
    const shifts = this.shifts.filter((shift) => shift.date === hours.date);
    const periods = shifts.map((shift) => shift.period);
    const shiftBlocks = placeBlocks(shifts, (shift) => shift.period, this.range);
    const laneCount = Math.max(STAFF_SLOTS, ...shiftBlocks.map((block) => block.lane + 1));
    const noStaff = uncoveredPeriods(hours.periods, periods);
    const oneStaff = uncoveredPeriods(
      uncoveredPeriods(hours.periods, overlappingPeriods(periods)),
      noStaff,
    );
    const openSlots = Array.from({ length: STAFF_SLOTS }, (_, lane) =>
      uncoveredPeriods(
        oneStaff,
        shiftBlocks.filter((block) => block.lane === lane).map((block) => block.item.period),
      ).map((period) => ({ lane, period, ...placePeriod(period, this.range) })),
    ).flat();
    const changes = this.scheduleQuery.current?.changes ?? [];

    return {
      ...hours,
      isClosed: hours.periods.length === 0,
      offStaff: staffOffOn(hours.date, changes).map((email) => this.staffName(email)),
      laneCount,
      openBlocks: hours.periods.map((period) => placePeriod(period, this.range)),
      noStaffBlocks: noStaff.map((period) => ({ period, ...placePeriod(period, this.range) })),
      openSlots,
      shiftBlocks,
    };
  }

  staffColor(email: string) {
    return this.staff.find((member) => member.email === email)?.color;
  }

  staffName(email: string) {
    return this.staff.find((member) => member.email === email)?.name ?? email;
  }

  semesterOn(date: string) {
    return semesterOn(this.semesters, date);
  }

  previousWeek() {
    this.weekStart = this.weekStart.minus({ weeks: 1 });
  }

  nextWeek() {
    this.weekStart = this.weekStart.plus({ weeks: 1 });
  }

  thisWeek() {
    this.weekStart = DateTime.now().setZone(SPACE_ZONE).startOf('week');
  }

  async refresh() {
    await this.scheduleQuery.refresh();
  }

  async addShift(date = this.today, period?: HoursPeriod) {
    const result = await modalManager.show(ShiftModal, {
      staff: this.staff,
      semesterOn: (day: string) => this.semesterOn(day),
      date,
      period,
    });
    if (result?.action === SHIFT_ACTION.SAVE) await this.#save(result.choice);
  }

  async editShift(shift: DatedShift) {
    const result = await modalManager.show(ShiftModal, {
      staff: this.staff,
      semesterOn: (day: string) => this.semesterOn(day),
      shift,
    });
    if (result?.action === SHIFT_ACTION.SAVE) await this.#save(result.choice, shift);
    if (result?.action === SHIFT_ACTION.REMOVE) await this.#remove(shift, result.scope);
  }

  async openSemesters() {
    await modalManager.show(SemestersModal, {
      semesters: this.semesters,
      today: this.today,
      onSaved: () => this.refresh(),
    });
  }

  openStaffColors() {
    modalManager.show(StaffColorsModal, { staff: this.staff });
  }

  async #save(choice: ShiftChoice, shift?: DatedShift) {
    const ids = {
      weeklyShiftId: shift?.weeklyShiftId ?? undefined,
      changeId: shift?.changeId ?? undefined,
    };
    await submitWithToast(() => saveShift({ ...choice, ...ids }), SAVE_MESSAGES);
    await this.refresh();
  }

  async #remove(shift: DatedShift, scope: ShiftScope) {
    const dto = {
      scope,
      date: shift.date,
      weeklyShiftId: shift.weeklyShiftId ?? undefined,
      changeId: shift.changeId ?? undefined,
    };
    await submitWithToast(() => removeShift(dto), REMOVE_MESSAGES);
    await this.refresh();
  }
}
