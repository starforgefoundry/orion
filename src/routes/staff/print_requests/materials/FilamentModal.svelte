<script lang="ts">
  import * as InputGroup from '$lib/components/ui/input-group';
  import { Switch } from '$lib/components/ui/switch';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import OptionSelect from '$lib/frontend/components/form/OptionSelect.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { materialLabel, TAG_ID_LENGTH } from '$lib/utils/print-materials';
  import DicesIcon from '@lucide/svelte/icons/dices';
  import SpoolIcon from '@lucide/svelte/icons/spool';
  import { untrack } from 'svelte';
  import { FilamentEditor, productName, type FilamentSubject } from './filament-editor.svelte';
  import ProductPrices from './ProductPrices.svelte';

  type Props = ModalProps & FilamentSubject;

  /** The filament types of the slicer. */
  const BASE_TYPES = ['PLA', 'PETG', 'PCTG', 'ABS', 'ASA', 'TPU', 'PC', 'PA', 'PVA', 'HIPS', 'PP'];

  let { material, product, onClose }: Props = $props();

  const editor = new FilamentEditor(untrack(() => ({ material, product })));
  const title = untrack(() => {
    if (product) return productName(product);
    return material ? materialLabel(material) : 'New Print Material';
  });

  async function save() {
    if (await editor.save()) onClose();
  }
</script>

<ModalForm
  {title}
  icon={SpoolIcon}
  {onClose}
  submitLabel={material || product ? 'Save Changes' : 'Create Material'}
  canSubmit={editor.canSave}
  submitting={editor.saving}
  onSubmit={save}
>
  {#if !product}
    <FormField label="Product" required>
      <OptionSelect
        options={editor.productOptions}
        noneLabel="New product"
        value={editor.productId}
        onValueChange={(productId) => editor.selectProduct(productId)}
      />
    </FormField>
    {#if !editor.productId}
      <div class="grid gap-4 sm:grid-cols-3">
        <FormField label="Vendor" for="product-vendor" required>
          <TextInput id="product-vendor" bind:value={editor.vendor} />
        </FormField>
        <FormField label="Name" for="product-name" required>
          <TextInput id="product-name" bind:value={editor.materialType} placeholder="PLA Matte" />
        </FormField>
        <FormField label="Type" required>
          <OptionSelect
            options={BASE_TYPES.map((type) => ({ value: type, label: type }))}
            bind:value={editor.baseType}
            placeholder="Select"
          />
        </FormField>
      </div>
    {/if}
    <div class="grid items-start gap-4 sm:grid-cols-2">
      <FormField label="Color" for="material-color" required>
        <InputGroup.Root>
          <InputGroup.Input id="material-color" bind:value={editor.colorName} autocomplete="off" />
          <InputGroup.Addon align="inline-end">
            <input
              type="color"
              aria-label="Color value"
              class="size-6 cursor-pointer appearance-none rounded-full border-0 bg-transparent p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch-wrapper]:p-0"
              bind:value={editor.colorHex}
            />
          </InputGroup.Addon>
        </InputGroup.Root>
      </FormField>
      <FormField
        label="Tag ID"
        for="material-tag-id"
        error={editor.tagValid ? undefined : `Must be exactly ${TAG_ID_LENGTH} characters`}
      >
        <InputGroup.Root>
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
              aria-label="Random tag ID"
              onclick={() => editor.randomizeTag()}
            >
              <DicesIcon />
            </InputGroup.Button>
          </InputGroup.Addon>
        </InputGroup.Root>
      </FormField>
    </div>
    <label class="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium">
      Available<Switch bind:checked={editor.available} />
    </label>
  {/if}
  <ProductPrices {editor} />
</ModalForm>
