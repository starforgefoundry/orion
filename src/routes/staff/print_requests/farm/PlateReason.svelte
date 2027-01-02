<script lang="ts">
  import type { FarmJobView } from '$lib/remotes/dtos/print-farm.dto';
  import AlertIcon from '@lucide/svelte/icons/triangle-alert';
  import { reasonText } from './farm-display';

  let { job }: { job: FarmJobView } = $props();

  const reason = $derived(reasonText(job));
</script>

{#if reason}
  <p class="flex items-center gap-1 text-xs text-amber-800 dark:text-amber-300">
    <AlertIcon class="size-3 shrink-0" />{reason}
  </p>
{/if}
