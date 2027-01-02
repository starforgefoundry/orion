<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import { Switch } from '$lib/components/ui/switch';
  import * as Table from '$lib/components/ui/table';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import PageHeader from '$lib/frontend/components/PageHeader.svelte';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import EllipsisVerticalIcon from '@lucide/svelte/icons/ellipsis-vertical';
  import PencilIcon from '@lucide/svelte/icons/pencil';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import PowerIcon from '@lucide/svelte/icons/power';
  import TrashIcon from '@lucide/svelte/icons/trash-2';
  import WrenchIcon from '@lucide/svelte/icons/wrench';
  import { maintain } from '../farm/printer-actions';
  import PrinterMarks from '../farm/PrinterMarks.svelte';
  import PrintButtons from './PrintButtons.svelte';
  import { PrinterList } from './printer-list.svelte';

  const list = new PrinterList();
  const dispatch = $derived(list.farm.current?.dispatch);
</script>

<PageHeader title="Printers">
  {#snippet actions()}
    <label class="flex cursor-pointer items-center gap-2 text-sm font-medium">
      <span class="max-sm:hidden">Automatic starts</span><span class="sm:hidden">Starts</span>
      <Switch
        disabled={!dispatch}
        bind:checked={() => dispatch?.on ?? false, (on) => list.setStarts(on)}
      />
    </label>
    <Button size="sm" disabled={!dispatch} onclick={() => list.add()}
      ><PlusIcon />Add Printer</Button
    >
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-6">
  <QueryState query={list.farm} label="printers">
    {#snippet children({ online, printers })}
      <div class="overflow-hidden rounded-lg border">
        <Table.Root>
          <Table.Header class="bg-muted/50">
            <Table.Row>
              <Table.Head>Name</Table.Head>
              <Table.Head class="hidden sm:table-cell">Model</Table.Head>
              <Table.Head>State</Table.Head>
              <Table.Head class="hidden sm:table-cell">Print button</Table.Head>
              <Table.Head class="w-12" />
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each printers as printer (printer.id)}
              <Table.Row>
                <Table.Cell class="font-medium">{printer.name}</Table.Cell>
                <Table.Cell class="hidden sm:table-cell">{printer.model}</Table.Cell>
                <Table.Cell>
                  {#if printer.mode === 'observe'}
                    <span class="text-muted-foreground">Not controlled</span>
                  {:else}
                    <div class="flex items-center gap-2"><PrinterMarks {printer} /></div>
                  {/if}
                </Table.Cell>
                <Table.Cell class="hidden font-mono text-xs sm:table-cell"
                  >{list.buttonOf(printer) ?? '—'}</Table.Cell
                >
                <Table.Cell>
                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger>
                      {#snippet child({ props })}
                        <IconButton
                          {...props}
                          icon={EllipsisVerticalIcon}
                          aria-label="Options for {printer.name}"
                          size="icon"
                          tooltip={false}
                        />
                      {/snippet}
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Content align="end" class="w-48">
                      <DropdownMenu.Item onSelect={() => list.edit(printer)}
                        ><PencilIcon />Edit</DropdownMenu.Item
                      >
                      {#if printer.mode === 'control'}
                        <DropdownMenu.Item onSelect={() => maintain(printer, true)}
                          ><WrenchIcon />Start maintenance</DropdownMenu.Item
                        >
                      {:else}
                        <DropdownMenu.Item onSelect={() => maintain(printer, false)}
                          ><PowerIcon />{printer.mode === 'observe'
                            ? 'Take control'
                            : 'End maintenance'}</DropdownMenu.Item
                        >
                      {/if}
                      <DropdownMenu.Separator />
                      <DropdownMenu.Item variant="destructive" onSelect={() => list.remove(printer)}
                        ><TrashIcon />Remove</DropdownMenu.Item
                      >
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                </Table.Cell>
              </Table.Row>
            {:else}
              <Table.Row>
                <Table.Cell colspan={5} class="h-24 text-center text-muted-foreground"
                  >{online ? 'No printers' : 'Farm offline'}</Table.Cell
                >
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>
    {/snippet}
  </QueryState>
  <PrintButtons />
</div>
