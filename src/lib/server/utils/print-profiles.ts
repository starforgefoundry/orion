import { env } from '$env/dynamic/private';
import type { components } from '$lib/server/farm/plugin-api';
import type { SlotSetting } from '$lib/server/repositories/farm.repository';
import type { PrintFilamentProduct, PrintMaterial } from '$lib/server/db/schema';
import type { HostedProfile } from '$lib/server/repositories/print-profile.repository';
import type { ProductPrices } from '$lib/server/repositories/print-product.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import { nozzleTemps, toTrayColor } from '$lib/server/utils/bambu-filament';
import { CENTS_PER_DOLLAR } from '$lib/utils/billing';
import { PRESET_KIND, type SlicedFilament } from '$lib/utils/print-farm';
import { DateTime } from 'luxon';

type Schemas = components['schemas'];

export const BUNDLE_ID = 'orionfarm';
export const BUNDLE_NAME = 'OrionFarm';
/** `AGENT_ID` of the Orion plugin. OrcaSlicer uses the plugin only for a machine that names it. */
const PLUGIN_AGENT_ID = 'orion';
const PRESET_VERSION = '2.5.0.0';
/** OrcaSlicer gives the plate of the printer model only to a system preset, not to a preset that inherits from it. */
const BED_TYPE = 'Textured PEI Plate';
const VENDOR_SUFFIX = / Lab$/;
const FORBIDDEN_NAME_CHARACTERS = /[/\\<>:"|?*]/g;

export type FilamentProfile = HostedProfile & {
  material: PrintMaterial;
  product: PrintFilamentProduct;
};

/** The hosted presets of the materials that are not archived. */
export function filamentProfiles(profiles: HostedProfile[]) {
  return profiles.filter(
    (profile): profile is FilamentProfile =>
      profile.material !== null && profile.product !== null && !profile.material.archived,
  );
}

/** OrcaSlicer stores most filament settings as a list with one value for each nozzle. */
function firstSetting(profile: Pick<HostedProfile, 'settings'> | undefined, key: string) {
  const value = profile?.settings[key];
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' && first !== '' ? first : undefined;
}

/** A preset has only the settings that differ from its parent, so the product gives the default. */
export function filamentTypeOf(profile: Pick<FilamentProfile, 'settings' | 'product'>) {
  return firstSetting(profile, 'filament_type') ?? profile.product.baseType;
}

/** What the printer shows and heats for a slot. */
export function toSlotSetting(
  material: PrintMaterial,
  product: PrintFilamentProduct,
  profile: FilamentProfile | undefined,
): SlotSetting {
  const defaults = nozzleTemps(product.baseType);
  return {
    filament_id: firstSetting(profile, 'filament_id') ?? material.filamentId,
    type: firstSetting(profile, 'filament_type') ?? product.baseType,
    color: toTrayColor(material.colorHex),
    nozzle_temp_min: Number(firstSetting(profile, 'nozzle_temperature_range_low') ?? defaults.min),
    nozzle_temp_max: Number(firstSetting(profile, 'nozzle_temperature_range_high') ?? defaults.max),
  };
}

export function toPluginMaterial(
  material: PrintMaterial,
  prices: ProductPrices | undefined,
): Schemas['Material'] {
  return {
    id: material.id,
    product_id: material.productId,
    vendor: material.vendor,
    material_type: material.materialType,
    color_name: material.colorName,
    color_hex: material.colorHex.toUpperCase(),
    sale_cents_per_kg: prices?.sale ?? 0,
  };
}

/** The name of a hosted preset in OrcaSlicer and in its files. */
export function localPresetName(name: string) {
  return `_local/${BUNDLE_ID}/${name}`;
}

export type FilamentMatch = { exact: PrintMaterial | null; choices: PrintMaterial[] };

/**
 * Finds the material that the slicer named. Orion never guesses one: with no exact match, a staff
 * member selects from the materials that have the same filament type.
 */
export function matchFilament(
  filament: SlicedFilament,
  printerModel: string,
  profiles: FilamentProfile[],
): FilamentMatch {
  const ofModel = profiles.filter((profile) => profile.printerModel === printerModel);
  const exact = ofModel.find(
    ({ name, material }) =>
      filament.presetName === localPresetName(name) &&
      filament.colorHex === material.colorHex.toUpperCase(),
  );
  if (exact) return { exact: exact.material, choices: [] };
  return {
    exact: null,
    choices: ofModel
      .filter((profile) => filamentTypeOf(profile) === filament.filamentType)
      .map((profile) => profile.material),
  };
}

export function presetName(material: PrintMaterial, printerModel: string) {
  const vendor = material.vendor.replace(VENDOR_SUFFIX, '');
  return `${vendor} ${material.materialType} ${material.colorName} ${printerModel}`.replace(
    FORBIDDEN_NAME_CHARACTERS,
    '-',
  );
}

/**
 * A preset keeps its name, because sliced files have it. A new preset can take the name of an
 * archived material, but not the name of a preset in use.
 */
export function presetNameFor(
  material: PrintMaterial,
  printerModel: string,
  profiles: HostedProfile[],
) {
  const present = profiles.find(
    (profile) => profile.materialId === material.id && profile.printerModel === printerModel,
  );
  if (present) return present.name;
  const inUse = new Set(
    profiles.filter((profile) => !profile.material?.archived).map((profile) => profile.name),
  );
  const name = presetName(material, printerModel);
  let free = name;
  for (let suffix = 2; inUse.has(free); suffix++) free = `${name} ${suffix}`;
  return free;
}

const SETTINGS_ID_KEY = {
  machine: 'printer_settings_id',
  filament: 'filament_settings_id',
} as const;

function farmSettings(profile: HostedProfile, prices: ProductPrices | undefined) {
  if (profile.kind === PRESET_KIND.MACHINE) {
    return {
      printer_agent: PLUGIN_AGENT_ID,
      print_host: env.FRONTEND_URL ?? '',
      bbl_use_printhost: '0',
      default_bed_type: BED_TYPE,
    };
  }
  if (!profile.material) return {};
  return {
    default_filament_colour: [profile.material.colorHex.toUpperCase()],
    filament_cost: [String((prices?.sale ?? 0) / CENTS_PER_DOLLAR)],
  };
}

/** The complete preset file, as OrcaSlicer reads it. */
function presetContent(profile: HostedProfile, prices: ProductPrices | undefined) {
  const { kind, name } = profile;
  return {
    ...profile.settings,
    ...farmSettings(profile, prices),
    type: kind,
    name,
    from: 'User',
    instantiation: 'true',
    inherits: profile.parentName,
    [SETTINGS_ID_KEY[kind]]: kind === PRESET_KIND.FILAMENT ? [name] : name,
    version: PRESET_VERSION,
  };
}

export type HostedPreset = HostedProfile & { content: ReturnType<typeof presetContent> };

/** The presets that OrcaSlicer gets from Orion, through the plugin and through Autoplate. */
export async function hostedPresets(repos: ServiceRepositories): Promise<HostedPreset[]> {
  const profiles = await repos.printProfileRepository.getAll();
  const filaments = filamentProfiles(profiles);
  const prices = await repos.printProductRepository.getPrices([
    ...new Set(filaments.map(({ product }) => product.id)),
  ]);
  return [...profiles.filter(({ kind }) => kind !== PRESET_KIND.FILAMENT), ...filaments].map(
    (profile) => ({
      ...profile,
      content: presetContent(profile, prices.get(profile.product?.id ?? '')),
    }),
  );
}

/** A new color gets the published settings of its product. */
export async function addMaterialPresets(repos: ServiceRepositories, material: PrintMaterial) {
  const profiles = await repos.printProfileRepository.getAll();
  const published = profiles
    .filter((profile) => profile.material?.productId === material.productId)
    .toSorted((a, b) => a.updatedDate.toMillis() - b.updatedDate.toMillis());
  const newestOfModel = new Map(published.map((profile) => [profile.printerModel, profile]));
  for (const [printerModel, profile] of newestOfModel) {
    const present = published.find(
      (other) => other.materialId === material.id && other.printerModel === printerModel,
    );
    if (present) continue;
    await repos.printProfileRepository.save({
      kind: PRESET_KIND.FILAMENT,
      name: presetNameFor(material, printerModel, profiles),
      printerModel,
      materialId: material.id,
      parentName: profile.parentName,
      settings: profile.settings,
      actorEmail: profile.actorEmail,
      updatedDate: DateTime.now(),
    });
  }
}
