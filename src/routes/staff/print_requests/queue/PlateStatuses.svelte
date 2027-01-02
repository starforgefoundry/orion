<script lang="ts">
  import type { RequestPlateSummary } from '$lib/remotes/dtos/print-farm.dto';
  import { PLATE_DISPLAY, TONE_TEXT } from '../farm/farm-display';

  let { summary }: { summary: RequestPlateSummary } = $props();
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
  {#each summary.statuses as { status, count } (status)}
    {@const { icon: Icon, tone, label } = PLATE_DISPLAY[status]}
    <span class={['inline-flex items-center gap-1 whitespace-nowrap', TONE_TEXT[tone]]}
      ><Icon class="size-3.5" />{count} {label.toLowerCase()}</span
    >
  {/each}
</div>
