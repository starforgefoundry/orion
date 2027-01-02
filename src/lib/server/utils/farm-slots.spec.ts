import { describe, expect, it } from 'vitest';
import { printerForLabel } from './farm-slots';

describe(printerForLabel.name, () => {
  it.each([
    { label: 'SF-P1SD', names: ['P1S C', 'P1S D'], found: 'P1S D' },
    { label: 'SF-StarforgeP1SD', names: ['P1S C', 'P1S D'], found: 'P1S D' },
    { label: 'SF-02', names: ['SF 01', 'SF 02'], found: 'SF 02' },
    { label: 'SF-p1sd', names: ['Starforge P1S D', 'P1S D'], found: 'P1S D' },
    { label: 'SF-P1SD', names: ['Starforge P1S D', 'SF P1S D'], found: undefined },
    { label: 'SF-P1S', names: ['P1S D'], found: undefined },
    { label: 'SF-2', names: ['SF 12'], found: undefined },
    { label: 'SF-', names: ['SF'], found: undefined },
    { label: 'P1SD', names: ['P1S D'], found: undefined },
  ])('finds $found for $label in $names', ({ label, names, found }) => {
    expect(
      printerForLabel(
        names.map((name) => ({ name })),
        label,
      )?.name,
    ).toBe(found);
  });
});
