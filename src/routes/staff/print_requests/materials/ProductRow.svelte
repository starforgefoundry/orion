<script lang="ts">
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import * as Table from '$lib/components/ui/table';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import type { ProductView } from '$lib/remotes/dtos/print-farm.dto';
  import EllipsisVerticalIcon from '@lucide/svelte/icons/ellipsis-vertical';
  import PencilIcon from '@lucide/svelte/icons/pencil';
  import TrashIcon from '@lucide/svelte/icons/trash';
  import { perKg, productName } from './filament-editor.svelte';

  type Props = {
    product: ProductView;
    canDelete: boolean;
    onEdit: () => void;
    onDelete: () => void;
  };

  let { product, canDelete, onEdit, onDelete }: Props = $props();

  const name = $derived(productName(product));
</script>

<Table.Row class="relative bg-muted/50 hover:bg-muted">
  <Table.Cell class="py-3 whitespace-normal">
    <button
      type="button"
      class="cursor-pointer text-left font-semibold after:absolute after:inset-0"
      onclick={onEdit}>{name}</button
    >
    <p class="text-xs text-muted-foreground tabular-nums md:hidden">
      Sale {perKg(product.saleCentsPerKg)}<br />Cost {perKg(product.purchaseCentsPerKg)}
    </p>
  </Table.Cell>
  <Table.Cell class="hidden text-right font-medium tabular-nums md:table-cell"
    >{perKg(product.saleCentsPerKg)}</Table.Cell
  >
  <Table.Cell class="hidden pr-12 text-right font-medium tabular-nums md:table-cell"
    >{perKg(product.purchaseCentsPerKg)}</Table.Cell
  >
  <Table.Cell class="hidden sm:table-cell" />
  <Table.Cell />
  <Table.Cell>
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <IconButton
            {...props}
            icon={EllipsisVerticalIcon}
            class="relative z-1"
            aria-label="Options for {name}"
            size="icon"
            tooltip={false}
          />
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        <DropdownMenu.Item onSelect={onEdit}><PencilIcon />Edit</DropdownMenu.Item>
        <DropdownMenu.Item variant="destructive" disabled={!canDelete} onSelect={onDelete}
          ><TrashIcon />Delete</DropdownMenu.Item
        >
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </Table.Cell>
</Table.Row>
