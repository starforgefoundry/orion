<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { PRINTER_STATUS, type PrinterView } from '$lib/remotes/dtos/print-farm.dto';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import LayersIcon from '@lucide/svelte/icons/layers';
  import PrinterIcon from '@lucide/svelte/icons/printer-3d';
  import VideoIcon from '@lucide/svelte/icons/video';
  import VideoOffIcon from '@lucide/svelte/icons/video-off';
  import { untrack } from 'svelte';
  import AmsSlots from './AmsSlots.svelte';
  import { CHECK_DISPLAY } from './check-display';
  import ClearBedButton from './ClearBedButton.svelte';
  import { formatDuration, loadText, PLATE_QUEUE_HREF, printerNote } from './farm-display';
  import { missingMaterials, type Farm } from './farm.svelte';
  import Filaments from './Filaments.svelte';
  import { openCamera, openCheck, openOwner, openPrinter } from './open-dialogs';
  import { isPlateBusy, runPlateAction } from './plate-actions';
  import PlatePicture from './PlatePicture.svelte';
  import { answerError, maintain, stopScreenPrint, togglePause } from './printer-actions';
  import { PrinterCardState } from './printer-card.svelte';
  import PrinterMarks from './PrinterMarks.svelte';

  type Props = { farm: Farm; printer: PrinterView; inDialog?: boolean };

  let { farm, printer, inDialog = false }: Props = $props();

  const card = untrack(() => new PrinterCardState(farm, () => printer));
  const { connected, job, next, blocked, check, error, progress, secondsToClear } = $derived(card);
  const queueHref = $derived(`${PLATE_QUEUE_HREF}?printer=${printer.id}`);
  const isMaintenance = $derived(printer.status === PRINTER_STATUS.MAINTENANCE);
  const note = $derived(
    secondsToClear === undefined
      ? printerNote(printer)
      : `${next && farm.dispatch?.on ? `${next.plateName} starts` : 'Bed clear'} in ${secondsToClear} s`,
  );
  const noteClass = $derived.by(() => {
    if (secondsToClear !== undefined) return 'font-medium text-primary tabular-nums';
    if (error && connected) return 'text-red-700 dark:text-red-300';
    if (printer.status === PRINTER_STATUS.PAUSED) return 'text-amber-800 dark:text-amber-300';
    return 'text-muted-foreground';
  });
</script>

