<script lang="ts">
  import { page } from '$app/state';
  import { Button } from '$lib/components/ui/button';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Table from '$lib/components/ui/table';
  import * as Tabs from '$lib/components/ui/tabs';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import { modalManager } from '$lib/frontend/modal-manager.svelte';
  import type { FarmJobView, UnownedPrint } from '$lib/remotes/dtos/print-farm.dto';
  import { formatCents } from '$lib/utils/billing';
  import { materialLabel } from '$lib/utils/print-materials';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import GripIcon from '@lucide/svelte/icons/grip-vertical';
  import PrinterIcon from '@lucide/svelte/icons/printer-3d';
  import SearchIcon from '@lucide/svelte/icons/search';
  import UserIcon from '@lucide/svelte/icons/user-round';
  import ColorDot from '../ColorDot.svelte';
  import {
    anyPrinter,
    formatDuration,
    formatGrams,
    formatMoment,
    PLATE_DISPLAY,
    PLATE_QUEUE_HREF,
    PRINTER_DISPLAY,
  } from '../farm-display';
  import Filaments from '../Filaments.svelte';
  import { openOwner, openPrinter } from '../open-dialogs';
  import { isPlateBusy, setTarget } from '../plate-actions';
  import PlateAction from '../PlateAction.svelte';
  import PlateMenu from '../PlateMenu.svelte';
  import PlatePicture from '../PlatePicture.svelte';
  import PlateReason from '../PlateReason.svelte';
  import PrinterLink from '../PrinterLink.svelte';
  import { sharedFarm } from '../shared-farm';
  import StatusMark from '../StatusMark.svelte';
  import { PLATE_FILTER, PlateList } from './plate-list.svelte';
  import PrintGramsDialog from './PrintGramsDialog.svelte';

  const farm = sharedFarm();
  const plates = new PlateList(farm, () => page.url.searchParams.get('printer'));
  const { drag } = plates;

  const FILTERS = $derived([
    { value: PLATE_FILTER.ALL, label: plates.isSearching ? 'All' : 'Open' },
    { value: PLATE_FILTER.ACTIVE, label: 'In progress' },
    { value: PLATE_FILTER.QUEUED, label: 'Queued' },
    { value: PLATE_FILTER.HELD, label: 'Held' },
    { value: PLATE_FILTER.HISTORY, label: 'History' },
  ]);

  const refreshHistory = () => plates.refreshHistory();

  async function editGrams(print: UnownedPrint) {
    if (await modalManager.show(PrintGramsDialog, { print })) await refreshHistory();
  }
</script>

<span class="sr-only" aria-live="polite">{drag.announcement}</span>

