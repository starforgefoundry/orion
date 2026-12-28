import { toast } from 'svelte-sonner';
import { describe, expect, it, vi } from 'vitest';
import { FarmCommands } from './farm-commands.svelte';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

describe(FarmCommands.name, () => {
  it('sends one command at a time for each printer', async () => {
    const commands = new FarmCommands();
    let reply = () => {};
    const first = commands.run('p1s-1', () => new Promise<void>((resolve) => (reply = resolve)));
    const second = vi.fn(async () => {});

    expect(commands.isBusy('p1s-1')).toBe(true);
    expect(await commands.run('p1s-1', second)).toBe(false);
    expect(await commands.run('p1s-2', async () => {})).toBe(true);
    reply();

    expect(await first).toBe(true);
    expect(second).not.toHaveBeenCalled();
    expect(commands.isBusy('p1s-1')).toBe(false);
  });

  it.each([
    [{ result: 'failed' as const, detail: 'Door open' }, 'The printer refused the command'],
    [{ result: 'expired' as const, detail: '' }, 'The printer did not reply'],
  ])('reports the reply $result', async (reply, message) => {
    expect(await new FarmCommands().run('p1s-1', async () => reply)).toBe(false);
    expect(vi.mocked(toast.error).mock.calls[0][0]).toBe(message);
  });

  it('reports the text of the server when the command fails', async () => {
    const commands = new FarmCommands();

    await commands.run('p1s-1', () => Promise.reject({ body: { message: 'Farm offline' } }));

    expect(toast.error).toHaveBeenCalledWith('Farm offline');
    expect(commands.isBusy('p1s-1')).toBe(false);
  });
});
