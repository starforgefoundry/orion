<script lang="ts" module>
  type Connected = { connected: true };
  type Disconnected = { connected: false; reason: string };
</script>

<script lang="ts" generics="Status extends Connected | Disconnected">
  import { Spinner } from '$lib/components/ui/spinner';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import type { Snippet } from 'svelte';

  type Props = {
    name: string;
    query: { current: Status | undefined; loading: boolean; error?: unknown };
    children: Snippet<[Extract<Status, Connected>]>;
  };

  const { name, query, children }: Props = $props();
</script>

<div class="flex items-center gap-2 rounded-md bg-muted/50 p-3 text-sm">
  {#if query.loading}
    <Spinner />
    <span class="text-muted-foreground">Checking {name} connection…</span>
  {:else if query.error || !query.current}
    <CircleAlertIcon class="size-5 shrink-0 text-destructive" />
    <span class="text-destructive">Could not check the {name} connection.</span>
  {:else if query.current.connected}
    <CircleCheckIcon class="size-5 shrink-0 text-success" />
    <div class="min-w-0">
      <p class="font-medium">{name} connected</p>
      <p class="text-xs text-muted-foreground">
        {@render children(query.current as Extract<Status, Connected>)}
      </p>
    </div>
  {:else}
    <CircleAlertIcon class="size-5 shrink-0 text-warning" />
    <div class="min-w-0">
      <p class="font-medium">{name} not connected</p>
      <p class="text-xs text-muted-foreground">{query.current.reason}</p>
    </div>
  {/if}
</div>
