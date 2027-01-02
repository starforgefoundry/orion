import { errorDescription, submitWithToast } from '$lib/frontend/form-submit';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import { pollQuery } from '$lib/frontend/poll-query.svelte';
import type { PrinterView } from '$lib/remotes/dtos/print-farm.dto';
import {
  getFarmButtons,
  readPrinterConnection,
  removePrinter,
} from '$lib/remotes/endpoints/farm-settings.remote';
import { getFarm, setAutomaticStarts } from '$lib/remotes/endpoints/farm.remote';
import { toast } from 'svelte-sonner';
import PrinterModal from './PrinterModal.svelte';

const POLL_MS = 5000;

/** Call during component init. */
export class PrinterList {
  readonly farm = getFarm();
  private readonly buttons = getFarmButtons();

  constructor() {
    pollQuery(() => this.farm, { intervalMs: POLL_MS });
  }

  buttonOf({ id }: PrinterView) {
    return this.buttons.current?.find(({ printer }) => printer?.id === id)?.id;
  }

  async setStarts(on: boolean) {
    await submitWithToast(() => setAutomaticStarts(on), {
      success: on ? 'Automatic starts are on' : 'Automatic starts are off',
      error: 'Failed to change the automatic starts',
    });
  }

  add() {
    modalManager.show(PrinterModal);
  }

  async edit({ id }: PrinterView) {
    try {
      modalManager.show(PrinterModal, {
        subject: { id, connection: await readPrinterConnection(id) },
      });
    } catch (error) {
      toast.error('Failed to read the printer', { description: errorDescription(error) });
    }
  }

  async remove({ id, name }: PrinterView) {
    const confirmed = await modalManager.confirm({
      title: `Remove ${name}?`,
      prompt: 'Its print history stays.',
      confirmText: 'Remove',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await submitWithToast(() => removePrinter(id), {
      success: `${name} removed`,
      error: 'Failed to remove the printer',
    });
  }
}
