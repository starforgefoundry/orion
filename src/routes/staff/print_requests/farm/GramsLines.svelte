<script lang="ts">
  import { materialLabel } from '$lib/utils/print-materials';
  import ColorDot from './ColorDot.svelte';
  import type { GramsEditor } from './grams-editor.svelte';
  import GramsInput from './GramsInput.svelte';

  let { editor }: { editor: GramsEditor } = $props();
</script>

<ul class="flex flex-col gap-2 text-sm" aria-label="Printed grams">
  {#each editor.lines as line (line.filamentIndex)}
    {@const name = materialLabel(line.material)}
    <li class="flex items-center gap-2">
      <ColorDot colorHex={line.material.colorHex} />{name}
      <GramsInput label="{name} grams" bind:milligrams={line.milligrams} class="ml-auto" />
    </li>
  {/each}
</ul>
