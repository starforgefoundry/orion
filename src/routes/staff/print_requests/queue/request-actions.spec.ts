import { modalManager } from '$lib/frontend/modal-manager.svelte';
import { updatePrintRequestStatus } from '$lib/remotes/endpoints/print-request.remote';
import { error } from '@sveltejs/kit';
import { toast } from 'svelte-sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changeStatus, STATUS } from './request-actions';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('$lib/frontend/modal-manager.svelte', () => ({ modalManager: { confirm: vi.fn() } }));
vi.mock('$lib/remotes/endpoints/print-request.remote', () => ({
  getPrintRequestById: vi.fn(),
  getPrintRequests: vi.fn(),
  sendPickupNotification: vi.fn(),
  updatePrintRequestStatus: vi.fn(),
}));

const REQUEST = { id: 'request-1', status: STATUS.PRINTING, payment: null };

describe(changeStatus.name, () => {
  const updates = vi.fn();

  beforeEach(async () => {
    const { getPrintRequests } = await import('$lib/remotes/endpoints/print-request.remote');
    vi.mocked(getPrintRequests).mockReturnValue({ withOverride: vi.fn() } as never);
    vi.mocked(updatePrintRequestStatus).mockReturnValue({ updates } as never);
  });

  function refuse(message: string) {
    updates.mockImplementationOnce(async () => error(409, message));
  }

  it('asks again before a request with open plates becomes ready', async () => {
    refuse('Plates that are not done: 1 of 2');
    vi.mocked(modalManager.confirm).mockResolvedValue(true);

    expect(await changeStatus(REQUEST, STATUS.DONE)).toBe(true);

    expect(modalManager.confirm).toHaveBeenLastCalledWith(
      expect.objectContaining({ prompt: 'Plates that are not done: 1 of 2.' }),
    );
    expect(updatePrintRequestStatus).toHaveBeenLastCalledWith({
      id: 'request-1',
      status: STATUS.DONE,
      confirmUnfinished: true,
    });
  });

  it('keeps the status when staff do not confirm the open plates', async () => {
    refuse('Plates that are not done: 1 of 2');
    vi.mocked(modalManager.confirm).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    expect(await changeStatus(REQUEST, STATUS.DONE)).toBe(false);
    expect(updatePrintRequestStatus).toHaveBeenCalledTimes(1);
  });

  it('gives the reason when the server refuses the pickup', async () => {
    refuse('Send the bill before the pickup');

    expect(await changeStatus(REQUEST, STATUS.PICKED_UP)).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(expect.any(String), {
      description: 'Send the bill before the pickup',
    });
  });
});
