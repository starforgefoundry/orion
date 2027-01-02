import { modalManager } from '$lib/frontend/modal-manager.svelte';
import type { FarmButton } from '$lib/remotes/dtos/print-farm.dto';
import { getFarmButtons, renewFarmButtonToken } from '$lib/remotes/endpoints/farm-settings.remote';
import { getFarm } from '$lib/remotes/endpoints/farm.remote';
import { factory } from '../../../test/factory';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FarmControls } from './farm-settings.svelte';

vi.mock('$lib/frontend/poll-query.svelte', () => ({ pollQuery: vi.fn() }));
vi.mock('$lib/frontend/modal-manager.svelte', () => ({
  modalManager: { confirm: vi.fn(), show: vi.fn() },
}));
vi.mock('$lib/remotes/endpoints/farm.remote', () => ({ getFarm: vi.fn() }));
vi.mock('$lib/remotes/endpoints/farm-settings.remote', () => ({
  addFarmButton: vi.fn(),
  getFarmButtons: vi.fn(),
  getPluginTokens: vi.fn(),
  renewFarmButtonToken: vi.fn(),
}));

const [ONE, TWO] = ['1', '2'].map((id) => ({ id: `p1s-${id}`, name: `P1S ${id}` }));
const button = (id: string, printer: FarmButton['printer']): FarmButton => ({
  id,
  printer,
  lastContactDate: null,
  live: true,
});
const BUTTONS = [button('a', ONE), button('b', null)];

describe(FarmControls.name, () => {
  beforeEach(() => {
    vi.mocked(getFarmButtons).mockReturnValue({ current: BUTTONS } as never);
    const printers = [ONE, TWO].map((printer) => factory.farmPrinter(printer));
    vi.mocked(getFarm).mockReturnValue({ current: { printers } } as never);
  });

  it('offers a button only the printers with no other button', () => {
    const controls = new FarmControls();
    const names = (item: FarmButton) => controls.freePrinters(item).map(({ label }) => label);

    expect(names(BUTTONS[0])).toEqual(['P1S 1', 'P1S 2']);
    expect(names(BUTTONS[1])).toEqual(['P1S 2']);
  });

  it('makes a new token only after staff confirm it', async () => {
    const created = { id: 'a', token: 'secret' };
    vi.mocked(renewFarmButtonToken).mockResolvedValue(created as never);
    const controls = new FarmControls();

    vi.mocked(modalManager.confirm).mockResolvedValueOnce(false);
    await controls.renew(BUTTONS[0]);
    expect(renewFarmButtonToken).not.toHaveBeenCalled();

    vi.mocked(modalManager.confirm).mockResolvedValueOnce(true);
    await controls.renew(BUTTONS[0]);
    expect(modalManager.show).toHaveBeenCalledWith(expect.anything(), created);
  });
});
