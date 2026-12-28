<script lang="ts">
  import { cn } from '$lib/frontend/cn';

  /** With no color, the dot is an empty slot. */
  let { colorHex, class: className }: { colorHex?: string; class?: string } = $props();
</script>

<span
  class={cn(
    'size-3.5 shrink-0 rounded-full border border-black/20 dark:border-white/30',
    !colorHex && 'border-dashed',
    className,
  )}
  style:background={colorHex}
></span>
