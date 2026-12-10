import { getSpaceHours } from '$lib/remotes/endpoints/hours.remote';
import {
  getCarBayAvailability,
  getCarBayPolicy,
  getCarBayRates,
} from '$lib/remotes/endpoints/settings.remote';

/** The bay's prices, rules, open hours and whether it takes bookings at all. */
export class CarBayOffer {
  #rates = getCarBayRates();
  #policy = getCarBayPolicy();
  #availability = getCarBayAvailability();
  #hours = getSpaceHours();

  get rates() {
    return this.#rates.current;
  }

  get policy() {
    return this.#policy.current;
  }

  /** The space hours, which the bay follows. */
  get hours() {
    return this.#hours.current;
  }

  get loading() {
    return (
      this.#rates.loading ||
      this.#policy.loading ||
      this.#availability.loading ||
      this.#hours.loading
    );
  }

  get closed() {
    const availability = this.#availability.current;
    return !!availability && !availability.isOpen;
  }
}
