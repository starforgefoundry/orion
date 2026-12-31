<script lang="ts">
  import { Button, type ButtonProps } from '$lib/components/ui/button';
  import type { FarmJobView, JobAction } from '$lib/remotes/dtos/print-farm.dto';
  import { openCheck } from './open-dialogs';
  import { ACTION_LABEL, isPlateBusy, mainAction, runPlateAction } from './plate-actions';

  type Props = {
    job: FarmJobView;
    inHistory?: boolean;
    size?: ButtonProps['size'];
    class?: string;
    onDone?: () => void;
  };

  let { job, inHistory = false, size = 'sm', class: className, onDone }: Props = $props();

  const main = $derived(mainAction(job, inHistory));

  async function run(action: JobAction) {
    await runPlateAction(job, action);
    onDone?.();
  }
</script>

{#if job.status === 'check' && job.printer}
  {@const printerId = job.printer.id}
  <Button {size} class={className} onclick={() => openCheck(printerId)}>Answer</Button>
{:else if main}
  <Button
    variant={main === 'choose' ? 'default' : 'outline'}
    {size}
    class={[main === 'mark_failed' && 'text-red-700 dark:text-red-300', className]}
    disabled={isPlateBusy(job)}
    onclick={() => run(main)}>{ACTION_LABEL[main]}</Button
  >
{/if}
