<script lang="ts">
  import type { JobFilament } from '$lib/remotes/dtos/print-farm.dto';
  import { materialLabel } from '$lib/utils/print-materials';
  import ColorDot from './ColorDot.svelte';
  import { formatGrams } from './farm-display';

  let { filaments }: { filaments: JobFilament[] } = $props();
</script>

<ul class="flex flex-col gap-2 text-sm" aria-label="Filament">
  {#each filaments as { filamentIndex, material, milligrams, used } (filamentIndex)}
    <li class="flex items-center gap-2">
      <ColorDot colorHex={material.colorHex} />{materialLabel(material)}
      <span class="ml-auto text-muted-foreground tabular-nums">
        {formatGrams(used?.milligrams ?? milligrams)}
      </span>
    </li>
  {/each}
</ul>
