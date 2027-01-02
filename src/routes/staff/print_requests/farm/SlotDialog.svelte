<script lang="ts">
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { PrinterSlotView, PrinterView } from '$lib/remotes/dtos/print-farm.dto';
  import { assignSlot } from '$lib/remotes/endpoints/farm.remote';
  import { getPlateQueue } from '$lib/remotes/endpoints/print-queue.remote';
  import SpoolIcon from '@lucide/svelte/icons/spool';
  import { untrack } from 'svelte';
  import ColorDot from './ColorDot.svelte';
  import { slotLabel } from './ams-slots';
  import { farmCommands } from './farm-commands.svelte';
  import { acceptsCommands } from './farm.svelte';
  import MaterialSelect from './MaterialSelect.svelte';

  type Props = ModalProps & { printer: PrinterView; slot: PrinterSlotView };

  let { printer, slot, onClose }: Props = $props();

  let materialId = $state(untrack(() => slot.material?.id ?? ''));

  async function save() {
    const assignment = { printerId: printer.id, slot: slot.slot, materialId };
    const saved = await farmCommands.run(printer.id, () =>
      assignSlot(assignment).updates(getPlateQueue()),
    );
    if (saved) onClose();
  }
</script>

<ModalForm
  title="{printer.name} · {slotLabel(slot)}"
  icon={SpoolIcon}
  size="sm"
  {onClose}
  submitLabel="Save"
  canSubmit={!!materialId && acceptsCommands(printer)}
  submitting={farmCommands.isBusy(printer.id)}
  onSubmit={save}
>
  <div class="flex items-center justify-between text-sm">
    <span>Printer reports</span>
    <span class="flex items-center gap-2">
      {#if slot.reported}
        <ColorDot colorHex={slot.reported.colorHex} />{slot.reported.type}
      {:else}
        Empty
      {/if}
    </span>
  </div>
  <FormField label="Material"><MaterialSelect bind:value={materialId} /></FormField>
</ModalForm>
