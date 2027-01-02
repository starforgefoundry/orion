<script lang="ts">
  import * as InputGroup from '$lib/components/ui/input-group';
  import { cn } from '$lib/frontend/cn';
  import { MILLIGRAMS_PER_GRAM } from '$lib/utils/print-farm';

  type Props = { label: string; milligrams: number; class?: string };

  let { label, milligrams = $bindable(), class: className }: Props = $props();
</script>

<InputGroup.Root class={cn('h-8 w-24 bg-background', className)}>
  <InputGroup.Input
    type="number"
    min={0}
    aria-label={label}
    class="text-right tabular-nums"
    value={Math.round(milligrams / MILLIGRAMS_PER_GRAM)}
    oninput={(event) =>
      (milligrams = Math.max(0, event.currentTarget.valueAsNumber || 0) * MILLIGRAMS_PER_GRAM)}
  />
  <InputGroup.Addon align="inline-end">g</InputGroup.Addon>
</InputGroup.Root>
