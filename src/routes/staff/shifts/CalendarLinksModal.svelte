<script lang="ts" module>
  type CalendarKey = 'mine' | 'staff' | 'hours';

  const COPIED_RESET_MS = 2000;

  const CALENDARS: { key: CalendarKey; title: string; description: string }[] = [
    {
      key: 'mine',
      title: 'My Starforge Schedule',
      description: 'Your shifts and the classes you teach.',
    },
    { key: 'staff', title: 'Staff Schedule', description: 'All staff shifts, for the whole team.' },
    {
      key: 'hours',
      title: 'Starforge Hours',
      description: 'The open hours and holidays. Anyone can add this one.',
    },
  ];
</script>

<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { getCalendarLinks } from '$lib/remotes/endpoints/shift.remote';
  import CalendarSyncIcon from '@lucide/svelte/icons/calendar-sync';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';

  let { onClose }: ModalProps = $props();

  const links = getCalendarLinks();
  let copiedKey = $state<CalendarKey | null>(null);

  async function copy(key: CalendarKey, url: string) {
    await navigator.clipboard.writeText(url);
    copiedKey = key;
    setTimeout(() => (copiedKey = null), COPIED_RESET_MS);
  }
</script>

<Modal title="Add to Google Calendar" icon={CalendarSyncIcon} {onClose} size="md">
  <QueryState query={links} label="calendar links">
    {#snippet children(urls)}
      {#if !urls.mine && !urls.staff && !urls.hours}
        <p class="text-sm text-destructive">
          Google Calendar is not set up. Ask an administrator to set up the service account.
        </p>
      {:else}
        <ul class="flex flex-col divide-y">
          {#each CALENDARS as calendar (calendar.key)}
            {@const url = urls[calendar.key]}
            {#if url}
              <li class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div class="flex min-w-0 flex-1 flex-col">
                  <span class="text-sm font-medium">{calendar.title}</span>
                  <span class="text-sm text-muted-foreground">{calendar.description}</span>
                </div>
                <Button size="sm" variant="ghost" onclick={() => copy(calendar.key, url)}>
                  {#if copiedKey === calendar.key}<CheckIcon />{:else}<CopyIcon />{/if}
                  {copiedKey === calendar.key ? 'Copied' : 'Copy'}
                </Button>
                <Button size="sm" variant="outline" href={url} target="_blank" rel="noopener">
                  <ExternalLinkIcon />
                  Add
                </Button>
              </li>
            {/if}
          {/each}
        </ul>
      {/if}
    {/snippet}
  </QueryState>
</Modal>
