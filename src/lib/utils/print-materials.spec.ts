import { describe, expect, it } from 'vitest';
import {
  EMPTY_SLOT_TAG_ID,
  TAG_ID_ALPHABET,
  TAG_ID_LENGTH,
  byTypeOrder,
  filamentLabel,
  materialLabel,
  mergeTypeOrder,
  materialTypesUsed,
  randomTagId,
} from './print-materials';

describe('randomTagId', () => {
  it('is TAG_ID_LENGTH characters from the tag alphabet', () => {
    const tagId = randomTagId();

    expect(tagId).toHaveLength(TAG_ID_LENGTH);
    expect([...tagId].every((char) => TAG_ID_ALPHABET.includes(char))).toBe(true);
  });

  it('leaves out characters that are easy to misread on a label', () => {
    expect(TAG_ID_ALPHABET).not.toMatch(/[01IO]/);
  });

  it('never produces the empty slot tag', () => {
    expect([...EMPTY_SLOT_TAG_ID].some((char) => !TAG_ID_ALPHABET.includes(char))).toBe(true);
  });

  it('differs between calls', () => {
    const tagIds = new Set(Array.from({ length: 100 }, randomTagId));

    expect(tagIds.size).toBe(100);
  });
});

const BLACK_PLA = { vendor: 'Bambu Lab', materialType: 'PLA Basic', colorName: 'Black' };

describe(materialLabel.name, () => {
  it('names the type and color', () => {
    expect(materialLabel(BLACK_PLA)).toBe('PLA Basic · Black');
  });
});

describe(filamentLabel.name, () => {
  it('leads with the vendor', () => {
    expect(filamentLabel(BLACK_PLA)).toBe('Bambu Lab PLA Basic · Black');
  });
});

describe(byTypeOrder.name, () => {
  it('follows the chosen order', () => {
    const types = ['PETG HF', 'PLA Matte', 'PLA Basic'];

    expect(types.toSorted(byTypeOrder(['PLA Basic', 'PLA Matte', 'PETG HF']))).toEqual([
      'PLA Basic',
      'PLA Matte',
      'PETG HF',
    ]);
  });

  it('puts types missing from the order last, alphabetically', () => {
    const types = ['TPU 95A', 'ASA', 'PLA Basic'];

    expect(types.toSorted(byTypeOrder(['PLA Basic']))).toEqual(['PLA Basic', 'ASA', 'TPU 95A']);
  });
});

describe(mergeTypeOrder.name, () => {
  it('leaves the order alone when nothing moved', () => {
    expect(mergeTypeOrder(['PLA Basic', 'PETG HF'], ['PETG HF'])).toEqual(['PLA Basic', 'PETG HF']);
  });

  it('keeps unused types in their slot while reordering the rest', () => {
    const saved = ['PLA Basic', 'ASA', 'PETG HF', 'TPU'];

    expect(mergeTypeOrder(saved, ['TPU', 'PLA Basic', 'PETG HF'])).toEqual([
      'TPU',
      'ASA',
      'PLA Basic',
      'PETG HF',
    ]);
  });

  it('adds types that were never ordered at the end', () => {
    expect(mergeTypeOrder(['PLA Basic'], ['PLA Basic', 'ASA'])).toEqual(['PLA Basic', 'ASA']);
  });

  it('keeps a new type where it was moved', () => {
    expect(mergeTypeOrder(['PLA Basic'], ['ASA', 'PLA Basic'])).toEqual(['ASA', 'PLA Basic']);
  });

  it('keeps a new type moved between others, with unused types still in their slot', () => {
    const saved = ['PLA Basic', 'TPU', 'PETG HF'];

    expect(mergeTypeOrder(saved, ['PLA Basic', 'ASA', 'PETG HF'])).toEqual([
      'PLA Basic',
      'TPU',
      'ASA',
      'PETG HF',
    ]);
  });
});

describe(materialTypesUsed.name, () => {
  const PLA = { materialType: 'PLA Basic' };
  const PETG = { materialType: 'PETG HF' };

  it('names the project material when no part overrides it', () => {
    expect(materialTypesUsed(PLA, [{ material: null }, { material: null }])).toBe('PLA Basic');
  });

  it('lists each type once across parts', () => {
    const parts = [{ material: null }, { material: PETG }, { material: PETG }];

    expect(materialTypesUsed(PLA, parts)).toBe('PLA Basic, PETG HF');
  });

  it('leaves out the project material when every part overrides it', () => {
    expect(materialTypesUsed(PLA, [{ material: PETG }])).toBe('PETG HF');
  });

  it('names the project material when there are no parts', () => {
    expect(materialTypesUsed(PLA, [])).toBe('PLA Basic');
  });
});
