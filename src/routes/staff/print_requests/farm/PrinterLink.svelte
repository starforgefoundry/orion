<script lang="ts">
  import type { FarmJobView } from '$lib/remotes/dtos/print-farm.dto';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import { anyPrinter } from './farm-display';
  import { openPrinter } from './open-dialogs';

  let { job }: { job: FarmJobView } = $props();

  const printer = $derived(job.printer ?? job.target);
</script>

{#if printer}
  <button
    type="button"
    class="inline-flex items-center gap-1 font-medium whitespace-nowrap text-primary hover:underline"
    onclick={() => openPrinter(printer.id)}
    >{printer.name}<ArrowUpRightIcon class="size-3.5" /></button
  >
{:else}
  <span class="whitespace-nowrap text-muted-foreground">{anyPrinter(job.printerModel)}</span>
{/if}
