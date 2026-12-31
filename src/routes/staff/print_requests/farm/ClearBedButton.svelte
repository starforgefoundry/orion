<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import type { PrinterView } from '$lib/remotes/dtos/print-farm.dto';
  import { farmCommands } from './farm-commands.svelte';
  import { acceptsCommands } from './farm.svelte';
  import { cancelClear, clearPrinterBed } from './printer-actions';

  let { printer, class: className }: { printer: PrinterView; class?: string } = $props();

  const clearing = $derived(printer.bed.state === 'clear_pending');
</script>

<Button
  size="sm"
  class={className}
  variant={clearing ? 'outline' : 'default'}
  disabled={!acceptsCommands(printer) || farmCommands.isBusy(printer.id)}
  onclick={() => (clearing ? cancelClear(printer) : clearPrinterBed(printer))}
  >{clearing ? 'Cancel' : 'Clear bed'}</Button
>
