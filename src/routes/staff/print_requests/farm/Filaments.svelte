<script lang="ts">
  import * as Popover from '$lib/components/ui/popover';
  import type { JobFilament } from '$lib/remotes/dtos/print-farm.dto';
  import { materialLabel } from '$lib/utils/print-materials';
  import ColorDot from './ColorDot.svelte';
  import FilamentList from './FilamentList.svelte';

  type Props = {
    filaments: JobFilament[];
    /** Shows the name of one filament, or the count of more filaments. */
    label?: boolean;
  };

  let { filaments, label = false }: Props = $props();

  const HOVER_DELAY_MS = 150;

  const names = $derived(filaments.map(({ material }) => materialLabel(material)));
</script>

<Popover.Root>
  <Popover.Trigger
    openOnHover
    openDelay={HOVER_DELAY_MS}
    aria-label={names.join(', ')}
    class="relative inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 focus-visible:ring-ring"
  >
    {#each filaments as { filamentIndex, material } (filamentIndex)}
      <ColorDot colorHex={material.colorHex} class="size-3" />
    {/each}
    {#if label}
      <span class="ml-0.5">{names.length === 1 ? names[0] : `${names.length} filaments`}</span>
    {/if}
  </Popover.Trigger>
  <Popover.Content
    align="start"
    class="w-60"
    trapFocus={false}
    onOpenAutoFocus={(event) => event.preventDefault()}
  >
    <FilamentList {filaments} />
  </Popover.Content>
</Popover.Root>
