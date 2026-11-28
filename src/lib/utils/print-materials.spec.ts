import { describe, expect, it } from 'vitest';
import { EMPTY_SLOT_TAG_ID, TAG_ID_ALPHABET, TAG_ID_LENGTH, randomTagId } from './print-materials';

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