{#snippet target(job: FarmJobView)}
  {#if job.actions.includes('target')}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        disabled={isPlateBusy(job)}
        class="flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs font-medium whitespace-nowrap"
        >{job.target?.name ?? anyPrinter(job.printerModel)}<ChevronDownIcon
          class="size-3.5"
        /></DropdownMenu.Trigger
      >
      <DropdownMenu.Content class="w-52">
        <DropdownMenu.Item onSelect={() => setTarget(job, null)}
          >{anyPrinter(job.printerModel)}</DropdownMenu.Item
        >
        {#each farm.printers.filter(({ model }) => model === job.printerModel) as printer (printer.id)}
          <DropdownMenu.Item
            class="justify-between gap-4"
            onSelect={() => setTarget(job, printer.id)}
            >{printer.name}<StatusMark
              display={PRINTER_DISPLAY[printer.status]}
            /></DropdownMenu.Item
          >
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {:else}
    <PrinterLink {job} />
  {/if}
{/snippet}

{#snippet owner(job: FarmJobView)}
  {@const by = job.owner}
  <button
    type="button"
    class="block max-w-full text-left text-primary hover:underline"
    onclick={() => openOwner(job)}
  >
    {#if by.kind === 'request'}{by.projectName}{:else}<span class="flex items-center gap-1"
        ><UserIcon class="size-3.5" />{by.staff.name} · Personal</span
      >{/if}
  </button>
  {#if by.kind === 'request'}
    <span class="text-xs text-muted-foreground">{by.customerName}</span>
  {:else if by.overBudgetCents > 0}
    <span class="text-xs text-amber-800 dark:text-amber-300"
      >{formatCents(by.overBudgetCents)} over budget</span
    >
  {/if}
{/snippet}

{#snippet handle(job: FarmJobView)}
  <button
    type="button"
    draggable="true"
    aria-label="Move {job.plateName}"
    aria-pressed={drag.keyboardId === job.id}
    aria-keyshortcuts="Space Enter ArrowUp ArrowDown Home End Escape"
    class="flex h-9 min-w-14 cursor-grab items-center justify-center gap-1.5 rounded-md bg-background font-medium text-muted-foreground tabular-nums select-none hover:bg-muted focus-visible:ring-2 active:cursor-grabbing aria-pressed:bg-primary/10"
    ondragstart={(event) => {
      drag.cancel();
      drag.transport.dragStart(event, job.id, job.id);
      drag.transport.drag(event);
    }}
    ondrag={(event) => drag.transport.drag(event)}
    ondragend={() => drag.transport.dragEnd()}
    {@attach drag.transport.touch(job.id, job.id)}
    onclick={() => drag.toggle(job.id)}
    onkeydown={(event) => drag.key(event)}
    onblur={() => drag.cancel()}
  >
    <GripIcon class="size-4" />{plates.rank(job)}
  </button>
{/snippet}

{#snippet name(job: FarmJobView)}
  {job.plateName}
  <p class="text-xs font-normal text-muted-foreground empty:hidden">
    {[job.copies > 1 && `Copy ${job.copyNumber} of ${job.copies}`, job.isReprint && 'Reprint']
      .filter(Boolean)
      .join(' · ')}
  </p>
{/snippet}

{#snippet heading(title: string, count: number)}
  <div class="flex items-center gap-2 text-sm font-semibold">
    {title}<span class="rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground"
      >{count}</span
    >
  </div>
{/snippet}

{#snippet tableRow(job: FarmJobView, inHistory: boolean)}
  <Table.Row class="data-picked:bg-primary/5 data-[drop]:bg-primary/10" {...drag.target(job)}>
    <Table.Cell>
      {#if job.actions.includes('move') && !job.hold}{@render handle(job)}{:else}
        <PlateAction {job} {inHistory} class="w-[88px] text-xs" onDone={refreshHistory} />
      {/if}
    </Table.Cell>
    <Table.Cell class="w-[21%] font-medium whitespace-normal">
      <div class="flex items-center gap-2">
        <PlatePicture url={job.pictureUrl} />
        <div>{@render name(job)}</div>
      </div>
    </Table.Cell>
    <Table.Cell class="w-[24%] whitespace-normal">{@render owner(job)}</Table.Cell>
    <Table.Cell class="w-[12%]">{@render target(job)}</Table.Cell>
    <Table.Cell class="w-[15%]"><Filaments filaments={job.filaments} label /></Table.Cell>
    <Table.Cell class="text-right tabular-nums"
      >{inHistory ? formatMoment(job.endedDate) : formatDuration(job.plannedSeconds)}</Table.Cell
    >
    <Table.Cell class="w-[16%] whitespace-normal">
      <div class="flex flex-col items-start gap-1">
        <StatusMark display={PLATE_DISPLAY[job.status]} /><PlateReason {job} />
      </div>
    </Table.Cell>
    <Table.Cell><PlateMenu {job} {inHistory} onDone={refreshHistory} /></Table.Cell>
  </Table.Row>
{/snippet}

{#snippet listItem(job: FarmJobView, inHistory: boolean)}
  <div
    {...drag.target(job)}
    class="space-y-1 p-3 text-sm data-picked:bg-primary/5 data-[drop]:bg-primary/10"
  >
    <div class="flex items-center justify-between gap-2 font-semibold">
      <PlatePicture url={job.pictureUrl} class="size-11" />
      <div class="min-w-0 flex-1">{@render name(job)}</div>
      {#if job.actions.includes('move') && !job.hold}{@render handle(job)}{:else}
        <StatusMark display={PLATE_DISPLAY[job.status]} />
      {/if}
      <PlateMenu {job} {inHistory} onDone={refreshHistory} />
    </div>
    <div>{@render owner(job)}</div>
    <div class="flex h-7 items-center gap-3 text-xs">
      {@render target(job)}<Filaments filaments={job.filaments} label /><span class="ml-auto"
        >{inHistory ? formatMoment(job.endedDate) : formatDuration(job.plannedSeconds)}</span
      >
    </div>
    <div class="flex items-center justify-between gap-2 empty:hidden">
      {#if job.hold || !job.actions.includes('move')}<PlateAction
          {job}
          {inHistory}
          class="text-xs"
          onDone={refreshHistory}
        />{/if}<PlateReason {job} />
    </div>
  </div>
{/snippet}

{#snippet printName(print: UnownedPrint)}
  {print.name}
  <p class="text-xs font-normal text-muted-foreground">Printer screen</p>
{/snippet}

{#snippet printFilament(print: UnownedPrint)}
  {#each print.used as { material, milligrams } (material.id)}
    <span class="flex items-center gap-1.5"
      ><ColorDot colorHex={material.colorHex} />{materialLabel(material)} · {formatGrams(
        milligrams,
      )}</span
    >
  {:else}<span class="text-muted-foreground">—</span>{/each}
{/snippet}

{#snippet printLink(print: UnownedPrint)}
  <button
    type="button"
    class="font-medium text-primary hover:underline"
    onclick={() => openPrinter(print.printer.id)}>{print.printer.name}</button
  >
{/snippet}

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
  <Tabs.Root bind:value={plates.filter} class="max-sm:w-full">
    <Tabs.List class="w-full">
      {#each FILTERS as { value, label } (value)}
        <Tabs.Trigger {value} class="px-1.5 text-[13px] sm:px-3 sm:text-sm">{label}</Tabs.Trigger>
      {/each}
    </Tabs.List>
  </Tabs.Root>
  <div class="flex gap-2 max-sm:w-full">
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button {...props} variant="outline" class="w-36 justify-between"
            ><PrinterIcon />{plates.printerLabel}<ChevronDownIcon /></Button
          >
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start" class="w-52">
        <DropdownMenu.Item>
          {#snippet child({ props })}<a {...props} href={PLATE_QUEUE_HREF}>All printers</a
            >{/snippet}
        </DropdownMenu.Item>
        {#each plates.printerFilters as { value, label, status } (value)}
          <DropdownMenu.Item>
            {#snippet child({ props })}
              <a
                {...props}
                class="flex justify-between"
                href="{PLATE_QUEUE_HREF}?printer={encodeURIComponent(value)}"
                >{label}{#if status}<StatusMark display={PRINTER_DISPLAY[status]} />{/if}</a
              >
            {/snippet}
          </DropdownMenu.Item>
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
    <TextInput
      icon={SearchIcon}
      placeholder="Search plates"
      class="min-w-0 sm:w-48"
      bind:value={plates.search}
    />
  </div>
</div>

<QueryState query={farm.queueQuery} label="plates">
  {@const { groups, history } = plates}
  <div class="hidden overflow-hidden rounded-lg border xl:block">
    <Table.Root class="[&_td]:px-2.5 [&_td]:py-1.5">
      <Table.Header>
        <Table.Row>
          <Table.Head class="w-24">Actions</Table.Head>
          <Table.Head>Plate</Table.Head>
          <Table.Head>Request / Staff</Table.Head>
          <Table.Head>Printer</Table.Head>
          <Table.Head>Filament</Table.Head>
          <Table.Head class="text-right">Time</Table.Head>
          <Table.Head>Status</Table.Head>
          <Table.Head class="w-12"></Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each groups as group (group.id)}
          <Table.Row class="bg-muted/70"
            ><Table.Cell colspan={8} class="py-1.5!"
              >{@render heading(group.title, group.jobs.length)}</Table.Cell
            ></Table.Row
          >
          {#each group.jobs as job (job.id)}{@render tableRow(job, false)}{/each}
        {/each}
        {#if history.length > 0}
          <Table.Row class="bg-muted/70"
            ><Table.Cell colspan={8} class="py-1.5!"
              >{@render heading('History', history.length)}</Table.Cell
            ></Table.Row
          >
        {/if}
        {#each history as row (row.kind === 'job' ? `history ${row.job.id}` : row.print.printId)}
          {#if row.kind === 'job'}{@render tableRow(row.job, true)}{:else}
            <Table.Row>
              <Table.Cell>
                <Button
                  variant="outline"
                  size="sm"
                  class="w-[88px] text-xs"
                  onclick={() => editGrams(row.print)}>Grams</Button
                >
              </Table.Cell>
              <Table.Cell class="font-medium whitespace-normal">
                <div class="flex items-center gap-2">
                  <PlatePicture url={null} />
                  <div>{@render printName(row.print)}</div>
                </div>
              </Table.Cell>
              <Table.Cell class="text-muted-foreground">—</Table.Cell>
              <Table.Cell>{@render printLink(row.print)}</Table.Cell>
              <Table.Cell>{@render printFilament(row.print)}</Table.Cell>
              <Table.Cell class="text-right tabular-nums"
                >{formatMoment(row.print.endedDate)}</Table.Cell
              >
              <Table.Cell><StatusMark display={PLATE_DISPLAY[row.print.outcome]} /></Table.Cell>
              <Table.Cell />
            </Table.Row>
          {/if}
        {/each}
      </Table.Body>
    </Table.Root>
  </div>
  <div class="divide-y overflow-hidden rounded-lg border empty:hidden xl:hidden">
    {#each groups as group (group.id)}
      <div class="bg-muted/70 px-3 py-2">
        {@render heading(group.title, group.jobs.length)}
      </div>
      {#each group.jobs as job (job.id)}{@render listItem(job, false)}{/each}
    {/each}
    {#if history.length > 0}
      <div class="bg-muted/70 px-3 py-2">{@render heading('History', history.length)}</div>
    {/if}
    {#each history as row (row.kind === 'job' ? `history ${row.job.id}` : row.print.printId)}
      {#if row.kind === 'job'}{@render listItem(row.job, true)}{:else}
        <div class="space-y-1 p-3 text-sm">
          <div class="flex items-center gap-2 font-semibold">
            <PlatePicture url={null} class="size-11" />
            <div class="min-w-0 flex-1">{@render printName(row.print)}</div>
            <StatusMark display={PLATE_DISPLAY[row.print.outcome]} />
          </div>
          <div class="flex h-7 items-center gap-3 text-xs">
            {@render printLink(row.print)}{@render printFilament(row.print)}<span class="ml-auto"
              >{formatMoment(row.print.endedDate)}</span
            >
          </div>
          <Button variant="outline" size="sm" class="text-xs" onclick={() => editGrams(row.print)}
            >Grams</Button
          >
        </div>
      {/if}
    {/each}
  </div>
  {#if plates.loadingHistory}
    <div class="flex justify-center py-6"><Spinner class="size-6" /></div>
  {:else if plates.hasMore}
    <Button variant="outline" class="mt-3 w-full" onclick={() => plates.loadMore()}
      >Load more</Button
    >
  {:else if groups.length === 0 && history.length === 0}
    <p class="p-8 text-center text-sm text-muted-foreground">No plates</p>
  {/if}
</QueryState>

<style>
  :global([data-drop='before']) {
    box-shadow: inset 0 2px var(--primary);
  }
  :global([data-drop='after']) {
    box-shadow: inset 0 -2px var(--primary);
  }
</style>
