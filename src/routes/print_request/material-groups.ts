import type { PublicPrintMaterialDto } from '$lib/remotes/dtos/settings.dto';
import { byChromaticOrder } from '$lib/utils/color-order';

/** Heading for materials staff haven't linked to a filament yet. */
export const UNLINKED_GROUP_LABEL = 'Other';

export type MaterialGroup = { label: string; materials: PublicPrintMaterialDto[] };

function byColor(a: PublicPrintMaterialDto, b: PublicPrintMaterialDto) {
  if (a.colorHex && b.colorHex) return byChromaticOrder({ hex: a.colorHex }, { hex: b.colorHex });
  if (a.colorHex) return -1;
  if (b.colorHex) return 1;
  return a.name.localeCompare(b.name);
}

function byLabel(a: MaterialGroup, b: MaterialGroup) {
  if (a.label === UNLINKED_GROUP_LABEL) return 1;
  if (b.label === UNLINKED_GROUP_LABEL) return -1;
  return a.label.localeCompare(b.label);
}

export function groupLabel(material: PublicPrintMaterialDto) {
  return material.materialType ?? UNLINKED_GROUP_LABEL;
}

export function groupMaterials(materials: PublicPrintMaterialDto[]): MaterialGroup[] {
  const groups = Map.groupBy(materials, groupLabel);

  return [...groups]
    .map(([label, members]) => ({ label, materials: members.toSorted(byColor) }))
    .toSorted(byLabel);
}
