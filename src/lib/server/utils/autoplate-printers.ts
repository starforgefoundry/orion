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

function acceptedSettings({ content }: HostedPreset) {
  return Object.fromEntries(Object.entries(content).filter(([key]) => !LAYOUT_KEYS.has(key)));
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
    if (!machine) return [];

    return {
      name: model,
      machine: machine.parentName,
      preset: localPresetName(machine.name),
      machineSettings: acceptedSettings(machine),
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