{#snippet plateButtons()}
  {#if job}
    {#each job.actions as action (action)}
      {#if action === 'hold' || action === 'cancel' || action === 'stop' || action === 'choose'}
        <Button
          size="sm"
          variant="outline"
          disabled={(printer.print && card.off) || isPlateBusy(job)}
          onclick={() => runPlateAction(job, action)}
          >{{ hold: 'Hold', cancel: 'Cancel', stop: 'Stop', choose: 'Choose' }[action]}</Button
        >
      {:else if action === 'mark_failed' && !job.actions.includes('choose')}
        <Button
          size="sm"
          variant="destructive"
          class="text-red-700 dark:text-red-300"
          disabled={(printer.print && card.off) || isPlateBusy(job)}
          onclick={() => runPlateAction(job, action)}>Mark failed</Button
        >
      {/if}
    {/each}
  {/if}
  {#if card.stopsWithoutChoice}
    <Button size="sm" variant="outline" disabled={card.off} onclick={() => stopScreenPrint(printer)}
      >Stop</Button
    >
  {/if}
{/snippet}

<div class="flex items-center gap-2 px-3 pt-2">
  {#if inDialog}
    <span class="text-base font-semibold">{printer.name}</span>
  {:else}
    <button
      type="button"
      class="text-base font-semibold hover:underline"
      onclick={() => openPrinter(printer.id)}>{printer.name}</button
    >
  {/if}
  <PrinterMarks {printer} />
  <Button
    variant="outline"
    size="icon-sm"
    class="ml-auto"
    disabled={!connected}
    onclick={() => openCamera(printer.id)}
    aria-label="Camera {printer.name}"
    >{#if connected}<VideoIcon />{:else}<VideoOffIcon />{/if}</Button
  >
</div>
<div class="flex h-[84px] items-center gap-2 px-3">
  {#if job}
    <PlatePicture url={job.pictureUrl} class="size-20" />
  {:else}
    <PrinterIcon
      class={['size-12 stroke-1 text-muted-foreground', !connected && 'opacity-60']}
      aria-hidden="true"
    />
  {/if}
  <div class="min-w-0 flex-1">
    {#if job}
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-baseline gap-x-2 text-left hover:underline"
          onclick={() => openOwner(job)}
        >
          <span class="truncate font-medium text-primary">{job.plateName}</span>
          <span class="truncate text-xs text-muted-foreground"
            >{job.owner.kind === 'request' ? job.owner.customerName : job.owner.staff.name}</span
          >
        </button>
        <Filaments filaments={job.filaments} />
      </div>
    {:else}
      <p class="truncate font-medium">{card.title}</p>
    {/if}
    {#if check}
      <p class="text-sm font-medium text-amber-800 dark:text-amber-300">
        {CHECK_DISPLAY[check.reason].question}
      </p>
    {/if}
    <p class={['truncate text-xs', noteClass]} title={note}>{note}</p>
    {#if progress}
      <div class="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
        <div class={['h-full', progress.tone]} style:width="{progress.percent}%"></div>
      </div>
      <div class="mt-1 flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
        {#if progress.layer !== null}
          <LayersIcon class="size-3" />{[progress.layer, progress.totalLayers]
            .filter((layer) => layer !== null)
            .join(' / ')}
        {/if}
        <span class="ml-auto font-medium text-foreground">{progress.percent}%</span>
      </div>
    {/if}
  </div>
</div>
<AmsSlots {printer} />
<div class="flex h-12 items-center gap-2 px-3 [&>button]:flex-1 [&>button]:px-1 [&>button]:text-xs">
  {#if check}
    <Button size="sm" disabled={printer.mode === 'observe'} onclick={() => openCheck(printer.id)}
      >Answer</Button
    >
  {:else if !connected}
    <Button variant="outline" size="sm" class="flex-1 text-xs" href={queueHref}>View plates</Button>
  {:else}
    {#each card.errorActions as action (action.id)}
      <Button
        size="sm"
        variant="outline"
        disabled={card.off}
        onclick={() => answerError(printer, error!.id, action.id)}>{action.label}</Button
      >
    {/each}
    {#if card.pauseAction}
      {@const { type, label } = card.pauseAction}
      <Button
        size="sm"
        variant="outline"
        disabled={card.off}
        onclick={() => togglePause(printer, type)}>{label}</Button
      >
    {/if}
    {#if card.canClearBed}<ClearBedButton {printer} class="flex-2!" />{/if}
    {@render plateButtons()}
    {#if isMaintenance && !inDialog}
      <Button
        size="sm"
        variant="outline"
        disabled={card.off || card.printsFromScreen}
        onclick={() => maintain(printer, false)}>End maintenance</Button
      >
    {:else if printer.status === PRINTER_STATUS.IDLE}
      <Button variant="outline" size="sm" class="flex-1 text-xs" href={queueHref}
        >View plates</Button
      >
    {/if}
  {/if}
</div>
<a
  href={queueHref}
  class="mt-auto flex min-h-8 items-center gap-2 border-t bg-muted/30 px-3 py-1 text-xs hover:bg-muted"
>
  {#if printer.maintenanceAfterPrint}
    <span class="font-medium">Maintenance after this print</span>
  {:else}
    <span class="text-muted-foreground">Next</span>
    <span class="truncate font-medium">{(next ?? blocked)?.plateName ?? 'No plate'}</span>
  {/if}
  <span
    class={[
      'ml-auto whitespace-nowrap',
      blocked ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground',
    ]}
  >
    {#if blocked}{loadText(missingMaterials(blocked, printer))}
    {:else if next && !printer.maintenanceAfterPrint}{formatDuration(next.plannedSeconds)}{/if}
  </span>
  <ChevronRightIcon class="size-3.5 shrink-0" />
</a>
