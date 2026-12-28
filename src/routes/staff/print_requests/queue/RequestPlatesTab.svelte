<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import Section from '$lib/frontend/components/Section.svelte';
  import type { PlateView } from '$lib/remotes/dtos/print-farm.dto';
  import LayersIcon from '@lucide/svelte/icons/layers';
  import { farmCommands } from '../farm/farm-commands.svelte';
  import {
    formatDuration,
    PLATE_DISPLAY,
    PLATE_QUEUE_HREF,
    reasonText,
  } from '../farm/farm-display';
  import Filaments from '../farm/Filaments.svelte';
  import PlateAction from '../farm/PlateAction.svelte';
  import PlateMenu from '../farm/PlateMenu.svelte';
  import PlatePicture from '../farm/PlatePicture.svelte';
  import PrinterLink from '../farm/PrinterLink.svelte';
  import StatusMark from '../farm/StatusMark.svelte';
  import type { RequestDetail } from './request-detail.svelte';
  import { plateCopies, type PlateCopy } from './request-plates.svelte';

  let { detail }: { detail: RequestDetail } = $props();

  const plates = $derived(detail.plates);

  const ROW =
    'grid grid-cols-[2.75rem_1fr_7.5rem] items-center gap-x-2 gap-y-1 text-sm sm:grid-cols-[2.75rem_1fr_5.5rem_4rem_7rem_7.5rem]';

  const canCancelAll = (copies: PlateCopy[]) =>
    copies.filter(({ job }) => job.actions.includes('cancel')).length > 1;
</script>

{#snippet notes({ job, failures }: PlateCopy)}
  {#each failures as failure (failure.id)}
    <p class="text-xs font-normal text-red-700 dark:text-red-300">
      {['Failed', failure.printer?.name, reasonText(failure)].filter(Boolean).join(' · ')}
    </p>
  {/each}
  {#if reasonText(job)}
    <p class="text-xs font-normal text-amber-800 dark:text-amber-300">{reasonText(job)}</p>
  {/if}
{/snippet}

{#snippet copyActions({ job }: PlateCopy)}
  <div class="flex items-center gap-2 max-sm:col-start-3 max-sm:row-start-1">
    <div class="w-20 shrink-0"><PlateAction {job} size="xs" class="h-7 w-20" /></div>
    <PlateMenu {job} />
  </div>
{/snippet}

{#snippet title(plate: PlateView)}
  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
    {plate.name}{#if plate.copies > 1}<span class="text-muted-foreground">×{plate.copies}</span
      >{/if}
    <span class="inline-flex max-sm:hidden"><Filaments filaments={plate.filaments} /></span>
    {#if !plate.priced}<span class="text-xs font-normal text-amber-800 dark:text-amber-300"
        >No price</span
      >{/if}
  </div>
{/snippet}

{#snippet facts(plate: PlateView, copy?: PlateCopy)}
  <div
    class="items-center gap-1.5 whitespace-nowrap max-sm:col-span-2 max-sm:col-start-2 max-sm:row-start-3 max-sm:flex sm:contents"
  >
    {#if copy}<PrinterLink job={copy.job} />{:else}<span class="text-muted-foreground"
        >{plate.printerModel}</span
      >{/if}
    <span class="inline-flex sm:hidden"><Filaments filaments={plate.filaments} /></span>
    <span class="text-xs text-muted-foreground tabular-nums max-sm:ml-auto"
      >{formatDuration(plate.plannedSeconds)}</span
    >
  </div>
{/snippet}

{#snippet mark(status: PlateView['status'])}
  <div class="max-sm:col-start-2 max-sm:row-start-2 sm:text-right">
    <StatusMark display={PLATE_DISPLAY[status]} />
  </div>
{/snippet}

<Section title="Plates ({plates.plates.length})">
  {#snippet actions()}
    {#if detail.canHoldForPayment}
      <label class="flex cursor-pointer items-center gap-2 text-sm whitespace-nowrap sm:px-2">
        <Checkbox
          bind:checked={() => plates.data?.holdForPayment ?? true, (on) => plates.hold(on)}
        />Hold for payment
      </label>
    {/if}
    <Button size="sm" variant="ghost" href={PLATE_QUEUE_HREF} onclick={() => detail.leave()}
      ><LayersIcon />Plate Queue</Button
    >
  {/snippet}
  <ol class="-my-3 divide-y">
    {#each plates.plates as plate (plate.id)}
      {@const copies = plateCopies(plate)}
      <li class="py-3">
        {#if copies.length === 1}
          <div class={ROW}>
            <PlatePicture url={plate.pictureUrl} class="size-11" />
            <div class="font-medium">{@render title(plate)}{@render notes(copies[0])}</div>
            {@render facts(plate, copies[0])}
            {@render mark(copies[0].job.status)}
            {@render copyActions(copies[0])}
          </div>
        {:else}
          <div class={ROW}>
            <PlatePicture url={plate.pictureUrl} class="size-11" />
            <div class="font-medium">{@render title(plate)}</div>
            {@render facts(plate)}
            {@render mark(plate.status)}
            <div class="max-sm:col-start-3 max-sm:row-start-1">
              {#if canCancelAll(copies)}
                <Button
                  size="xs"
                  variant="outline"
                  class="h-7 w-20"
                  disabled={farmCommands.isBusy(plate.id)}
                  onclick={() => plates.cancelPlate(plate)}>Cancel all</Button
                >
              {/if}
            </div>
          </div>
          <ul class="mt-2 flex flex-col gap-2">
            {#each copies as copy (copy.copyNumber)}
              <li
                class="grid grid-cols-[2.75rem_1fr_7.5rem] items-center gap-x-2 gap-y-1 text-sm sm:grid-cols-[2.75rem_1fr_9.75rem_7rem_7.5rem]"
              >
                <span></span>
                <div class="text-muted-foreground">
                  Copy {copy.copyNumber}{@render notes(copy)}
                  <span class="block sm:hidden"><PrinterLink job={copy.job} /></span>
                </div>
                <span class="max-sm:hidden"><PrinterLink job={copy.job} /></span>
                <div class="max-sm:col-start-2 max-sm:row-start-2 sm:text-right">
                  <StatusMark display={PLATE_DISPLAY[copy.job.status]} />
                </div>
                {@render copyActions(copy)}
              </li>
            {/each}
          </ul>
        {/if}
      </li>
    {/each}
  </ol>
</Section>
