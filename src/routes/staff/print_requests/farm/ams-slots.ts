import type { PrinterSlotView } from '$lib/remotes/dtos/print-farm.dto';
import { materialLabel } from '$lib/utils/print-materials';

const EXTERNAL_AMS_ID = 255;
const FIRST_AMS_LETTER = 'A'.charCodeAt(0);

export function isExternal({ amsId }: PrinterSlotView) {
  return amsId === EXTERNAL_AMS_ID;
}

/** A1 to A4 for the first AMS, B1 to B4 for the second. */
export function slotLabel(slot: PrinterSlotView) {
  if (isExternal(slot)) return 'External spool';
  return `${String.fromCharCode(FIRST_AMS_LETTER + slot.amsId)}${slot.trayId + 1}`;
}

/** A slot whose filament does not agree with Orion needs a staff member. */
export function needsMaterial({ state }: PrinterSlotView) {
  return state === 'loaded_unknown' || state === 'mismatch';
}

export function slotText({ state, material, reported }: PrinterSlotView) {
  if (state === 'empty') return { name: 'Empty', type: undefined, colorHex: undefined };
  const type = material?.materialType ?? reported?.type;
  const colorHex = material?.colorHex ?? reported?.colorHex;
  return { name: material?.colorName ?? 'Unknown', type, colorHex };
}

export function slotName(slot: PrinterSlotView) {
  return slot.material ? materialLabel(slot.material) : slotText(slot).name;
}
