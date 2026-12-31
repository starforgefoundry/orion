<script lang="ts" module>
  export type PlateDialogKind = 'stop' | 'choose' | 'fail' | 'reprint';
</script>

<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { FarmJobView } from '$lib/remotes/dtos/print-farm.dto';
  import { getPlateQueue } from '$lib/remotes/endpoints/print-queue.remote';
  import { getPrintRequestById } from '$lib/remotes/endpoints/print-request.remote';
  import { AFTER_STOP, type AfterStop } from '$lib/utils/print-farm';
  import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
  import AlertIcon from '@lucide/svelte/icons/triangle-alert';
  import RepeatIcon from '@lucide/svelte/icons/rotate-ccw';
  import StopIcon from '@lucide/svelte/icons/circle-stop';
  import ChoiceList from './ChoiceList.svelte';
  import { anyPrinter } from './farm-display';
  import PlateSummary from './PlateSummary.svelte';

  type Props = ModalProps<AfterStop | true> & { job: FarmJobView; kind: PlateDialogKind };

  let { job, kind, onClose }: Props = $props();

  const CHOICES = [
    { value: AFTER_STOP.AGAIN, label: 'Send again' },
    { value: AFTER_STOP.HOLD, label: 'Hold' },
    { value: AFTER_STOP.CANCEL, label: 'Cancel plate' },
  ];

  let choice = $state<AfterStop | undefined>(AFTER_STOP.AGAIN);

  const isChoice = $derived(kind === 'stop' || kind === 'choose');
  const isDestructive = $derived(kind === 'stop' || kind === 'fail');
  const text = $derived(
    {
      stop: { title: 'Stop print?', icon: StopIcon, confirm: 'Stop print' },
      choose: { title: 'Plate stopped', icon: StopIcon, confirm: 'Save' },
      fail: {
        title: 'Mark plate as failed?',
        icon: AlertIcon,
        confirm: job.outcome === null ? 'Stop and requeue' : 'Mark failed and requeue',
      },
      reprint: { title: 'Reprint plate?', icon: RepeatIcon, confirm: 'Queue reprint' },
    }[kind],
  );

  const target = $derived(job.target?.name ?? anyPrinter(job.printerModel));
  const queue = $derived(getPlateQueue().current?.queued ?? []);
  const reprintPlace = $derived(kind === 'reprint' ? queue.length + 1 : 1);
  const reopensRequest = $derived(
    !isChoice &&
      job.owner.kind === 'request' &&
      getPrintRequestById(job.owner.requestId).current?.status === PRINT_REQUEST_STATUS.DONE,
  );
</script>

<Modal title={text.title} icon={text.icon} {onClose}>
  <PlateSummary {job} />
  <div class="mt-3">
    {#if isChoice}
      <ChoiceList label="Plate after stop" choices={CHOICES} bind:value={choice}>
        {#snippet detail(value)}
          {#if value === AFTER_STOP.AGAIN}
            <span class="text-xs text-muted-foreground">#1 · {target}</span>
          {/if}
        {/snippet}
      </ChoiceList>
    {:else}
      <div class="flex items-center justify-between border-t pt-3 text-sm">
        <span>Reprint</span><span class="font-medium">#{reprintPlace} · {target}</span>
      </div>
      {#if reopensRequest}
        <p class="mt-2 text-sm text-amber-800 dark:text-amber-300">Orion reopens the request.</p>
      {/if}
    {/if}
  </div>
  {#snippet footer()}
    <Button variant="outline" onclick={() => onClose()}>{isChoice ? 'Back' : 'Cancel'}</Button>
    <Button
      class={isDestructive ? 'text-red-700 dark:text-red-300' : ''}
      variant={isDestructive ? 'destructive' : 'default'}
      onclick={() => onClose(isChoice ? choice : true)}>{text.confirm}</Button
    >
  {/snippet}
</Modal>
