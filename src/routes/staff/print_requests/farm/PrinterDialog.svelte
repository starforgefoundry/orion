<script lang="ts">
  import { Switch } from '$lib/components/ui/switch';
  import { Button } from '$lib/components/ui/button';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import PrinterIcon from '@lucide/svelte/icons/printer-3d';
  import RefreshIcon from '@lucide/svelte/icons/refresh-cw';
  import { isExternal, slotName } from './ams-slots';
  import { farmCommands } from './farm-commands.svelte';
  import { acceptsCommands, Farm } from './farm.svelte';
  import FilamentList from './FilamentList.svelte';
  import { openSlot } from './open-dialogs';
  import { maintain, readPrinter } from './printer-actions';
  import PrinterCard from './PrinterCard.svelte';

  type Props = ModalProps & { printerId: string };

  let { printerId, onClose }: Props = $props();

  const farm = new Farm();
  const printer = $derived(farm.printer(printerId));
  const job = $derived(printer && farm.current(printer));
  const external = $derived(printer?.slots.find(isExternal));
  const off = $derived(!printer || !acceptsCommands(printer) || farmCommands.isBusy(printer.id));
  const printsFromScreen = $derived(
    printer?.mode === 'maintenance' && !!printer.print && !printer.print.job,
  );
</script>

<Modal title="Printer details" icon={PrinterIcon} {onClose} class="px-1 pt-0 text-sm">
  {#snippet headerActions()}
    <IconButton
      icon={RefreshIcon}
      size="icon"
      aria-label="Read the printer again"
      tooltip={false}
      disabled={off}
      onclick={() => printer && readPrinter(printer)}
    />
  {/snippet}
  {#if printer}
    <PrinterCard {farm} {printer} inDialog />
    {#if job}
      <div class="mx-3 mt-3 border-t pt-3"><FilamentList filaments={job.filaments} /></div>
    {/if}
    {#each printer.errors as error (error.id)}
      <div class="mx-3 mt-3 flex justify-between gap-4 border-t pt-3">
        <span>{error.text}</span><span class="shrink-0 tabular-nums">{error.code}</span>
      </div>
    {/each}
    {#if external}
      <div class="mx-3 mt-3 flex items-center justify-between border-t pt-3">
        <span>External spool</span>
        <Button size="sm" variant="outline" onclick={() => openSlot(printer, external)}
          >{slotName(external)}</Button
        >
      </div>
    {/if}
    <label class="mx-3 mt-3 flex cursor-pointer items-center justify-between border-t pt-3">
      Maintenance mode
      <Switch
        disabled={off || printsFromScreen}
        bind:checked={() => printer.mode === 'maintenance', (on) => maintain(printer, on)}
      />
    </label>
  {:else}
    <p class="p-8 text-center text-muted-foreground">Farm offline</p>
  {/if}
</Modal>
