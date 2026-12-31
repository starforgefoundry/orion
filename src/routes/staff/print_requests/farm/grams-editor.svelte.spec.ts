import { factory } from '../../../../test/factory';
import { expect, it } from 'vitest';
import { GramsEditor } from './grams-editor.svelte';

it('sends only the weights that staff changed', () => {
  const filament = factory.farmFilament(factory.farmMaterial());
  const editor = new GramsEditor(
    [filament, { ...filament, filamentIndex: 2 }],
    [
      { filamentIndex: 1, milligrams: 10_000 },
      { filamentIndex: 2, milligrams: 5000 },
    ],
  );

  editor.lines[1].milligrams = 4000;

  expect(editor.changes).toEqual([{ filamentIndex: 2, milligrams: 4000 }]);
});
