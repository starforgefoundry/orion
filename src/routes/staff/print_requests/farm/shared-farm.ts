import { getContext, setContext } from 'svelte';
import type { Farm } from './farm.svelte';

const FARM = Symbol('farm');

/** The two tabs of the Farm page use one instance, so they poll one time. */
export function shareFarm(farm: Farm) {
  return setContext(FARM, farm);
}

export function sharedFarm() {
  return getContext<Farm>(FARM);
}
