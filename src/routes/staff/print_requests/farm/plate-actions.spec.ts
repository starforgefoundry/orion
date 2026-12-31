import { modalManager } from '$lib/frontend/modal-manager.svelte';
import { holdJob, stopJob } from '$lib/remotes/endpoints/print-queue.remote';
import { factory } from '../../../../test/factory';
import { describe, expect, it, vi } from 'vitest';
import { mainAction, runPlateAction } from './plate-actions';

vi.mock('$lib/frontend/modal-manager.svelte', () => ({ modalManager: { show: vi.fn() } }));
vi.mock('$lib/remotes/endpoints/farm.remote', () => ({ getFarm: vi.fn() }));
vi.mock('$lib/remotes/endpoints/print-request.remote', () => ({ getPrintRequestById: vi.fn() }));
vi.mock('$lib/remotes/endpoints/print-queue.remote', () => ({
  getRequestPlates: vi.fn(),
  holdJob: vi.fn(),
  stopJob: vi.fn(),
}));
vi.mock('./GramsDialog.svelte', () => ({ default: {} }));
vi.mock('./PlateDialog.svelte', () => ({ default: {} }));

const sent = () => ({ updates: vi.fn().mockResolvedValue(undefined) }) as never;

describe(mainAction.name, () => {
  it('gives the row the most important action', () => {
    expect(mainAction(factory.farmJob({ actions: ['cancel', 'hold', 'retry'] }))).toBe('retry');
    expect(mainAction(factory.farmJob({ actions: ['cancel', 'hold'] }))).toBeUndefined();
  });

  it('offers a reprint in the history', () => {
    const job = factory.farmJob({ actions: ['mark_failed', 'reprint'] });

    expect(mainAction(job, true)).toBe('reprint');
    expect(mainAction(job)).toBe('mark_failed');
  });
});

describe(runPlateAction.name, () => {
  it('holds a plate with no question', async () => {
    vi.mocked(holdJob).mockReturnValue(sent());

    await runPlateAction(factory.farmJob({ id: 'job-1' }), 'hold');

    expect(holdJob).toHaveBeenCalledWith('job-1');
  });

  it('stops a print only after staff choose what happens to the plate', async () => {
    const job = factory.farmJob({ id: 'job-1' });
    vi.mocked(modalManager.show).mockResolvedValueOnce(undefined);
    await runPlateAction(job, 'stop');
    expect(stopJob).not.toHaveBeenCalled();

    vi.mocked(stopJob).mockReturnValue(sent());
    vi.mocked(modalManager.show).mockResolvedValueOnce('hold' as never);
    await runPlateAction(job, 'stop');
    expect(stopJob).toHaveBeenCalledWith({ jobId: 'job-1', choice: 'hold' });
  });
});
