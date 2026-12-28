<script lang="ts">
  import { cn } from '$lib/frontend/cn';
  import FileBoxIcon from '@lucide/svelte/icons/file-box';

  let { url, class: className }: { url: string | null | undefined; class?: string } = $props();
</script>

{#if url}
  <img class={cn('size-12 shrink-0 object-contain', className)} src={url} alt="" />
{:else}
  <span
    class={cn(
      'grid size-12 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground',
      className,
    )}
  >
    <FileBoxIcon class="size-5" />
  </span>
{/if}
