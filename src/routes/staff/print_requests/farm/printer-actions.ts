import { modalManager } from '$lib/frontend/modal-manager.svelte';
import type { PrinterView } from '$lib/remotes/dtos/print-farm.dto';
import {
  cancelClearBed,
  clearBed,
  sendErrorAction,
  sendPrinterCommand,
  setMaintenance,
  stopPrint,
} from '$lib/remotes/endpoints/farm.remote';
import { getPlateQueue } from '$lib/remotes/endpoints/print-queue.remote';
import { farmCommands } from './farm-commands.svelte';

export async function togglePause({ id, print }: PrinterView, type: 'pause' | 'resume') {
  await farmCommands.run(id, () =>
    sendPrinterCommand({ printerId: id, type, printId: print?.id }).updates(getPlateQueue()),
  );
}

export async function readPrinter({ id }: PrinterView) {
  await farmCommands.run(id, () => sendPrinterCommand({ printerId: id, type: 'refresh' }));
}

export async function answerError({ id, print }: PrinterView, errorId: string, action: string) {
  await farmCommands.run(id, () =>
    sendErrorAction({ printerId: id, errorId, action, printId: print?.id }).updates(
      getPlateQueue(),
    ),
  );
}

/** Stops a print that has no open plate. An open plate has its own stop, with a choice. */
export async function stopScreenPrint({ id, name, print }: PrinterView) {
  if (!print) return;
  const confirmed = await modalManager.confirm({
    title: 'Stop print?',
    prompt: `${name} · ${print.name}`,
    confirmText: 'Stop print',
    cancelText: 'Back',
    variant: 'destructive',
  });
  if (confirmed) {
    await farmCommands.run(id, () => stopPrint({ printerId: id, printId: print.id }));
  }
}

export async function clearPrinterBed({ id, name, bed }: PrinterView) {
  const confirmed = await modalManager.confirm({
    title: 'Clear bed?',
    prompt: [name, bed.lastPrint?.name].filter(Boolean).join(' · '),
    confirmText: 'Clear bed',
  });
  if (!confirmed) return;
  await farmCommands.run(id, () =>
    clearBed({ printerId: id, rev: bed.rev }).updates(getPlateQueue()),
  );
}

export async function cancelClear({ id, bed }: PrinterView) {
  await farmCommands.run(id, () =>
    cancelClearBed({ printerId: id, rev: bed.rev }).updates(getPlateQueue()),
  );
}

export async function maintain({ id }: PrinterView, on: boolean) {
  await farmCommands.run(id, () => setMaintenance({ printerId: id, on }).updates(getPlateQueue()));
}
