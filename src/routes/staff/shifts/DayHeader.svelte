<script lang="ts">
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import { cn } from '$lib/frontend/cn';
  import { DATE_FORMAT } from '$lib/frontend/format';
  import { formatPeriods } from '$lib/utils/hours';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import { DateTime } from 'luxon';
  import type { ScheduleDay, ShiftSchedule } from './shift-schedule.svelte';

  interface Props {
    schedule: ShiftSchedule;
    day: ScheduleDay;
    class?: string;
  }

  let { schedule, day, class: className }: Props = $props();

  const date = $derived(DateTime.fromISO(day.date));
</script>

<div class={cn('flex items-start justify-between gap-1 px-2 py-1.5', className)}>
  <div class="flex min-w-0 flex-col">
    <span class={cn('text-sm font-medium', day.date === schedule.today && 'text-primary')}>
      {date.toFormat(DATE_FORMAT.SHORT_WEEKDAY)}
      {date.toFormat(DATE_FORMAT.MONTH_DAY)}
    </span>
    <span
      class={cn(
        'truncate text-xs text-muted-foreground',
        day.exception && 'font-medium text-warning',
      )}
    >
      {day.exception ? day.exception.name : formatPeriods(day.periods)}
    </span>
    {#if day.offStaff.length > 0}
      <span class="truncate text-xs text-muted-foreground">
        Off: <span class="line-through">{day.offStaff.join(', ')}</span>
      </span>
    {/if}
  </div>
  <IconButton
    icon={PlusIcon}
    size="icon-xs"
    aria-label="Add shift on {date.toFormat(DATE_FORMAT.MONTH_DAY)}"
    onclick={() => schedule.addShift(day.date)}
  />
</div>
