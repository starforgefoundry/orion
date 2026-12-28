import { modalManager } from '$lib/frontend/modal-manager.svelte';
import type { FarmJobView, JobAction } from '$lib/remotes/dtos/print-farm.dto';
import { getFarm } from '$lib/remotes/endpoints/farm.remote';
import {
  cancelJob,
  chooseAfterStop,
  correctJobGrams,
  getRequestPlates,
  holdJob,
  markJobFailed,
  releaseJob,
  reprintJob,
  retryJob,
  setJobTarget,
  stopJob,
} from '$lib/remotes/endpoints/print-queue.remote';
import { getPrintRequestById } from '$lib/remotes/endpoints/print-request.remote';
import type { AfterStop } from '$lib/utils/print-farm';
import { farmCommands } from './farm-commands.svelte';
import GramsDialog from './GramsDialog.svelte';
import PlateDialog, { type PlateDialogKind } from './PlateDialog.svelte';

/** The lists that can show a plate, apart from the queue, which each command refreshes itself. */
function shownIn({ owner }: FarmJobView) {
  if (owner.kind !== 'request') return [getFarm()];
  return [getFarm(), getRequestPlates(owner.requestId), getPrintRequestById(owner.requestId)];
}

export function isPlateBusy(job: FarmJobView) {
  return farmCommands.isBusy(job.id) || farmCommands.isBusy(job.printer?.id);
}

async function askChoice(job: FarmJobView, kind: PlateDialogKind) {
  return (await modalManager.show(PlateDialog, { job, kind })) as AfterStop | true | undefined;
}

const PLATE_ACTIONS: Partial<Record<JobAction, (job: FarmJobView) => Promise<unknown>>> = {
  hold: (job) => farmCommands.run(job.id, () => holdJob(job.id).updates(...shownIn(job))),
  release: (job) => farmCommands.run(job.id, () => releaseJob(job.id).updates(...shownIn(job))),
  retry: (job) => farmCommands.run(job.id, () => retryJob(job.id).updates(...shownIn(job))),
  async cancel(job) {
    const confirmed = await modalManager.confirm({
      title: 'Cancel plate?',
      prompt: job.plateName,
      confirmText: 'Cancel plate',
      cancelText: 'Back',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await farmCommands.run(job.id, () => cancelJob(job.id).updates(...shownIn(job)));
  },
  async stop(job) {
    const choice = await askChoice(job, 'stop');
    if (!choice || choice === true) return;
    await farmCommands.run(job.printer?.id ?? job.id, () =>
      stopJob({ jobId: job.id, choice }).updates(...shownIn(job)),
    );
  },
  async choose(job) {
    const choice = await askChoice(job, 'choose');
    if (!choice || choice === true) return;
    await farmCommands.run(job.id, () =>
      chooseAfterStop({ jobId: job.id, choice }).updates(...shownIn(job)),
    );
  },
  async mark_failed(job) {
    if (!(await askChoice(job, 'fail'))) return;
    const isRunning = job.outcome === null && job.printer;
    await farmCommands.run(isRunning ? job.printer!.id : job.id, () =>
      markJobFailed(job.id).updates(...shownIn(job)),
    );
  },
  async reprint(job) {
    if (!(await askChoice(job, 'reprint'))) return;
    await farmCommands.run(job.id, () => reprintJob(job.id).updates(...shownIn(job)));
  },
  async correct_grams(job) {
    await modalManager.show(GramsDialog, {
      job,
      save: (change) =>
        farmCommands.run(job.id, () =>
          correctJobGrams({ jobId: job.id, ...change }).updates(...shownIn(job)),
        ),
    });
  },
};

export async function runPlateAction(job: FarmJobView, action: JobAction) {
  await PLATE_ACTIONS[action]?.(job);
}

export async function setTarget(job: FarmJobView, printerId: string | null) {
  await farmCommands.run(job.id, () =>
    setJobTarget({ jobId: job.id, printerId }).updates(...shownIn(job)),
  );
}

const MAIN_ACTIONS: JobAction[] = ['release', 'retry', 'choose', 'mark_failed'];

/** The action that gets a button in the row. The menu has the others. */
export function mainAction({ actions }: FarmJobView, inHistory = false) {
  if (inHistory && actions.includes('reprint')) return 'reprint';
  return MAIN_ACTIONS.find((action) => actions.includes(action));
}

export const ACTION_LABEL: Record<JobAction, string> = {
  move: 'Move',
  target: 'Printer',
  hold: 'Hold',
  release: 'Release',
  cancel: 'Cancel plate',
  retry: 'Retry',
  stop: 'Stop',
  mark_failed: 'Mark failed',
  choose: 'Choose',
  reprint: 'Reprint',
  correct_grams: 'Correct grams',
};
