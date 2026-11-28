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
