<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Popover from '$lib/components/ui/popover';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import PriceInput from '$lib/frontend/components/form/PriceInput.svelte';
  import { formatDate } from '$lib/frontend/format';
  import { getPrintMaterials } from '$lib/remotes/endpoints/print-materials.remote';
  import { CENTS_PER_DOLLAR } from '$lib/utils/billing';
  import HistoryIcon from '@lucide/svelte/icons/history';
  import ColorDot from '../farm/ColorDot.svelte';
  import {
    perKg,
    PRICE_KINDS,
    PRICE_LABEL,
    productName,
    type FilamentEditor,
  } from './filament-editor.svelte';

  let { editor }: { editor: FilamentEditor } = $props();

  const product = $derived(editor.product);
  const colors = $derived(
    (getPrintMaterials().current ?? []).filter(({ productId }) => productId === product?.id),
  );
  const title = $derived(
    [
      editor.subject.product || !product ? undefined : productName(product),
      colors.length === 1 ? '1 color' : `All ${colors.length} colors`,
    ]
      .filter(Boolean)
      .join(' · '),
  );
</script>

<section class="rounded-lg border p-4" aria-label="Prices">
  {#if product}
    <div class="mb-4 flex items-center justify-between gap-3">
      <div>
        <h3 class="text-sm font-medium">{title}</h3>
        <div class="mt-2 flex flex-wrap gap-1.5">
          {#each colors as { id, colorHex, colorName } (id)}
            <span class="flex" title={colorName}><ColorDot {colorHex} /></span>
          {/each}
        </div>
      </div>
      <Popover.Root>
        <Popover.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="outline" size="sm"><HistoryIcon />History</Button>
          {/snippet}
        </Popover.Trigger>
        <Popover.Content align="end" class="max-h-80 w-72 overflow-y-auto" aria-label="History">
          <ul class="divide-y">
            {#each product.prices as { id, kind, centsPerKg, createdDate, actor } (id)}
              <li class="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div>
                  <p>{PRICE_LABEL[kind]}</p>
                  <p class="text-xs text-muted-foreground">
                    {formatDate(createdDate)} · {actor.name}
                  </p>
                </div>
                <span class="font-medium tabular-nums">{perKg(centsPerKg)}</span>
              </li>
            {/each}
          </ul>
        </Popover.Content>
      </Popover.Root>
    </div>
  {/if}
  <div class="grid grid-cols-2 gap-4">
    {#each PRICE_KINDS as kind (kind)}
      <FormField label="{PRICE_LABEL[kind]} / kg">
        <PriceInput
          bind:value={() => editor.price(kind), (cents) => editor.setPrice(kind, cents)}
          multiplier={CENTS_PER_DOLLAR}
        />
      </FormField>
    {/each}
  </div>
</section>
