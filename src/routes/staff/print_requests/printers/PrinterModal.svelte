<script lang="ts">
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import OptionSelect from '$lib/frontend/components/form/OptionSelect.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { PRINTER_MODELS } from '$lib/remotes/dtos/print-farm.dto';
  import PrinterIcon from '@lucide/svelte/icons/printer-3d';
  import { untrack } from 'svelte';
  import { PrinterEditor, type PrinterSubject } from './printer-editor.svelte';

  let { subject, onClose }: ModalProps & { subject?: PrinterSubject } = $props();

  const editor = new PrinterEditor(untrack(() => subject));

  async function save() {
    if (await editor.save()) onClose();
  }
</script>

<ModalForm
  title={subject?.connection.name ?? 'New Printer'}
  icon={PrinterIcon}
  {onClose}
  submitLabel={subject ? 'Save Changes' : 'Add Printer'}
  canSubmit={editor.canSave}
  submitting={editor.saving}
  onSubmit={save}
>
  <div class="grid grid-cols-[1fr_7rem] gap-4">
    <FormField label="Name" for="printer-name" required>
      <TextInput id="printer-name" maxlength={32} bind:value={editor.name} placeholder="P1S A" />
    </FormField>
    <FormField label="Model" required>
      <OptionSelect
        options={PRINTER_MODELS.map((model) => ({ value: model, label: model }))}
        disabled={!!subject}
        bind:value={editor.model}
      />
    </FormField>
  </div>
  <FormField label="IP address" for="printer-host" required>
    <TextInput id="printer-host" autocomplete="off" bind:value={editor.host} />
  </FormField>
  <FormField label="Serial number" for="printer-serial" required>
    <TextInput
      id="printer-serial"
      autocomplete="off"
      class="font-mono"
      bind:value={editor.serial}
    />
  </FormField>
  <FormField label="Access code" for="printer-code" required={!subject}>
    <TextInput
      id="printer-code"
      type="password"
      autocomplete="new-password"
      placeholder={subject ? 'No change' : undefined}
      bind:value={editor.accessCode}
    />
  </FormField>
</ModalForm>
