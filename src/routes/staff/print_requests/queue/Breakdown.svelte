<script lang="ts">
  import * as Popover from '$lib/components/ui/popover';
  import { formatCents } from '$lib/utils/billing';
  import type { Snippet } from 'svelte';

  type Props = {
    label: string;
    total: number;
    children: Snippet;
    onEscape?: (event: KeyboardEvent) => void;
  };
  let { label, total, children, onEscape }: Props = $props();

  const HOVER_DELAY_MS = 150;

  let open = $state(false);
  let root = $state<HTMLElement>();
  let trigger = $state<HTMLElement | null>(null);
  const belowBlock = {
    getBoundingClientRect() {
      const row = root!.closest('[data-slot=item]')!.getBoundingClientRect();
      const block = root!.closest('[data-slot=item-group]')!.getBoundingClientRect();
      return new DOMRect(row.x, block.y, row.width, block.height);
    },
  };

  const inside = (target: EventTarget | null) => target instanceof Node && root?.contains(target);

  function openOnFocus(event: FocusEvent & { currentTarget: HTMLElement }) {
    const arrived = event.relatedTarget && !inside(event.relatedTarget);
    if (arrived && event.currentTarget.matches(':focus-visible')) open = true;
  }
  function closeOnLeave(event: FocusEvent) {
    if (event.relatedTarget && !inside(event.relatedTarget)) open = false;
  }
  function escape(event: KeyboardEvent) {
    onEscape?.(event);
    if (!event.defaultPrevented && inside(document.activeElement)) trigger?.focus();
  }
</script>

<span bind:this={root} onfocusout={closeOnLeave}>
  <Popover.Root bind:open>
    <Popover.Trigger
      bind:ref={trigger}
      openOnHover
      openDelay={HOVER_DELAY_MS}
      onfocus={openOnFocus}
      class="relative cursor-pointer rounded-sm tabular-nums underline decoration-muted-foreground/60 decoration-dotted underline-offset-4 outline-none after:absolute after:-inset-2 focus-visible:ring-2 focus-visible:ring-ring"
      >{formatCents(total)}</Popover.Trigger
    >
    <Popover.Content
      align="start"
      customAnchor={belowBlock}
      class="w-72 font-normal"
      aria-label={label}
      trapFocus={false}
      portalProps={{ disabled: true }}
      onOpenAutoFocus={(event) => event.preventDefault()}
      onCloseAutoFocus={(event) => event.preventDefault()}
      onEscapeKeydown={escape}
    >
      <ul class="flex flex-col gap-2">
        {@render children()}
        <li class="flex justify-between gap-4 border-t pt-2 font-semibold">
          Total<span class="tabular-nums">{formatCents(total)}</span>
        </li>
      </ul>
    </Popover.Content>
  </Popover.Root>
</span>
