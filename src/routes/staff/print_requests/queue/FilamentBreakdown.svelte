<script lang="ts">
  import type { FilamentCost, FilamentCostGroup } from '$lib/remotes/dtos/print-farm.dto';
  import { formatCents } from '$lib/utils/billing';
  import { materialLabel } from '$lib/utils/print-materials';
  import { formatGrams } from '../farm/farm-display';
  import Breakdown from './Breakdown.svelte';
  import BreakdownLine from './BreakdownLine.svelte';

  let { cost }: { cost: FilamentCost } = $props();

  const GROUPS: { id: FilamentCostGroup; label: string }[] = [
    { id: 'plates', label: 'Plates' },
    { id: 'failed', label: 'Failed' },
    { id: 'stopped', label: 'Stopped' },
  ];

  const lines = $derived(
    GROUPS.flatMap(({ id, label }) =>
      cost.lines.filter(({ group }) => group === id).map((line) => ({ ...line, label })),
    ),
  );
</script>

<Breakdown label="Filament cost" total={cost.totalCents}>
  {#each lines as { label, group, material, milligrams, cents } (`${group} ${material.id}`)}
    <BreakdownLine
      name={label}
      amount={formatCents(cents)}
      detail="{materialLabel(material)} · {formatGrams(milligrams)}"
    />
  {/each}
</Breakdown>
