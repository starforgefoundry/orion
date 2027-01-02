import { factory } from '../../../../test/factory';
import { expect, it } from 'vitest';
import { needsMaterial, slotLabel, slotText } from './ams-slots';

it('names a slot by its AMS and its place', () => {
  expect(slotLabel(factory.farmSlot({ amsId: 1, trayId: 2 }))).toBe('B3');
  expect(slotLabel(factory.farmSlot({ amsId: 255 }))).toBe('External spool');
});

it('shows the short filament type', () => {
  const slot = factory.farmSlot({
    state: 'assigned',
    material: factory.farmMaterial({ materialType: 'PLA Basic' }),
    reported: { type: 'PLA', colorHex: '#FFFFFF' },
  });

  expect(slotText(slot).type).toBe('PLA');
});

it('shows the report of the printer for a filament that Orion does not know', () => {
  const slot = factory.farmSlot({
    state: 'loaded_unknown',
    reported: { type: 'PETG', colorHex: '#FFFFFF' },
  });

  expect(slotText(slot)).toEqual({ name: 'Unknown', type: 'PETG', colorHex: '#FFFFFF' });
  expect(needsMaterial(slot)).toBe(true);
});
