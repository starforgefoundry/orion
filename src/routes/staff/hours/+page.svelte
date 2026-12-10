<script lang="ts">
  import * as Alert from '$lib/components/ui/alert';
  import { Button } from '$lib/components/ui/button';
  import PageHeader from '$lib/frontend/components/PageHeader.svelte';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import Section from '$lib/frontend/components/Section.svelte';
  import { cn } from '$lib/frontend/cn';
  import { DATE_FORMAT, TIME_FORMAT } from '$lib/frontend/format';
  import { formatPeriods } from '$lib/utils/hours';
  import CalendarOffIcon from '@lucide/svelte/icons/calendar-off';
  import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import { DateTime } from 'luxon';
  import ExceptionTable from './ExceptionTable.svelte';
  import { HoursPage } from './hours-page.svelte';
  import RegularHoursSection from './RegularHoursSection.svelte';

  const hours = new HoursPage();

  function formatDay(date: string) {
    return DateTime.fromISO(date).toFormat(
      DATE_FORMAT.SHORT_WEEKDAY + ', ' + DATE_FORMAT.MONTH_DAY,
    );
  }

  function formatRange(startDate: string, endDate: string) {
    return startDate === endDate
      ? formatDay(startDate)
      : `${formatDay(startDate)} – ${formatDay(endDate)}`;
  }

  function formatSyncedAt(syncedAt: string) {
    return DateTime.fromISO(syncedAt).toFormat(DATE_FORMAT.MONTH_DAY + ', ' + TIME_FORMAT);
  }
</script>

<PageHeader title="Hours" description="Square, Google Maps and Apple Maps show these hours.">
  {#snippet actions()}
    <Button onclick={() => hours.addException()}>
      <CalendarOffIcon />
      Add Holiday Hours
    </Button>
  {/snippet}
</PageHeader>

<div class="flex flex-col gap-4">
  {#if hours.needsAttentionCount > 0}
    <Alert.Root variant="warning">
      <TriangleAlertIcon />
      <Alert.Title>
        {hours.needsAttentionCount}
        {hours.needsAttentionCount === 1 ? 'booking is' : 'bookings are'} on closed days
      </Alert.Title>
      <Alert.Description>Contact these people, then cancel or reschedule.</Alert.Description>
      <Alert.Action>
        <Button variant="outline" size="sm" onclick={() => hours.showNeedsAttention()}>View</Button>
      </Alert.Action>
    </Alert.Root>
  {/if}

  <QueryState query={hours.hours} label="hours">
    {#snippet children(current)}
      <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="flex flex-col gap-4">
          <RegularHoursSection initial={current.weekly} />

          <Section title="Holidays and Special Hours">
            {#if hours.upcomingExceptions.length === 0}
              <p class="py-4 text-center text-sm text-muted-foreground">
                No upcoming holidays. The regular hours apply.
              </p>
            {:else}
              <ExceptionTable
                exceptions={hours.upcomingExceptions}
                {formatRange}
                onEdit={(exception) => hours.editException(exception)}
                onDelete={(exception) => hours.deleteException(exception)}
              />
            {/if}
          </Section>
        </div>

        <Section title="Next 7 Days">
          <ul class="flex flex-col gap-1">
            {#each hours.nextDays as day (day.date)}
              <li
                class={cn(
                  'flex flex-col rounded-md px-2 py-1.5 text-sm',
                  day.exception && 'bg-warning/10',
                )}
              >
                <span class="flex justify-between gap-2">
                  <span class="font-medium">{formatDay(day.date)}</span>
                  <span class={cn(day.periods.length === 0 && 'text-muted-foreground')}>
                    {formatPeriods(day.periods)}
                  </span>
                </span>
                {#if day.exception}
                  <span class="text-xs text-warning">{day.exception.name}</span>
                {/if}
              </li>
            {/each}
          </ul>
          <div class="mt-3 flex items-center justify-between gap-2 border-t pt-3">
            {#if hours.squareSync.current}
              {@const sync = hours.squareSync.current}
              <span
                class={cn(
                  'text-xs whitespace-nowrap text-muted-foreground',
                  !sync.ok && 'text-destructive',
                )}
              >
                {#if !sync.syncedAt}
                  Not synced yet
                {:else}
                  {sync.ok ? 'Last synced at' : 'Sync failed at'}
                  {formatSyncedAt(sync.syncedAt)}
                {/if}
              </span>
            {/if}
            <Button
              variant="outline"
              size="sm"
              disabled={hours.syncing}
              onclick={() => hours.syncNow()}
            >
              <RefreshCwIcon />
              Sync Now
            </Button>
          </div>
          {#if hours.squareSync.current && !hours.squareSync.current.ok}
            <p class="mt-2 text-xs text-destructive">{hours.squareSync.current.message}</p>
          {/if}
        </Section>
      </div>
    {/snippet}
  </QueryState>
</div>
