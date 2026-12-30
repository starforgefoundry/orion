<script lang="ts">
  import { cn } from '$lib/frontend/cn';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import Section from '$lib/frontend/components/Section.svelte';
  import { pollQuery } from '$lib/frontend/poll-query.svelte';
  import AutoplateProgress from './AutoplateProgress.svelte';
  import AutoplateProject from './AutoplateProject.svelte';
  import StatusIndicator from './StatusIndicator.svelte';
  import type { RequestDetail } from './request-detail.svelte';
  import { AUTOPLATE_STATUS_DISPLAY } from './utils';

  const POLL_INTERVAL_MS = 2000;
  const LIST_ITEM = '- ';

  type Props = { detail: RequestDetail };

  let { detail }: Props = $props();

  pollQuery(() => detail.autoplate, {
    intervalMs: POLL_INTERVAL_MS,
    isPaused: () => !detail.autoplateWorking,
  });
</script>

<Section>
  <QueryState query={detail.autoplate} label="Autoplate result">
    {#snippet children(job)}
      {#if job && detail.autoplateWorking}
        <AutoplateProgress {detail} {job} />
      {:else if job}
        <div class="flex flex-col gap-3">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 break-words">
              {#each job.summary.split('\n') as line, index (index)}
                <p class={cn(line.startsWith(LIST_ITEM) && 'pl-2.5 -indent-2.5')}>{line}</p>
              {/each}
            </div>
            <StatusIndicator display={AUTOPLATE_STATUS_DISPLAY[job.status]} />
          </div>
          {#each job.projects as project (project.name)}
            <AutoplateProject {project} />
          {/each}
        </div>
      {/if}
    {/snippet}
  </QueryState>
</Section>
