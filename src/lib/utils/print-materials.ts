export const TAG_ID_LENGTH = 8;

/** 32 characters, so each random byte maps to one evenly. No 0/O or 1/I to misread on a label. */
export const TAG_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomTagId() {
  const bytes = crypto.getRandomValues(new Uint8Array(TAG_ID_LENGTH));

  return Array.from(bytes, (byte) => TAG_ID_ALPHABET[byte % TAG_ID_ALPHABET.length]).join('');
}

/** Printer labels read "SF-" and then the printer's Bambuddy name without spaces. */
export const PRINTER_LABEL_PREFIX = 'SF-';

/** Printed on the empty slot card. Scanning it in a slot's position clears that AMS slot. */
export const EMPTY_SLOT_TAG_ID = 'EMPTY---';

type FilamentFields = { vendor: string; materialType: string; colorName: string };

/** What customers see, e.g. "PLA Basic · Jade White". */
export function materialLabel({ materialType, colorName }: Omit<FilamentFields, 'vendor'>) {
  return `${materialType} · ${colorName}`;
}

/** What staff see, with the vendor, e.g. "Bambu Lab PLA Basic · Jade White". */
export function filamentLabel(filament: FilamentFields) {
  return `${filament.vendor} ${materialLabel(filament)}`;
}

/** Puts types in the order staff chose, with any they haven't placed after them alphabetically. */
export function byTypeOrder(order: string[]) {
  const rank = (type: string) => {
    const index = order.indexOf(type);
    return index === -1 ? order.length : index;
  };

  return (a: string, b: string) => rank(a) - rank(b) || a.localeCompare(b);
}

/**
 * Applies a reorder of the types in use to the saved order. Types with no material right now keep
 * their slot, so saving without moving anything changes nothing.
 */
export function mergeTypeOrder(saved: string[], reordered: string[]) {
  const inUse = new Set(reordered);
  const next = reordered.values();
  const merged = saved.map((type) => (inUse.has(type) ? next.next().value! : type));

  return [...merged, ...next];
}

/** A part's own material, or the project's when the customer kept the default. */
export function partMaterial<Material>(part: { material: Material | null }, project: Material) {
  return part.material ?? project;
}

/** Every material type a request prints in, e.g. "PLA Basic, PETG HF". */
export function materialTypesUsed<Material extends { materialType: string }>(
  project: Material,
  parts: { material: Material | null }[],
) {
  const materials = parts.length > 0 ? parts.map((part) => partMaterial(part, project)) : [project];
  return [...new Set(materials.map((material) => material.materialType))].join(', ');
}
