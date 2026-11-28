<script lang="ts">
  import { Spinner } from '$lib/components/ui/spinner';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { cn } from '$lib/frontend/cn';
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
  import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
  import GripVerticalIcon from '@lucide/svelte/icons/grip-vertical';
  import ListOrderedIcon from '@lucide/svelte/icons/list-ordered';
  import { untrack } from 'svelte';
  import { MOVE, TypeOrderEditor } from './type-order-editor.svelte';

  type Props = ModalProps & {
    types: string[];
  };

  let { types, onClose }: Props = $props();

  const editor = new TypeOrderEditor(untrack(() => types));

  async function save() {
    if (await editor.save()) onClose();
  }
</script>

<ModalForm
  title="Material Type Order"
  description="Customers see material types in this order on the print request form."
  icon={ListOrderedIcon}
  {onClose}
  submitLabel="Save Order"
  canSubmit={!editor.loading && !editor.error && !editor.saving}
  submitting={editor.saving}
  onSubmit={save}
>
  {#if editor.loading}
    <div class="flex justify-center py-4"><Spinner class="size-6" /></div>
  {:else if editor.error}
    <p class="text-sm text-destructive">Could not load the type order: {editor.error.message}</p>
  {:else if editor.types.length === 0}
    <p class="text-sm text-muted-foreground">Add a material to set the type order.</p>
  {:else}
    <ol class="divide-y rounded-lg border">
      {#each editor.types as type, index (type)}
        <li
          draggable="true"
          class={cn(
            'flex cursor-grab items-center gap-2 bg-background py-1 pr-1 pl-2 active:cursor-grabbing',
            editor.dragging === type && 'opacity-50',
          )}
          ondragstart={() => editor.startDrag(type)}
          ondragover={(event) => {
            event.preventDefault();
            editor.dragOver(type);
          }}
          ondragend={() => editor.endDrag()}
        >
          <GripVerticalIcon class="size-4 shrink-0 text-muted-foreground" />
          <span class="w-5 text-right text-xs text-muted-foreground tabular-nums">{index + 1}</span>
          <span class="flex-1 truncate text-sm font-medium">{type}</span>
          <IconButton
            icon={ArrowUpIcon}
            aria-label={`Move ${type} up`}
            disabled={!editor.canMove(type, MOVE.UP)}
            onclick={() => editor.move(type, MOVE.UP)}
          />
          <IconButton
            icon={ArrowDownIcon}
            aria-label={`Move ${type} down`}
            disabled={!editor.canMove(type, MOVE.DOWN)}
            onclick={() => editor.move(type, MOVE.DOWN)}
          />
        </li>
      {/each}
    </ol>
  {/if}
</ModalForm>
