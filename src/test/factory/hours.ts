import { HOURS_AREA, type HoursException } from '$lib/utils/hours';
import { newId } from './id';

/** A holiday that closes every area all day. */
export function hoursException(overrides: Partial<HoursException> = {}): HoursException {
  return {
    id: newId(),
    name: 'Winter Break',
    startDate: '2099-01-12',
    endDate: '2099-01-12',
    periods: [],
    closedAreas: Object.values(HOURS_AREA),
    ...overrides,
  };
}
