import type { OrderPrinter } from '$lib/server/autoplate/client';
import { localPresetName, type HostedPreset } from '$lib/server/utils/print-profiles';
import { PRINTER_MODELS } from '$lib/server/utils/sliced-file';
import { PRESET_KIND, type PresetKind } from '$lib/utils/print-farm';

/** Autoplate refuses a job with these keys. Its layout uses the values of the system preset. */
const LAYOUT_KEYS = new Set([
  'printable_area',
  'printable_height',
  'bed_exclude_area',
  'nozzle_diameter',
  'min_layer_height',
  'max_layer_height',
  'post_process',
]);
const BRIM_KEY = 'brim_type';
/** Autoplate adds a larger brim itself, because the brim needs space in the layout. */
const BRIMS: unknown[] = ['no_brim', 'auto_brim'];

function acceptedSettings({ content }: HostedPreset) {
  return Object.fromEntries(
    Object.entries(content).filter(
      ([key, value]) => !LAYOUT_KEYS.has(key) && (key !== BRIM_KEY || BRIMS.includes(value)),
    ),
  );
}

/**
 * The printers of an Autoplate job with their hosted presets. Autoplate puts each part on the first
 * printer that has space for it.
 */
export function toAutoplatePrinters(
  presets: HostedPreset[],
  filamentIds: ReadonlySet<string>,
): OrderPrinter[] {
  return Object.values(PRINTER_MODELS).flatMap((model) => {
    const ofModel = (kind: PresetKind) =>
      presets.filter((preset) => preset.printerModel === model && preset.kind === kind);
    const [machine] = ofModel(PRESET_KIND.MACHINE);
    const [process] = ofModel(PRESET_KIND.PROCESS);
    if (!machine) return [];

    return {
      name: model,
      machine: machine.parentName,
      preset: localPresetName(machine.name),
      machineSettings: acceptedSettings(machine),
      ...(process && { profile: process.parentName, profileSettings: acceptedSettings(process) }),
      filaments: ofModel(PRESET_KIND.FILAMENT)
        .filter(({ materialId }) => materialId !== null && filamentIds.has(materialId))
        .map((filament) => ({
          id: filament.materialId!,
          inherits: filament.parentName,
          preset: localPresetName(filament.name),
          settings: acceptedSettings(filament),
        })),
    };
  });
}
