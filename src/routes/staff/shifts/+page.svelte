<script lang="ts">
  import * as Alert from '$lib/components/ui/alert';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import PageHeader from '$lib/frontend/components/PageHeader.svelte';
  import { modalManager } from '$lib/frontend/modal-manager.svelte';
  import CalendarRangeIcon from '@lucide/svelte/icons/calendar-range';
  import CalendarSyncIcon from '@lucide/svelte/icons/calendar-sync';
  import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
  import InfoIcon from '@lucide/svelte/icons/info';
  import PaletteIcon from '@lucide/svelte/icons/palette';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import CalendarLinksModal from './CalendarLinksModal.svelte';
  import { ShiftSchedule } from './shift-schedule.svelte';
  import ShiftColumnsView from './ShiftColumnsView.svelte';

  const schedule = new ShiftSchedule();
</script>

<PageHeader title="Staff Shifts">
  {#snippet actions()}
    <IconButton
      icon={CalendarSyncIcon}
      variant="outline"
      size="icon"
      aria-label="Add to Google Calendar"
      onclick={() => modalManager.show(CalendarLinksModal, {})}
    />
    <IconButton
      icon={PaletteIcon}
      variant="outline"
      size="icon"
      aria-label="Staff colors"
      onclick={() => schedule.openStaffColors()}
    />
    <Button variant="outline" onclick={() => schedule.openSemesters()}>
      <CalendarRangeIcon />
      Semesters
    </Button>
    <Button onclick={() => schedule.addShift()}>
      <PlusIcon />
      Add Shift
    </Button>
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-3">
  <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
    <div class="flex min-w-0 items-baseline gap-2 text-sm">
      {#if schedule.semester}
        <span class="font-semibold">{schedule.semester.name}</span>
        <span class="truncate text-muted-foreground">{schedule.semesterLabel}</span>
      {/if}
    </div>
    <div class="flex items-center gap-2">
      <IconButton
        icon={ChevronLeftIcon}
        aria-label="Previous week"
        onclick={() => schedule.previousWeek()}
      />
      <h2 class="w-48 text-center text-sm font-semibold">{schedule.weekLabel}</h2>
      <IconButton
        icon={ChevronRightIcon}
        aria-label="Next week"
        onclick={() => schedule.nextWeek()}
      />
      <Button variant="ghost" size="sm" onclick={() => schedule.thisWeek()}>Today</Button>
    </div>
    <div></div>
  </div>

  {#if schedule.isLoaded && !schedule.semester}
    <Alert.Root>
      <InfoIcon />
      <Alert.Title>No semester this week</Alert.Title>
      <Alert.Description>
        Weekly shifts only repeat during a semester. Add one-time shifts here, or add a semester.
      </Alert.Description>
      <Alert.Action>
        <Button variant="outline" size="sm" onclick={() => schedule.openSemesters()}>
          Semesters
        </Button>
      </Alert.Action>
    </Alert.Root>
  {/if}

  {#if schedule.isLoaded}
    <ShiftColumnsView {schedule} />
  {:else}
    <div class="flex justify-center py-8"><Spinner class="size-6" /></div>
  {/if}
</div>
