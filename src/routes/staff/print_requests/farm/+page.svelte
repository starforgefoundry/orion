<script lang="ts">
  import * as Card from '$lib/components/ui/card';
  import PrinterCard from './PrinterCard.svelte';
  import { sharedFarm } from './shared-farm';

  const farm = sharedFarm();
</script>

<div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,356px),1fr))] gap-3">
  {#each farm.printers as printer (printer.id)}
    <Card.Root class="gap-0 py-0"><PrinterCard {farm} {printer} /></Card.Root>
  {/each}
</div>
{#if farm.online && farm.printers.length === 0}
  <p class="p-8 text-center text-sm text-muted-foreground">No printers</p>
{/if}
