import { exact, plate, unmatched } from '$test/orca';
import { expect, it } from 'vitest';
import { formatGrams, slicedName } from './format';

it('shows a decimal only for a small weight', () => {
  expect([400, 9_440, 30_100].map(formatGrams)).toEqual(['0.4 g', '9.4 g', '30 g']);
});

it('shows the color of a hosted preset and the name of a different one', () => {
  const { filaments } = plate(1, 'Base', 1, [
    exact('blue', 1),
    unmatched('Generic PLA', '#FFFFFF', 1),
  ]);
  expect(filaments.map(slicedName)).toEqual(['PLA · #255AAC', 'Generic PLA']);
});
