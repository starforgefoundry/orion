import { addPrinter, changePrinter } from '$lib/remotes/endpoints/farm-settings.remote';
import { describe, expect, it, vi } from 'vitest';
import { PrinterEditor } from './printer-editor.svelte';

vi.mock('$lib/remotes/endpoints/farm-settings.remote', () => ({
  addPrinter: vi.fn(),
  changePrinter: vi.fn(),
}));

const connection = { name: 'P1S G', host: '192.0.2.17', serial: '01P00A', model: 'P1S' as const };

describe(PrinterEditor.name, () => {
  it('adds a printer only with an access code', async () => {
    const editor = Object.assign(new PrinterEditor(), connection);
    expect(editor.canSave).toBe(false);

    editor.accessCode = '12345678';
    expect(editor.canSave).toBe(true);
    expect(await editor.save()).toBe(true);
    expect(addPrinter).toHaveBeenCalledWith({ ...connection, accessCode: '12345678' });
  });

  it('changes a printer with no new access code', async () => {
    const editor = new PrinterEditor({ id: 'p1s-g', connection });
    editor.host = '192.0.2.18';

    expect(editor.canSave).toBe(true);
    await editor.save();
    expect(changePrinter).toHaveBeenCalledWith({
      id: 'p1s-g',
      name: 'P1S G',
      host: '192.0.2.18',
      serial: '01P00A',
      accessCode: '',
    });
  });
});
