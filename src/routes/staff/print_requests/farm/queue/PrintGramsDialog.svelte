<script lang="ts">
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { UnownedPrint } from '$lib/remotes/dtos/print-farm.dto';
  import { setPrintGrams } from '$lib/remotes/endpoints/print-queue.remote';
  import ScaleIcon from '@lucide/svelte/icons/scale';
  import { untrack } from 'svelte';
  import { farmCommands } from '../farm-commands.svelte';
  import GramsInput from '../GramsInput.svelte';
  import MaterialSelect from '../MaterialSelect.svelte';

  type Props = ModalProps<boolean> & { print: UnownedPrint };

  let { print, onClose }: Props = $props();

  const used = untrack(() => print.used.at(0));
  let materialId = $state(used?.material.id ?? '');
  let milligrams = $state(used?.milligrams ?? 0);

  async function save() {
    const saved = await farmCommands.run(print.printId, () =>
      setPrintGrams({ printId: print.printId, materialId, milligrams }),
    );
    if (saved) onClose(true);
  }
</script>

<ModalForm
  title={print.name}
  icon={ScaleIcon}
  size="sm"
  onClose={() => onClose()}
  submitLabel="Save"
  canSubmit={!!materialId && milligrams > 0}
  submitting={farmCommands.isBusy(print.printId)}
  onSubmit={save}
>
  <FormField label="Filament"><MaterialSelect bind:value={materialId} /></FormField>
  <FormField label="Used"
    ><GramsInput label="Used grams" bind:milligrams class="w-full" /></FormField
  >
</ModalForm>
