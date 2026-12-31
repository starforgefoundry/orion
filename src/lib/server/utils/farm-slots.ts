import type { PrintMaterial } from '$lib/server/db/schema';
import type { FarmPrinter } from '$lib/server/repositories/farm.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import { filamentProfiles, toSlotSetting } from '$lib/server/utils/print-profiles';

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
