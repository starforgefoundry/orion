<script lang="ts">
  import type { StatusDisplay } from '$lib/frontend/components/StatusBadge.svelte';
  import StatusIndicator from '../queue/StatusIndicator.svelte';
  import { TONE_TEXT } from './farm-display';

  let { display }: { display: StatusDisplay } = $props();
</script>

<StatusIndicator {display} class={TONE_TEXT[display.tone]} />
