<script lang="ts">
  import { PRINTER_STATUS, type PrinterView } from '$lib/remotes/dtos/print-farm.dto';
  import { PRINTER_DISPLAY } from './farm-display';
  import StatusMark from './StatusMark.svelte';

  let { printer }: { printer: PrinterView } = $props();
</script>

<StatusMark display={PRINTER_DISPLAY[printer.status]} />
{#if printer.mode === 'maintenance' && printer.status !== PRINTER_STATUS.MAINTENANCE && !printer.maintenanceAfterPrint}
  <StatusMark display={PRINTER_DISPLAY.maintenance} />
{/if}
