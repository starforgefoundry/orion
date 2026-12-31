<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import { Spinner } from '$lib/components/ui/spinner';
  import { Switch } from '$lib/components/ui/switch';
  import * as Table from '$lib/components/ui/table';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import PageHeader from '$lib/frontend/components/PageHeader.svelte';
  import type { PrintMaterial } from '$lib/server/db/schema';
  import { materialLabel } from '$lib/utils/print-materials';
  import BoxIcon from '@lucide/svelte/icons/box';
  import EllipsisVerticalIcon from '@lucide/svelte/icons/ellipsis-vertical';
  import ListOrderedIcon from '@lucide/svelte/icons/list-ordered';
  import PencilIcon from '@lucide/svelte/icons/pencil';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import SearchIcon from '@lucide/svelte/icons/search';
  import TrashIcon from '@lucide/svelte/icons/trash';
  import { MaterialCatalog } from './material-catalog.svelte';
  import ProductRow from './ProductRow.svelte';

  const manager = new MaterialCatalog();

  function handleRowKeydown(event: KeyboardEvent, material: PrintMaterial) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    manager.edit(material);
  }
</script>

{#snippet materialRow(material: PrintMaterial)}
  {@const label = materialLabel(material)}
  <Table.Row
    class="cursor-pointer"
    tabindex={0}
    onclick={() => manager.edit(material)}
    onkeydown={(e) => handleRowKeydown(e, material)}
  >
    <Table.Cell class="max-w-56">
      <div class="flex items-center gap-3">
        <span
          class="size-4 shrink-0 rounded-full border"
          style={`background-color: ${material.colorHex}`}
        ></span>
        <div class="min-w-0">
          {#if manager.hasProducts}
            <div class="truncate">{material.colorName}</div>
          {:else}
            <div class="truncate font-medium">{label}</div>
            <div class="truncate text-xs text-muted-foreground md:hidden">
              {material.vendor}
            </div>
          {/if}
        </div>
      </div>
    </Table.Cell>

    {#if manager.hasProducts}
      <Table.Cell class="hidden md:table-cell" />
      <Table.Cell class="hidden md:table-cell" />
    {:else}
      <Table.Cell class="hidden md:table-cell">{material.vendor}</Table.Cell>
    {/if}

    <Table.Cell class="hidden font-mono text-xs sm:table-cell">
      {#if material.tagId}
        {material.tagId}
      {:else}
        <span class="text-muted-foreground">—</span>
      {/if}
    </Table.Cell>

    <Table.Cell onclick={(e) => e.stopPropagation()}>
      <Switch
        checked={material.available}
        onCheckedChange={(value) => manager.setAvailability(material.id, value)}
        aria-label={`${label} available`}
      />
    </Table.Cell>

    <Table.Cell onclick={(e) => e.stopPropagation()}>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <IconButton
              {...props}
              icon={EllipsisVerticalIcon}
              aria-label="Material options"
              size="icon"
              tooltip={false}
            />
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="w-56">
          <DropdownMenu.Item onSelect={() => manager.edit(material)}>
            <PencilIcon />
            Edit
          </DropdownMenu.Item>
          <DropdownMenu.Item
            disabled={!material.tagId || manager.downloadingCardId === material.id}
            onSelect={() => manager.downloadCard(material)}
          >
            <BoxIcon />
            Download Filament Card
          </DropdownMenu.Item>
          <DropdownMenu.Separator />
          <DropdownMenu.Item variant="destructive" onSelect={() => manager.archive(material)}>
            <TrashIcon />
            Delete
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </Table.Cell>
  </Table.Row>
{/snippet}

{#snippet empty()}
  <Table.Row>
    <Table.Cell colspan={6} class="h-24 text-center text-muted-foreground">
      {manager.searchTerm ? 'No materials match your search.' : 'No print materials yet.'}
    </Table.Cell>
  </Table.Row>
{/snippet}

<PageHeader title="Print Materials">
  {#snippet actions()}
    <Button size="sm" variant="outline" onclick={() => manager.editTypeOrder()}>
      <ListOrderedIcon />
      Type Order
    </Button>
    <Button size="sm" onclick={() => manager.create()}>
      <PlusIcon />
      Add Material
    </Button>
  {/snippet}
</PageHeader>

<TextInput
  icon={SearchIcon}
  placeholder="Search filament or tag"
  class="mb-3 sm:max-w-xs"
  bind:value={manager.searchTerm}
/>

{#if manager.loading}
  <div class="flex justify-center py-8">
    <Spinner class="size-6" />
  </div>
{:else if manager.error}
  <p class="text-sm text-destructive">Error loading print materials: {manager.error.message}</p>
{:else}
  <div class="overflow-hidden rounded-lg border">
    <Table.Root>
      <Table.Header class="bg-muted/50">
        <Table.Row>
          <Table.Head>Material</Table.Head>
          {#if manager.hasProducts}
            <Table.Head class="hidden text-right md:table-cell">Sale price</Table.Head>
            <Table.Head class="hidden pr-12 text-right md:table-cell">Purchase cost</Table.Head>
          {:else}
            <Table.Head class="hidden md:table-cell">Vendor</Table.Head>
          {/if}
          <Table.Head class="hidden sm:table-cell">Tag ID</Table.Head>
          <Table.Head class="w-24">Available</Table.Head>
          <Table.Head class="w-0"><span class="sr-only">Actions</span></Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#if manager.hasProducts}
          {#each manager.groups as { product, materials } (product.id)}
            <ProductRow
              {product}
              canDelete={materials.length === 0}
              onEdit={() => manager.editProduct(product)}
              onDelete={() => manager.archiveProduct(product)}
            />
            {#each materials as material (material.id)}
              {@render materialRow(material)}
            {/each}
          {:else}
            {@render empty()}
          {/each}
        {:else}
          {#each manager.results as material (material.id)}
            {@render materialRow(material)}
          {:else}
            {@render empty()}
          {/each}
        {/if}
      </Table.Body>
    </Table.Root>
  </div>
{/if}
