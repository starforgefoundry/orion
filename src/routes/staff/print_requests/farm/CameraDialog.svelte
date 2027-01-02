<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import VideoIcon from '@lucide/svelte/icons/video';
  import Camera from './Camera.svelte';
  import ClearBedButton from './ClearBedButton.svelte';
  import { printerNote } from './farm-display';
  import { Farm, isConnected } from './farm.svelte';
  import { openOwner, openPrinter } from './open-dialogs';
  import { isPlateBusy, runPlateAction } from './plate-actions';
  import PlatePicture from './PlatePicture.svelte';
  import PrinterMarks from './PrinterMarks.svelte';

  type Props = ModalProps & { printerId: string };

  let { printerId, onClose }: Props = $props();

  const farm = new Farm();
  const printer = $derived(farm.printer(printerId));
  const job = $derived(printer && farm.current(printer));
</script>

<Modal
  size="xl"
  title="{printer?.name ?? printerId} · Camera"
  icon={VideoIcon}
  {onClose}
  class="flex flex-col justify-center p-0 max-sm:bg-black"
>
  {#snippet headerActions()}
    {#if printer}<PrinterMarks {printer} />{/if}
  {/snippet}
  {#if printer}
    <Camera {printer} class="min-h-0 flex-1" />
    <div
      class="flex items-center gap-2 border-t bg-background px-4 py-3 text-xs text-muted-foreground"
    >
      <span
        class={['size-2 rounded-full', isConnected(printer) ? 'bg-success' : 'bg-muted-foreground']}
      ></span>{printerNote(printer)}
    </div>
  {/if}
  {#snippet footer()}
    <div class="flex w-full flex-wrap items-center justify-end gap-2">
      {#if job}
        <button
          type="button"
          class="mr-auto flex items-center gap-2 text-sm font-medium text-primary hover:underline"
          onclick={() => openOwner(job)}
          ><PlatePicture url={job.pictureUrl} class="size-10" />{job.plateName}</button
        >
        {#if job.actions.includes('mark_failed')}
          <Button
            size="sm"
            variant="destructive"
            class="text-red-700 dark:text-red-300"
            disabled={isPlateBusy(job)}
            onclick={() => runPlateAction(job, 'mark_failed')}>Mark failed</Button
          >
        {/if}
      {/if}
      {#if printer?.bed.state === 'needs_clear' || printer?.bed.state === 'clear_pending'}
        <ClearBedButton {printer} class="w-20" />
      {/if}
      <Button variant="outline" size="sm" onclick={() => openPrinter(printerId)}>Details</Button>
    </div>
  {/snippet}
</Modal>
