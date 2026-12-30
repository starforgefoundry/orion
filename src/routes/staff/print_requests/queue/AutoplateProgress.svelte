<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Skeleton } from '$lib/components/ui/skeleton';
  import { Spinner } from '$lib/components/ui/spinner';
  import { cn } from '$lib/frontend/cn';
  import { formatElapsed } from '$lib/frontend/format';
  import { AUTOPLATE_STAGE, AUTOPLATE_STAGE_LABELS } from '$lib/utils/autoplate';
  import CircleIcon from '@lucide/svelte/icons/circle';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import type { AutoplateResult, RequestDetail } from './request-detail.svelte';

  const STAGES = Object.values(AUTOPLATE_STAGE);
  const CLOCK_INTERVAL_MS = 1000;

  type Props = { detail: RequestDetail; job: AutoplateResult };

  let { detail, job }: Props = $props();
  let now = $state(Date.now());
  const currentStage = $derived(STAGES.indexOf(job.stage));

  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), CLOCK_INTERVAL_MS);
    return () => clearInterval(timer);
  });
</script>

<div class="flex flex-col gap-3">
  <ol class="grid grid-cols-3 gap-1.5">
    {#each STAGES as stage, index (stage)}
      {@const isDone = index < currentStage}
      {@const isCurrent = index === currentStage}
      <li class="flex flex-col gap-2" aria-current={isCurrent ? 'step' : undefined}>
        <span
          class={cn(
            'h-1.5 rounded-full bg-muted',
            isDone && 'bg-success',
            isCurrent && 'animate-pulse bg-primary',
          )}
        ></span>
        <span
          class={cn(
            'flex items-center gap-1.5 text-xs text-muted-foreground lg:text-sm',
            isCurrent && 'font-medium text-foreground',
          )}
        >
          {#if isDone}
            <CircleCheckIcon class="size-4 shrink-0 text-success" />
          {:else if isCurrent}
            <Spinner class="shrink-0 text-primary" />
          {:else}
            <CircleIcon class="size-4 shrink-0" />
          {/if}
          {AUTOPLATE_STAGE_LABELS[stage]}
        </span>
      </li>
    {/each}
  </ol>

  <div class="flex flex-col gap-1">
    <div class="flex items-center justify-between">
      <p class="text-sm text-muted-foreground tabular-nums">
        <span role="timer" aria-label="Elapsed time">{formatElapsed(now - job.startedAt)}</span>
        · {detail.request?.files.length}
        {detail.request?.files.length === 1 ? 'file' : 'files'} · {detail.partCount}
        {detail.partCount === 1 ? 'part' : 'parts'}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={detail.cancelingAutoplate}
        onclick={() => detail.cancelAutoplate()}
      >
        Cancel
      </Button>
    </div>
    <div class="grid grid-cols-2 gap-1.5 lg:grid-cols-3" aria-hidden="true">
      <Skeleton class="h-[6.625rem]" />
      <Skeleton class="h-[6.625rem]" />
      <Skeleton class="h-[6.625rem] max-lg:hidden" />
    </div>
  </div>
</div>
