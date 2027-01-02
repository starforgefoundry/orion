<script lang="ts">
  import OptionSelect from '$lib/frontend/components/form/OptionSelect.svelte';
  import { getPrintMaterials } from '$lib/remotes/endpoints/print-materials.remote';
  import { materialLabel } from '$lib/utils/print-materials';
  import ColorDot from './ColorDot.svelte';

  let { value = $bindable() }: { value: string } = $props();

  const materials = $derived(getPrintMaterials().current ?? []);
  const colors = $derived(new Map(materials.map(({ id, colorHex }) => [id, colorHex])));
</script>

<OptionSelect
  options={materials.map((material) => ({ value: material.id, label: materialLabel(material) }))}
  bind:value
  placeholder="Select"
>
  {#snippet item(option)}
    <ColorDot colorHex={colors.get(option.value)} />
    <span class="truncate">{option.label}</span>
  {/snippet}
</OptionSelect>
