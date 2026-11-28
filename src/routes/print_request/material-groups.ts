import type { PublicPrintMaterialDto } from '$lib/remotes/dtos/settings.dto';
import { byChromaticOrder } from '$lib/utils/color-order';
import { byTypeOrder } from '$lib/utils/print-materials';

export type MaterialGroup = { label: string; materials: PublicPrintMaterialDto[] };

function byColor(a: PublicPrintMaterialDto, b: PublicPrintMaterialDto) {
  return byChromaticOrder({ hex: a.colorHex }, { hex: b.colorHex });
}

export function groupMaterials(
  materials: PublicPrintMaterialDto[],
  typeOrder: string[],
): MaterialGroup[] {
  const groups = Map.groupBy(materials, (material) => material.materialType);
  const byLabel = byTypeOrder(typeOrder);

  return [...groups]
    .map(([label, members]) => ({ label, materials: members.toSorted(byColor) }))
    .toSorted((a, b) => byLabel(a.label, b.label));
}
