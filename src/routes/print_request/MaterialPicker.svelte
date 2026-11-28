<script lang="ts">
  import * as Popover from '$lib/components/ui/popover';
  import * as Tabs from '$lib/components/ui/tabs';
  import { cn } from '$lib/frontend/cn';
  import type { PublicPrintMaterialDto } from '$lib/remotes/dtos/settings.dto';
  import { materialLabel } from '$lib/utils/print-materials';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
  import { MaterialPickerState } from './material-picker.svelte';

  type Props = {
    materials: PublicPrintMaterialDto[];
    typeOrder: string[];
    value: string;
    placeholder?: string;
    /** Picks for one part: shows a compact trigger and a way back to the project's material. */
    projectMaterial?: string;
    'aria-label'?: string;
  };

  let {
    materials,
    typeOrder,
    value = $bindable(),
    placeholder = 'Select…',
    projectMaterial,
    'aria-label': ariaLabel,
  }: Props = $props();

  const picker = new MaterialPickerState({
    materials: () => materials,
    typeOrder: () => typeOrder,
    value: () => value,
    onChange: (id) => (value = id),
    projectMaterial: () => projectMaterial,
  });
</script>

{#snippet swatch(hex: string | undefined, className: string)}
  <span
    class={cn(
      'shrink-0 rounded-full border border-foreground/15',
      !hex && 'border-dashed border-muted-foreground/60',
      className,
    )}
    style:background-color={hex}
  ></span>
{/snippet}

<Popover.Root bind:open={() => picker.open, (open) => picker.setOpen(open)}>
  {#if picker.isPart}
    <Popover.Trigger
      aria-label={ariaLabel}
      title={picker.effective ? materialLabel(picker.effective) : undefined}
      class="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-input px-1.5 transition-colors outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
    >
      {@render swatch(picker.effective?.colorHex, 'size-4')}
      <ChevronDownIcon class="size-3.5 text-muted-foreground" />
    </Popover.Trigger>
  {:else}
    <Popover.Trigger
      aria-label={ariaLabel}
      class="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"
    >
      {#if picker.selected}
        <span class="flex min-w-0 items-center gap-2">
          {@render swatch(picker.selected.colorHex, 'size-4')}
          <span class="truncate">{materialLabel(picker.selected)}</span>
        </span>
      {:else}
        <span class="truncate text-muted-foreground">{placeholder}</span>
      {/if}
      <ChevronDownIcon class="size-4 shrink-0 text-muted-foreground" />
    </Popover.Trigger>
  {/if}

  <Popover.Content
    bind:ref={picker.content}
    align={picker.isPart ? 'end' : 'start'}
    onOpenAutoFocus={(event) => picker.focusSelected(event)}
    class={cn(
      'max-w-[calc(100vw-2rem)] min-w-80 gap-0 overflow-hidden p-0',
      picker.isPart ? 'w-96' : 'w-(--bits-popover-anchor-width)',
    )}
  >
    {#if picker.isPart}
      <button
        type="button"
        aria-pressed={picker.followsProject}
        class={cn(
          'flex w-full cursor-pointer items-center gap-2.5 border-b px-3 py-2.5 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:bg-accent',
          picker.followsProject && 'bg-accent',
        )}
        onclick={() => picker.useProjectMaterial()}
      >
        {@render swatch(picker.projectMaterial?.colorHex, 'size-5')}
        <span class="min-w-0 flex-1">
          <span class="block font-medium">Same as project</span>
          <span class="block truncate text-xs text-muted-foreground">
            {picker.projectMaterial ? materialLabel(picker.projectMaterial) : 'Not picked yet'}
          </span>
        </span>
      </button>
    {/if}

    {#if picker.groups.length === 0}
      <p class="p-3 text-sm text-muted-foreground">No materials available right now.</p>
    {:else}
      <Tabs.Root
        orientation="vertical"
        bind:value={picker.activeGroup}
        class="h-72 max-h-(--bits-popover-content-available-height) gap-0"
      >
        <Tabs.List
          variant="line"
          class="h-full! w-32 shrink-0 items-stretch justify-start gap-0.5 overflow-y-auto border-r p-1.5"
        >
          {#each picker.groups as group (group.label)}
            <Tabs.Trigger
              value={group.label}
              class="h-8 flex-none justify-between text-xs data-active:bg-accent!"
            >
              <span class="truncate">{group.label}</span>
              {#if group.label === picker.effective?.materialType}
                <span class="size-1.5 shrink-0 rounded-full bg-primary"></span>
              {/if}
            </Tabs.Trigger>
          {/each}
        </Tabs.List>

        {#each picker.groups as group (group.label)}
          <Tabs.Content value={group.label} class="overflow-y-auto p-1.5">
            <div class="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-0.5">
              {#each group.materials as material (material.id)}
                {@const isSelected = picker.isSelected(material)}
                <button
                  type="button"
                  title={materialLabel(material)}
                  aria-label={materialLabel(material)}
                  aria-pressed={isSelected}
                  class={cn(
                    'flex cursor-pointer flex-col items-center gap-1 rounded-md px-1 py-1.5 transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50',
                    isSelected && 'bg-accent',
                  )}
                  onclick={() => picker.choose(material)}
                >
                  {@render swatch(
                    material.colorHex,
                    cn(
                      'size-7',
                      isSelected && 'ring-2 ring-primary ring-offset-2 ring-offset-popover',
                    ),
                  )}
                  <span class="line-clamp-2 text-center text-xs leading-tight">
                    {material.colorName}
                  </span>
                </button>
              {/each}
            </div>
          </Tabs.Content>
        {/each}
      </Tabs.Root>
    {/if}
  </Popover.Content>
</Popover.Root>
