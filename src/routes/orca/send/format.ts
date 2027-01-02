import type { components } from '$lib/server/farm/plugin-api';
import { MILLIGRAMS_PER_GRAM } from '$lib/utils/print-farm';
import { materialLabel } from '$lib/utils/print-materials';

type Schemas = components['schemas'];

const HOSTED_PREFIX = '_local/orionfarm/';
const SMALL_GRAMS = 10;

export function formatGrams(milligrams: number): string {
  const grams = milligrams / MILLIGRAMS_PER_GRAM;
  return `${grams < SMALL_GRAMS ? Number(grams.toFixed(1)) : Math.round(grams)} g`;
}

export function materialText({ material_type, color_name }: Schemas['Material']): string {
  return materialLabel({ materialType: material_type, colorName: color_name });
}

/** A hosted preset has no match only when the project has a different color, so the color tells more than the name. */
export function slicedName({
  preset_name,
  filament_type,
  color_hex,
}: Schemas['FilamentManifest']): string {
  return preset_name.startsWith(HOSTED_PREFIX) ? `${filament_type} · ${color_hex}` : preset_name;
}
