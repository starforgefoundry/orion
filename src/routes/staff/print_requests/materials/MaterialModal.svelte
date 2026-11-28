<script lang="ts">
  import * as InputGroup from '$lib/components/ui/input-group';
  import { Spinner } from '$lib/components/ui/spinner';
  import { Switch } from '$lib/components/ui/switch';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import OptionSelect, {
    type SelectOption,
  } from '$lib/frontend/components/form/OptionSelect.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { materialLabel, TAG_ID_LENGTH } from '$lib/utils/print-materials';
  import type { PrintMaterial } from '$lib/server/db/schema';
  import DicesIcon from '@lucide/svelte/icons/dices';
  import SpoolIcon from '@lucide/svelte/icons/spool';
  import { untrack } from 'svelte';
  import { MaterialEditor } from './material-editor.svelte';

  type Props = ModalProps & {
    material?: PrintMaterial;
  };

  const PLACEHOLDER = 'Select';

  let { material, onClose }: Props = $props();

  // Edits a copy taken when the modal opens so list refreshes don't reset the form.
  const editor = new MaterialEditor(untrack(() => material));

  async function save() {
    if (await editor.save()) onClose();
  }

  function toOptions(values: string[]): SelectOption[] {
    return values.map((value) => ({ value, label: value }));
  }
</script>

{#snippet swatch(hex: string | null)}
  {#if hex}
    <span class="size-3.5 shrink-0 rounded-full border" style={`background-color: ${hex}`}></span>
  {/if}
{/snippet}

<ModalForm
  title={material ? materialLabel(material) : 'New Print Material'}
  icon={SpoolIcon}
  {onClose}
  submitLabel={editor.isNew ? 'Create Material' : 'Save Changes'}
  canSubmit={editor.canSave}
  submitting={editor.saving}
  onSubmit={save}
>
  {#if editor.loading}
    <div class="flex justify-center py-4"><Spinner class="size-6" /></div>
  {:else if editor.error}
    <p class="text-sm text-destructive">
      Could not load filaments from Bambuddy: {editor.error.message}
    </p>
  {:else}
    <div class="grid gap-4 sm:grid-cols-3">
      <FormField label="Vendor" required>
        <OptionSelect
          options={toOptions(editor.vendorOptions)}
          value={editor.vendor ?? ''}
          onValueChange={(value) => editor.selectVendor(value)}
          placeholder={PLACEHOLDER}
        />
      </FormField>

      <FormField label="Type" required>
        <OptionSelect
          options={toOptions(editor.materialOptions)}
          value={editor.materialType ?? ''}
          onValueChange={(value) => editor.selectMaterial(value)}
          disabled={!editor.vendor}
          placeholder={PLACEHOLDER}
        />
      </FormField>

      <FormField label="Color" required>
        <OptionSelect
          options={toOptions(editor.colors.map((color) => color.name))}
          value={editor.colorName ?? ''}
          onValueChange={(value) => editor.selectColor(value)}
          placeholder={PLACEHOLDER}
          disabled={!editor.materialType}
        >
          {#snippet item(option)}
            {@render swatch(
              editor.colors.find((color) => color.name === option.value)?.hex ?? null,
            )}
            <span class="truncate">{option.label}</span>
          {/snippet}
        </OptionSelect>
      </FormField>
    </div>
  {/if}

  <FormField
    label="Tag ID"
    for="material-tag-id"
    description="The {TAG_ID_LENGTH}-character code printed on the spool label."
    error={editor.tagValid ? undefined : `Must be exactly ${TAG_ID_LENGTH} characters`}
  >
    <InputGroup.Root class="sm:max-w-48">
      <InputGroup.Input
        id="material-tag-id"
        bind:value={editor.tagId}
        maxlength={TAG_ID_LENGTH}
        autocapitalize="characters"
        autocomplete="off"
        placeholder="Not set"
        class="font-mono uppercase"
      />
      <InputGroup.Addon align="inline-end">
        <InputGroup.Button
          size="icon-xs"
          title="Random tag ID"
          aria-label="Random tag ID"
          onclick={() => editor.randomizeTag()}
        >
          <DicesIcon />
        </InputGroup.Button>
      </InputGroup.Addon>
    </InputGroup.Root>
  </FormField>

  <label class="flex items-center justify-between gap-4 rounded-lg border p-3">
    <span>
      <span class="block text-sm font-medium">Available</span>
      <span class="block text-sm text-muted-foreground">
        Customers can pick this material on the print request form.
      </span>
    </span>
    <Switch bind:checked={editor.available} />
  </label>
</ModalForm>
