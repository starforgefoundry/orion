<script lang="ts" module>
  import { HOURS_AREA, type HoursArea } from '$lib/utils/hours';
  import CarIcon from '@lucide/svelte/icons/car';
  import ConciergeBellIcon from '@lucide/svelte/icons/concierge-bell';
  import GraduationCapIcon from '@lucide/svelte/icons/graduation-cap';
  import PrinterIcon from '@lucide/svelte/icons/printer-3d';
  import type { Component } from 'svelte';

  const AREA_COLUMNS: { area: HoursArea; label: string; icon: Component }[] = [
    { area: HOURS_AREA.PRINT_REQUESTS, label: 'Prints', icon: PrinterIcon },
    { area: HOURS_AREA.CLASSES, label: 'Classes', icon: GraduationCapIcon },
    { area: HOURS_AREA.CAR_BAY, label: 'Car Bay', icon: CarIcon },
    { area: HOURS_AREA.SERVICE_REQUESTS, label: 'Services', icon: ConciergeBellIcon },
  ];
</script>

<script lang="ts">
  import * as Table from '$lib/components/ui/table';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import { cn } from '$lib/frontend/cn';
  import { formatPeriods, HOURS_AREA_NAMES, type HoursException } from '$lib/utils/hours';
  import CheckIcon from '@lucide/svelte/icons/check';
  import PencilIcon from '@lucide/svelte/icons/pencil';
  import Trash2Icon from '@lucide/svelte/icons/trash-2';
  import XIcon from '@lucide/svelte/icons/x';

  interface Props {
    exceptions: HoursException[];
    formatRange: (startDate: string, endDate: string) => string;
    onEdit: (exception: HoursException) => void;
    onDelete: (exception: HoursException) => void;
  }

  let { exceptions, formatRange, onEdit, onDelete }: Props = $props();
</script>

<Table.Root>
  <Table.Header>
    <Table.Row>
      <Table.Head>Holiday</Table.Head>
      <Table.Head>Hours</Table.Head>
      {#each AREA_COLUMNS as column (column.area)}
        <Table.Head class="w-16 text-center">
          <span class="flex flex-col items-center gap-0.5 py-1 text-xs leading-none">
            <column.icon class="size-4" />
            {column.label}
          </span>
        </Table.Head>
      {/each}
      <Table.Head class="w-20"><span class="sr-only">Actions</span></Table.Head>
    </Table.Row>
  </Table.Header>
  <Table.Body>
    {#each exceptions as exception (exception.id)}
      <Table.Row>
        <Table.Cell>
          <div class="flex flex-col">
            <span class="font-medium">{exception.name}</span>
            <span class="text-xs text-muted-foreground">
              {formatRange(exception.startDate, exception.endDate)}
            </span>
          </div>
        </Table.Cell>
        <Table.Cell class={cn(exception.periods.length === 0 && 'text-muted-foreground')}>
          {formatPeriods(exception.periods)}
        </Table.Cell>
        {#each AREA_COLUMNS as column (column.area)}
          {@const isClosed = exception.closedAreas.includes(column.area)}
          <Table.Cell class="text-center">
            <span
              class={cn(
                'inline-grid size-6 place-items-center rounded-full',
                isClosed ? 'bg-destructive/15 text-destructive' : 'bg-success/15 text-success',
              )}
              title="{HOURS_AREA_NAMES[column.area]} {isClosed ? 'closed' : 'open'}"
            >
              {#if isClosed}<XIcon class="size-3.5" />{:else}<CheckIcon class="size-3.5" />{/if}
            </span>
          </Table.Cell>
        {/each}
        <Table.Cell class="text-right">
          <IconButton
            icon={PencilIcon}
            aria-label="Edit {exception.name}"
            onclick={() => onEdit(exception)}
          />
          <IconButton
            icon={Trash2Icon}
            aria-label="Remove {exception.name}"
            onclick={() => onDelete(exception)}
          />
        </Table.Cell>
      </Table.Row>
    {/each}
  </Table.Body>
</Table.Root>
