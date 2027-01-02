import { errorDescription, submitWithToast } from '$lib/frontend/form-submit';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import { pollQuery } from '$lib/frontend/poll-query.svelte';
import type { FarmButton, FarmButtonToken, PluginToken } from '$lib/remotes/dtos/print-farm.dto';
import {
  addFarmButton,
  bindFarmButton,
  getFarmButtons,
  getPluginTokens,
  identifyFarmButton,
  removeFarmButton,
  renewFarmButtonToken,
  revokePluginToken,
} from '$lib/remotes/endpoints/farm-settings.remote';
import { getFarm, setAutomaticStarts } from '$lib/remotes/endpoints/farm.remote';
import { toast } from 'svelte-sonner';
import TokenDialog from './TokenDialog.svelte';

const POLL_MS = 5000;
/** How long the light of a button flashes. */
const IDENTIFY_MS = 10_000;

/** The automatic starts, the print buttons and the sign-ins of the slicer. Call during component init. */
export class FarmControls {
  readonly farm = getFarm();
  readonly buttons = getFarmButtons();
  readonly tokens = getPluginTokens();
  identifying = $state<string>();

  constructor() {
    pollQuery(() => this.farm, { intervalMs: POLL_MS });
    pollQuery(() => this.buttons, { intervalMs: POLL_MS });
  }

  /** The printers with no other button. */
  freePrinters(button: FarmButton) {
    const taken = new Set(
      (this.buttons.current ?? [])
        .filter(({ id }) => id !== button.id)
        .map(({ printer }) => printer?.id),
    );
    return (this.farm.current?.printers ?? [])
      .filter(({ id }) => !taken.has(id))
      .map(({ id, name }) => ({ value: id, label: name }));
  }

  async setStarts(on: boolean) {
    await submitWithToast(() => setAutomaticStarts(on), {
      success: on ? 'Automatic starts are on' : 'Automatic starts are off',
      error: 'Failed to change the automatic starts',
    });
  }

  async add() {
    await this.showToken(addFarmButton, 'Failed to add the button');
  }

  async bind({ id }: FarmButton, printerId: string) {
    await submitWithToast(() => bindFarmButton({ buttonId: id, printerId: printerId || null }), {
      success: 'Button saved',
      error: 'Failed to save the button',
    });
  }

  async identify({ id }: FarmButton) {
    this.identifying = id;
    const accepted = await submitWithToast(() => identifyFarmButton(id), {
      success: `Button ${id} flashes`,
      error: 'The button did not reply',
    });
    if (!accepted) this.stopIdentify(id);
    else setTimeout(() => this.stopIdentify(id), IDENTIFY_MS);
  }

  private stopIdentify(id: string) {
    if (this.identifying === id) this.identifying = undefined;
  }

  async renew({ id }: FarmButton) {
    const confirmed = await modalManager.confirm({
      title: `New token for button ${id}?`,
      prompt: 'The old token stops.',
      confirmText: 'New token',
      variant: 'destructive',
    });
    if (confirmed) {
      await this.showToken(() => renewFarmButtonToken(id), 'Failed to make the token');
    }
  }

  private async showToken(create: () => Promise<FarmButtonToken>, failure: string) {
    try {
      await modalManager.show(TokenDialog, await create());
    } catch (error) {
      toast.error(failure, { description: errorDescription(error) });
    }
  }

  async remove({ id, printer }: FarmButton) {
    const confirmed = await modalManager.confirm({
      title: `Remove button ${id}?`,
      prompt: printer?.name ?? 'No printer',
      confirmText: 'Remove',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await submitWithToast(() => removeFarmButton(id), {
      success: `Button ${id} removed`,
      error: 'Failed to remove the button',
    });
  }

  async revoke({ id, deviceName, staff }: PluginToken) {
    const confirmed = await modalManager.confirm({
      title: `Revoke ${deviceName}?`,
      prompt: staff.name,
      confirmText: 'Revoke',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await submitWithToast(() => revokePluginToken(id), {
      success: `${deviceName} revoked`,
      error: 'Failed to revoke the sign-in',
    });
  }
}
