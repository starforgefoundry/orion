<script lang="ts">
  import { cn } from '$lib/frontend/cn';
  import { formatPeriodShort } from '$lib/utils/hours';
  import type { DatedShift } from '$lib/utils/shifts';
  import type { ShiftSchedule } from './shift-schedule.svelte';
  import { readableTextColor } from './staff-color';

  interface Props {
    schedule: ShiftSchedule;
    shift: DatedShift;
    isClosedDay: boolean;
  }

  let { schedule, shift, isClosedDay }: Props = $props();

  const color = $derived(schedule.staffColor(shift.staffEmail) ?? 'var(--muted)');
</script>

<span
  class={cn(
    'flex size-full flex-col items-start overflow-hidden rounded-md px-1.5 py-1 text-left text-xs transition-[filter] hover:brightness-110',
    isClosedDay && 'opacity-60 outline-2 -outline-offset-2 outline-warning outline-dashed',
  )}
  style:background-color={color}
  style:color={readableTextColor(color)}
>
  <span class="max-w-full truncate font-semibold">{schedule.staffName(shift.staffEmail)}</span>
  <span class="leading-tight opacity-80">{formatPeriodShort(shift.period)}</span>
  {#if shift.changeId}
    <span
      class="mt-0.5 rounded-sm bg-black/20 px-1 text-[0.6rem] leading-4 font-semibold tracking-wide uppercase"
      title="Only this date"
    >
      Once
    </span>
  {/if}
</span>
