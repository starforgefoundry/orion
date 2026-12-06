import type { EnumValue } from '$lib/utils/enum';
import { CarBayBookingForm } from '$lib/frontend/car-bay-booking-form.svelte';
import { submitWithToast } from '$lib/frontend/form-submit';
import { staffBookCarBay, staffCloseCarBay } from '$lib/remotes/endpoints/car-bay.remote';
import {
  CAR_BAY_TIER,
  type CarBayBlock,
  type CarBayClosureRequest,
  type CarBayRules,
} from '$lib/utils/car-bay';

/** What staff can do with an open slot on the schedule. */
export const SLOT_ACTION = { BOOK: 'book', CLOSE: 'close' } as const;
export type SlotAction = EnumValue<typeof SLOT_ACTION>;

type EntryContext = { rules: CarBayRules; blocks: () => CarBayBlock[] };

type EntryStart = { date: string; startHour: number };

export class CarBayClosureForm {
  startDate = $state('');
  startHour = $state(0);
  endDate = $state('');
  endHour = $state(0);
  reason = $state('');
  submitting = $state(false);

  #context: EntryContext;

  constructor(context: EntryContext, start: EntryStart) {
    this.#context = context;
    this.startDate = start.date;
    this.endDate = start.date;
    this.startHour = start.startHour;
    this.endHour = start.startHour + 1;
  }

  #rules() {
    return this.#context.rules;
  }

  #fits(request: CarBayClosureRequest) {
    return this.#rules().closureFits(request, this.#context.blocks());
  }

  request = $derived<CarBayClosureRequest>({
    startDate: this.startDate,
    startHour: this.startHour,
    endDate: this.endDate,
    endHour: this.endHour,
  });

  fits = $derived(this.#fits(this.request));

  period = $derived(this.fits ? this.#rules().resolveClosure(this.request) : null);

  startHourOptions = $derived(
    this.startDate
      ? this.#rules()
          .slotHours(this.startDate)
          .filter((startHour) =>
            this.#fits({
              startDate: this.startDate,
              startHour,
              endDate: this.startDate,
              endHour: startHour + 1,
            }),
          )
      : [],
  );

  endHourOptions = $derived(
    this.endDate
      ? this.#rules()
          .slotHours(this.endDate)
          .map((hour) => hour + 1)
          .filter((endHour) => this.#fits({ ...this.request, endHour }))
      : [],
  );

  setStartDate(date: string) {
    this.startDate = date;
    if (this.endDate < date) this.endDate = date;
    this.#keepEndAfterStart();
  }

  setStartHour(hour: number) {
    this.startHour = hour;
    this.#keepEndAfterStart();
  }

  #keepEndAfterStart() {
    if (this.startDate === this.endDate && this.endHour <= this.startHour) {
      this.endHour = this.startHour + 1;
    }
  }

  async submit() {
    this.submitting = true;
    const ok = await submitWithToast(
      () => staffCloseCarBay({ ...this.request, reason: this.reason }),
      { success: 'Bay closed', error: 'Failed to close the bay' },
    );
    this.submitting = false;
    return ok;
  }
}

/** A booking for the signed-in staff member, so it needs only a time. */
export class StaffBookingEntry {
  submitting = $state(false);

  readonly booking: CarBayBookingForm;

  constructor(context: EntryContext, start: EntryStart) {
    this.booking = new CarBayBookingForm(
      {
        bookings: context.blocks,
        rates: () => undefined,
        rules: context.rules,
        enforceHorizon: false,
      },
      { tier: CAR_BAY_TIER.QUICK_JOB, ...start },
    );
  }

  canSubmit = $derived(this.#fits());

  #fits() {
    return this.booking.fits;
  }

  async submit() {
    this.submitting = true;
    const ok = await submitWithToast(() => staffBookCarBay({ request: this.booking.request }), {
      success: 'Booking added',
      error: 'Failed to add booking',
    });
    this.submitting = false;
    return ok;
  }
}
