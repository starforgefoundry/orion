<script lang="ts" module>
  /** Height of one hour in the grid. */
  const HOUR_HEIGHT_REM = 3.5;
  const DAY_DIVIDER = 'border-l-2 border-l-foreground/25';
</script>

<script lang="ts">
  import { cn } from '$lib/frontend/cn';
  import { HOUR_FORMAT } from '$lib/frontend/format';
  import { formatPeriod } from '$lib/utils/hours';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import { DateTime } from 'luxon';
  import DayHeader from './DayHeader.svelte';
  import { CLOSED_PATTERN, type AxisPosition } from './shift-layout';
  import type { ShiftSchedule } from './shift-schedule.svelte';
  import ShiftBar from './ShiftBar.svelte';

  interface Props {
    schedule: ShiftSchedule;
  }

  let { schedule }: Props = $props();

  const gridHeight = $derived(`${schedule.hourMarks.length * HOUR_HEIGHT_REM}rem`);

  function vertical(position: AxisPosition) {
    return `top: ${position.offset}%; height: ${position.size}%;`;
  }

  function laneLeft(lane: number, laneCount: number) {
    return `left: ${(lane / laneCount) * 100}%; width: ${100 / laneCount}%;`;
  }

  function slotLineOffset(index: number) {
    return `${(index / schedule.slotCount) * 100}%`;
  }
</script>

<div class="overflow-x-auto rounded-lg border">
  <div class="grid min-w-4xl grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
    <div class="border-b bg-muted/40"></div>
    {#each schedule.days as day (day.date)}
      <DayHeader {schedule} {day} class="{DAY_DIVIDER} border-b bg-muted/40" />
    {/each}

    <div class="relative" style:height={gridHeight}>
      {#each schedule.hourMarks as hour, index (hour)}
        <span
          class="absolute right-2 pt-0.5 text-xs font-medium text-muted-foreground"
          style:top={slotLineOffset(index * 2)}
        >
          {DateTime.fromObject({ hour }).toFormat(HOUR_FORMAT)}
        </span>
      {/each}
    </div>

    {#each schedule.days as day (day.date)}
      <div
        class="relative {DAY_DIVIDER}"
        style:height={gridHeight}
        style:background-image={CLOSED_PATTERN}
      >
        {#each day.openBlocks as block, index (index)}
          <div class="absolute inset-x-0 bg-background" style={vertical(block)}></div>
        {/each}

        {#each { length: schedule.slotCount - 1 } as _, index (index)}
          <div
            class={cn(
              'pointer-events-none absolute inset-x-0 border-t',
              index % 2 === 0 ? 'border-border/40' : 'border-border',
            )}
            style:top={slotLineOffset(index + 1)}
          ></div>
        {/each}
        {#each { length: day.laneCount - 1 } as _, index (index)}
          <div
            class="pointer-events-none absolute inset-y-0 border-l border-dashed border-border/60"
            style:left="{((index + 1) / day.laneCount) * 100}%"
          ></div>
        {/each}

        {#each day.noStaffBlocks as block (block.period.start)}
          <button
            type="button"
            class="absolute inset-x-0 p-0.5"
            style={vertical(block)}
            title="No staff {formatPeriod(block.period)}"
            onclick={() => schedule.addShift(day.date, block.period)}
          >
            <span
              class="flex size-full items-center justify-center rounded-md border border-dashed border-destructive/70 bg-destructive/10 text-xs font-medium text-destructive transition-colors hover:bg-destructive/20"
            >
              No staff
            </span>
          </button>
        {/each}

        {#each day.openSlots as slot (`${slot.lane}-${slot.period.start}`)}
          <button
            type="button"
            class="absolute p-0.5"
            style="{vertical(slot)} {laneLeft(slot.lane, day.laneCount)}"
            title="Open slot {formatPeriod(slot.period)}"
            onclick={() => schedule.addShift(day.date, slot.period)}
          >
            <span
              class="flex size-full items-center justify-center rounded-md border border-dashed border-muted-foreground/40 text-muted-foreground transition-colors hover:bg-muted"
            >
              <PlusIcon class="size-3.5" />
            </span>
          </button>
        {/each}

        {#each day.shiftBlocks as block (block.item.id)}
          <button
            type="button"
            class="absolute p-0.5"
            style="{vertical(block)} {laneLeft(block.lane, day.laneCount)}"
            title="{schedule.staffName(block.item.staffEmail)}, {formatPeriod(block.item.period)}"
            onclick={() => schedule.editShift(block.item)}
          >
            <ShiftBar {schedule} shift={block.item} isClosedDay={day.isClosed} />
          </button>
        {/each}
      </div>
    {/each}
  </div>
</div>
