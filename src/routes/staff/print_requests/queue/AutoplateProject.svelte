<script lang="ts">
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import { DESKTOP_BREAKPOINT, IsMobile } from '$lib/hooks/is-mobile.svelte';
  import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
  import MonitorUpIcon from '@lucide/svelte/icons/monitor-up';
  import type { AutoplateResult } from './request-detail.svelte';
  import { orcaSlicerUrl } from './utils';

  const BOXES_PER_ROW = { MOBILE: 2, DESKTOP: 3 } as const;

  type Props = { project: AutoplateResult['projects'][number] };

  let { project }: Props = $props();
  const belowDesktop = new IsMobile(DESKTOP_BREAKPOINT);
  let showAll = $state(false);

  const boxes = $derived(belowDesktop.current ? BOXES_PER_ROW.MOBILE : BOXES_PER_ROW.DESKTOP);
  const overflows = $derived(project.plates.length > boxes);
  const plates = $derived(
    overflows && !showAll ? project.plates.slice(0, boxes - 1) : project.plates,
  );
</script>

<div class="flex flex-col gap-1">
  <div class="flex items-center gap-0.5">
    <h4 class="flex-1 text-sm font-medium">
      {project.name}
      <span class="font-normal text-muted-foreground">
        · {project.plates.length}
        {project.plates.length === 1 ? 'plate' : 'plates'}
      </span>
    </h4>
    <IconButton
      icon={DownloadIcon}
      aria-label={`Download ${project.name} project`}
      href={project.fileUrl}
      disabled={!project.fileUrl}
    />
    <IconButton
      icon={MonitorUpIcon}
      aria-label={`Open ${project.name} project in OrcaSlicer`}
      href={project.fileUrl && orcaSlicerUrl(project.fileUrl)}
      disabled={!project.fileUrl}
      class="bg-success/15 text-success hover:bg-success/25 hover:text-success dark:hover:bg-success/25"
    />
  </div>
  <ul class="grid auto-rows-fr grid-cols-2 gap-1.5 lg:grid-cols-3">
    {#each plates as plate (plate.number)}
      <li class="min-w-0 overflow-hidden rounded-md border">
        <div class="flex h-20 items-center justify-center bg-muted/50">
          {#if plate.pictureUrl}
            <img
              src={plate.pictureUrl}
              alt={`Plate ${plate.number}`}
              loading="lazy"
              class="size-full object-contain p-0.5"
            />
          {/if}
        </div>
        <p class="flex items-center gap-1.5 px-1.5 py-1 text-xs">
          <span
            class="size-2.5 shrink-0 rounded-full border"
            style={`background-color: ${plate.colorHex}`}
          ></span>
          <span class="min-w-0 flex-1 truncate text-muted-foreground">{plate.filament}</span>
          <span class="shrink-0 font-medium tabular-nums">×{plate.partCount}</span>
        </p>
      </li>
    {/each}
    {#if overflows}
      <li>
        <button
          type="button"
          class="flex size-full flex-col items-center justify-center gap-1 rounded-md border bg-muted/50 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          onclick={() => (showAll = !showAll)}
        >
          {#if showAll}
            <ChevronUpIcon class="size-5" />
            Show fewer
          {:else}
            <EllipsisIcon class="size-5" />
            {project.plates.length - plates.length} more
          {/if}
        </button>
      </li>
    {/if}
  </ul>
</div>
