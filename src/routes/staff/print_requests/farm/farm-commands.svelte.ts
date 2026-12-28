import { errorDescription } from '$lib/frontend/form-submit';
import type { CommandResult } from '$lib/remotes/dtos/print-farm.dto';
import { SvelteSet } from 'svelte/reactivity';
import { toast } from 'svelte-sonner';

type Reply = CommandResult | null | void;

/** Runs farm commands. A printer or a plate stays busy until the reply of its command arrives. */
export class FarmCommands {
  private readonly busy = new SvelteSet<string>();

  isBusy(id: string | null | undefined) {
    return !!id && this.busy.has(id);
  }

  /** Reports each problem as a toast. Resolves to whether the command succeeded. */
  async run(id: string, command: () => Promise<Reply>) {
    if (this.busy.has(id)) return false;
    this.busy.add(id);
    try {
      return this.report(await command());
    } catch (error) {
      toast.error(errorDescription(error) ?? 'The command failed');
      return false;
    } finally {
      this.busy.delete(id);
    }
  }

  private report(reply: Reply) {
    if (reply?.result === 'failed') {
      toast.error('The printer refused the command', { description: reply.detail || undefined });
      return false;
    }
    if (reply?.result === 'expired') {
      toast.error('The printer did not reply');
      return false;
    }
    return true;
  }
}

export const farmCommands = new FarmCommands();
