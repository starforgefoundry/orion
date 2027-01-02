<script lang="ts">
  import { formatCents } from '$lib/utils/billing';

  let { cents }: { cents: number } = $props();
</script>

<span class={['tabular-nums', cents < 0 && 'text-amber-800 dark:text-amber-300']}
  >{cents < 0 ? '−' : ''}{formatCents(Math.abs(cents))}</span
>
