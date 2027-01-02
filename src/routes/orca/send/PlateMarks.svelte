<script lang="ts">
  import { formatDuration } from '../../staff/print_requests/farm/farm-display';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import type { PlateManager } from './send.svelte';
  let { plate }: { plate: PlateManager } = $props();
</script>

{#if plate.manifest}
  <p class="text-muted-foreground tabular-nums">{formatDuration(plate.manifest.seconds)}</p>
  {#if !plate.matched}
    <p class="flex items-center gap-1 font-medium whitespace-nowrap text-destructive">
      <TriangleAlert class="size-3.5" />Filament not in Orion
    </p>
  {/if}
{/if}
