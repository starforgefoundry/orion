import type { PublicPrintMaterialDto } from '$lib/remotes/dtos/settings.dto';
import { describe, expect, it } from 'vitest';
import { groupMaterials } from './material-groups';

function material(materialType: string, colorName: string, colorHex = '#000000') {
  return { id: `${materialType} ${colorName}`, materialType, colorName, colorHex };
}

const labels = (materials: PublicPrintMaterialDto[], order: string[] = []) =>
  groupMaterials(materials, order).map((group) => group.label);

const colors = (materials: PublicPrintMaterialDto[]) =>
  groupMaterials(materials, []).map((group) => group.materials.map((entry) => entry.colorName));

describe(groupMaterials.name, () => {
  it('groups by material type in alphabetical order', () => {
    const result = labels([
      material('PLA Matte', 'Blue'),
      material('PETG HF', 'Orange'),
      material('PLA Basic', 'Red'),
      material('PLA Basic', 'Black'),
    ]);

    expect(result).toEqual(['PETG HF', 'PLA Basic', 'PLA Matte']);
  });

  it('puts types in the order staff chose', () => {
    const result = labels(
      [material('PETG HF', 'Orange'), material('ASA', 'Green'), material('PLA Basic', 'Red')],
      ['PLA Basic', 'PETG HF'],
    );

    expect(result).toEqual(['PLA Basic', 'PETG HF', 'ASA']);
  });

  it('orders colors around the wheel with neutrals last', () => {
    const result = colors([
      material('PLA', 'White', '#FFFFFF'),
      material('PLA', 'Blue', '#0000FF'),
      material('PLA', 'Black', '#000000'),
      material('PLA', 'Red', '#FF0000'),
    ]);

    expect(result).toEqual([['Red', 'Blue', 'Black', 'White']]);
  });
});
