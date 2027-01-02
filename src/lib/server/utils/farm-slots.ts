import type { PrintMaterial } from '$lib/server/db/schema';
import type { FarmPrinter } from '$lib/server/repositories/farm.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import { filamentProfiles, toSlotSetting } from '$lib/server/utils/print-profiles';
import { PRINTER_LABEL_PREFIX } from '$lib/utils/print-materials';

/** Old labels have it before the name of the printer, e.g. "SF-StarforgeP1SD" for "P1S D". */
const SPACE_NAME = /^(starforge|sf)(?=.)/;

const compact = (name: string) => name.replaceAll(' ', '').toLowerCase();
const withoutSpaceName = (name: string) => compact(name).replace(SPACE_NAME, '');

/** Undefined when more than one printer fits, because a wrong printer gets wrong filaments. */
export function printerForLabel<Printer extends { name: string }>(
  printers: Printer[],
  label: string,
) {
  if (!label.startsWith(PRINTER_LABEL_PREFIX)) return undefined;
  const labelName = label.slice(PRINTER_LABEL_PREFIX.length);
  return [compact, withoutSpaceName]
    .map((toKey) => printers.filter(({ name }) => toKey(name) === toKey(labelName)))
    .find((fits) => fits.length === 1)?.[0];
}

/** Tells OrionFarm the material of a slot, with the setting of its hosted preset. */
export async function assignSlot(
  repos: ServiceRepositories,
  printer: Pick<FarmPrinter, 'id' | 'model'>,
  slot: number,
  material: PrintMaterial,
  actor: string,
) {
  const [products, profiles] = await Promise.all([
    repos.printProductRepository.getAll(),
    repos.printProfileRepository.getAll(),
  ]);
  const product = products.find((candidate) => candidate.id === material.productId)!;
  const profile = filamentProfiles(profiles).find(
    (candidate) =>
      candidate.material.id === material.id && candidate.printerModel === printer.model,
  );
  await repos.farmRepository.setSlot(printer.id, slot, {
    actor,
    material_ref: material.id,
    setting: toSlotSetting(material, product, profile),
  });
}
