import type { PublicPrintMaterialDto } from '$lib/remotes/dtos/settings.dto';
import { describe, expect, it } from 'vitest';
import { groupMaterials, UNLINKED_GROUP_LABEL } from './material-groups';

function material(overrides: Partial<PublicPrintMaterialDto>): PublicPrintMaterialDto {
  return {
    id: overrides.name ?? 'material',
    name: 'Material',
    materialType: null,
    colorName: null,
    colorHex: null,
    ...overrides,
  };
}

const labels = (materials: PublicPrintMaterialDto[]) =>
  groupMaterials(materials).map((group) => group.label);

const names = (materials: PublicPrintMaterialDto[]) =>
  groupMaterials(materials).map((group) => group.materials.map((entry) => entry.name));

describe(groupMaterials.name, () => {
  it('groups by material type in alphabetical order', () => {
    const result = labels([
      material({ name: 'Matte Blue', materialType: 'PLA Matte' }),
      material({ name: 'PETG Orange', materialType: 'PETG HF' }),
      material({ name: 'Basic Red', materialType: 'PLA Basic' }),
      material({ name: 'Basic Black', materialType: 'PLA Basic' }),
    ]);

    expect(result).toEqual(['PETG HF', 'PLA Basic', 'PLA Matte']);
  });

  it('puts materials without a linked filament last', () => {
    const result = labels([
      material({ name: 'Mystery Spool' }),
      material({ name: 'ASA Green', materialType: 'ASA' }),
    ]);

    expect(result).toEqual(['ASA', UNLINKED_GROUP_LABEL]);
  });

  it('orders colors around the wheel with neutrals last', () => {
    const result = names([
      material({ name: 'White', materialType: 'PLA', colorHex: '#FFFFFF' }),
      material({ name: 'Blue', materialType: 'PLA', colorHex: '#0000FF' }),
      material({ name: 'Black', materialType: 'PLA', colorHex: '#000000' }),
      material({ name: 'Red', materialType: 'PLA', colorHex: '#FF0000' }),
    ]);

    expect(result).toEqual([['Red', 'Blue', 'Black', 'White']]);
  });

  it('puts materials without a color after colored ones', () => {
    const result = names([
      material({ name: 'Natural', materialType: 'PLA' }),
      material({ name: 'Red', materialType: 'PLA', colorHex: '#FF0000' }),
    ]);

    expect(result).toEqual([['Red', 'Natural']]);
  });
});
