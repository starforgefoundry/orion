<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import type { HoursPeriod } from '$lib/utils/hours';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import XIcon from '@lucide/svelte/icons/x';

  interface Props {
    periods: HoursPeriod[];
    label: string;
    onAdd: () => void;
    onRemove: (index: number) => void;
  }

  let { periods, label, onAdd, onRemove }: Props = $props();
</script>

<div class="flex flex-col gap-2">
  {#each periods as period, index (index)}
    <div class="flex items-center gap-2">
      <TextInput type="time" class="w-32" aria-label="{label} opens" bind:value={period.start} />
      <span class="text-sm text-muted-foreground">to</span>
      <TextInput type="time" class="w-32" aria-label="{label} closes" bind:value={period.end} />
      {#if index === periods.length - 1}
        <IconButton icon={PlusIcon} aria-label="Add hours for {label}" onclick={onAdd} />
      {/if}
      {#if periods.length > 1}
        <IconButton icon={XIcon} aria-label="Remove these hours" onclick={() => onRemove(index)} />
      {/if}
    </div>
    {#if period.start >= period.end}
      <p class="text-xs text-destructive">The close time must be after the open time.</p>
    {/if}
  {:else}
    <Button variant="outline" size="sm" class="self-start" onclick={onAdd}>
      <PlusIcon />
      Add hours
    </Button>
  {/each}
</div>
