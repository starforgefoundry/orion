<script lang="ts">
  import * as Alert from '$lib/components/ui/alert';
  import { Button } from '$lib/components/ui/button';
  import { errorDescription } from '$lib/frontend/form-submit';
  import { pollQuery } from '$lib/frontend/poll-query.svelte';
  import type { FailedResult } from '$lib/remotes/dtos/print-farm.dto';
  import { applyResultAgain, getFailedResults } from '$lib/remotes/endpoints/farm.remote';
  import { getPlateQueue } from '$lib/remotes/endpoints/print-queue.remote';
  import AlertIcon from '@lucide/svelte/icons/triangle-alert';
  import PowerIcon from '@lucide/svelte/icons/power';
  import ServerOffIcon from '@lucide/svelte/icons/server-off';
  import { toast } from 'svelte-sonner';
  import { formatMoment } from './farm-display';
  import type { Farm } from './farm.svelte';

  let { farm }: { farm: Farm } = $props();

  const results = $derived(getFailedResults());
  let applying = $state<number>();

  pollQuery(() => results);

  async function applyAgain({ outboxId, jobName }: FailedResult) {
    applying = outboxId;
    try {
      await applyResultAgain(outboxId).updates(getFailedResults(), getPlateQueue());
      toast.success(`${jobName} · Applied`);
    } catch (error) {
      toast.error('The result failed again', { description: errorDescription(error) });
    } finally {
      applying = undefined;
    }
  }
</script>

{#if !farm.online}
  <Alert.Root
    variant="destructive"
    class="mb-4 flex min-h-[50px] items-center gap-2.5 border-destructive/40 bg-destructive/10 py-2"
  >
    <ServerOffIcon class="translate-y-0!" />
    <Alert.Title class="flex-1 text-red-700 dark:text-red-300">Farm offline</Alert.Title>
  </Alert.Root>
{:else if farm.dispatch && !farm.dispatch.on}
  <Alert.Root variant="warning" class="mb-4 flex items-center gap-2.5 py-2">
    <PowerIcon class="translate-y-0!" />
    <div class="flex flex-1 flex-wrap items-center justify-between gap-x-3">
      <Alert.Title class="text-amber-800 dark:text-amber-300">Automatic starts are off</Alert.Title>
      <span class="text-xs text-muted-foreground"
        >{farm.dispatch.actor} · {formatMoment(farm.dispatch.changedDate)}</span
      >
    </div>
    <Button size="sm" variant="outline" class="text-foreground" href="/staff/settings?section=farm"
      >Settings</Button
    >
  </Alert.Root>
{/if}
{#each results.current ?? [] as result (result.outboxId)}
  <Alert.Root variant="destructive" class="mb-4 flex items-center gap-2.5 py-2">
    <AlertIcon class="translate-y-0!" />
    <div class="min-w-0 flex-1">
      <Alert.Title class="text-red-700 dark:text-red-300"
        >Result not applied · {result.jobName} · {result.printerName}</Alert.Title
      >
      <p class="truncate text-xs text-muted-foreground" title={result.error}>
        {formatMoment(result.createdDate)} · {result.error}
      </p>
    </div>
    <Button
      size="sm"
      variant="outline"
      class="text-foreground"
      disabled={applying === result.outboxId}
      onclick={() => applyAgain(result)}>Apply again</Button
    >
  </Alert.Root>
{/each}
