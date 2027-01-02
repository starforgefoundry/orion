import { genericFilamentId, nozzleTemps, toTrayColor } from '$lib/server/utils/bambu-filament';
import { describe, expect, it } from 'vitest';

describe('genericFilamentId', () => {
  it('matches a plain material', () => {
    expect(genericFilamentId('PLA')).toBe('GFL99');
  });

  it('falls back to the base material when the exact blend is unknown', () => {
    expect(genericFilamentId('PLA-GF')).toBe('GFL99');
  });

  it('returns empty for a material Bambu has no generic for', () => {
    expect(genericFilamentId('PEEK')).toBe('');
  });
});

describe('nozzleTemps', () => {
  it('reads PCTG as its own material, not as PC', () => {
    expect(nozzleTemps('PCTG')).toEqual({ min: 220, max: 260 });
  });

  it('handles blends by their base material', () => {
    expect(nozzleTemps('PLA-CF')).toEqual({ min: 190, max: 230 });
  });

  it('defaults to the PLA range for an unknown material', () => {
    expect(nozzleTemps('PEEK')).toEqual({ min: 190, max: 230 });
  });
});

describe('toTrayColor', () => {
  it('drops the hash and appends full opacity', () => {
    expect(toTrayColor('#C12E1F')).toBe('C12E1FFF');
  });

  it('falls back to white when no color is set', () => {
    expect(toTrayColor(null)).toBe('FFFFFFFF');
  });

  it('falls back to white for a malformed color', () => {
    expect(toTrayColor('#nope')).toBe('FFFFFFFF');
  });
});
