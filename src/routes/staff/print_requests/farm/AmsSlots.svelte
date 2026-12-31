<script lang="ts">
  import type { PrinterView } from '$lib/remotes/dtos/print-farm.dto';
  import { isExternal, needsMaterial, slotLabel, slotName, slotText } from './ams-slots';
  import ColorDot from './ColorDot.svelte';
  import { openSlot } from './open-dialogs';

  let { printer }: { printer: PrinterView } = $props();

  const slots = $derived(printer.slots.filter((slot) => !isExternal(slot)));
</script>

<div class="mx-3 grid grid-cols-4 gap-px overflow-hidden rounded-md border bg-border">
  {#each slots as slot (slot.slot)}
    {@const { name, type, colorHex } = slotText(slot)}
    <button
      type="button"
      class={[
        'flex flex-col bg-background px-2 py-1.5 text-left text-xs outline-none hover:bg-muted focus-visible:bg-muted',
        needsMaterial(slot) && 'text-amber-800 dark:text-amber-300',
      ]}
      aria-label="{printer.name} AMS {slotLabel(slot)} · {slotName(slot)}"
      onclick={() => openSlot(printer, slot)}
    >
      <span class="flex w-full min-w-0 items-center gap-1 font-medium">
        <ColorDot {colorHex} />{slotLabel(slot)}
        <span class="ml-auto truncate text-[10px] font-normal text-muted-foreground">{type}</span>
      </span>
      <span class="mt-0.5 w-full truncate">{name}</span>
    </button>
  {/each}
</div>
