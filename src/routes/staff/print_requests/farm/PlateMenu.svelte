<script lang="ts">
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import type { FarmJobView, JobAction } from '$lib/remotes/dtos/print-farm.dto';
  import AlertIcon from '@lucide/svelte/icons/triangle-alert';
  import BanIcon from '@lucide/svelte/icons/ban';
  import EllipsisIcon from '@lucide/svelte/icons/ellipsis-vertical';
  import LockIcon from '@lucide/svelte/icons/lock-keyhole';
  import RepeatIcon from '@lucide/svelte/icons/rotate-ccw';
  import ScaleIcon from '@lucide/svelte/icons/scale';
  import StopIcon from '@lucide/svelte/icons/circle-stop';
  import type { Component } from 'svelte';
  import { ACTION_LABEL, isPlateBusy, mainAction, runPlateAction } from './plate-actions';

  type Props = { job: FarmJobView; inHistory?: boolean; onDone?: () => void };

  let { job, inHistory = false, onDone }: Props = $props();

  const MENU_ACTIONS: { action: JobAction; icon: Component }[] = [
    { action: 'hold', icon: LockIcon },
    { action: 'stop', icon: StopIcon },
    { action: 'reprint', icon: RepeatIcon },
    { action: 'mark_failed', icon: AlertIcon },
    { action: 'correct_grams', icon: ScaleIcon },
    { action: 'cancel', icon: BanIcon },
  ];

  const main = $derived(mainAction(job, inHistory));
  const items = $derived(
    MENU_ACTIONS.filter(({ action }) => action !== main && job.actions.includes(action)),
  );
  const showsDeleted = $derived(job.fileDeleted && job.outcome !== null);

  async function run(action: JobAction) {
    await runPlateAction(job, action);
    onDone?.();
  }
</script>

{#if items.length > 0 || showsDeleted}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <IconButton
          {...props}
          icon={EllipsisIcon}
          aria-label="Options for {job.plateName}"
          tooltip={false}
          disabled={isPlateBusy(job)}
        />
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end" class="w-40">
      {#each items as { action, icon: Icon } (action)}
        <DropdownMenu.Item onSelect={() => run(action)}
          ><Icon />{ACTION_LABEL[action]}</DropdownMenu.Item
        >
      {/each}
      {#if showsDeleted}
        <DropdownMenu.Item disabled><RepeatIcon />File deleted</DropdownMenu.Item>
      {/if}
    </DropdownMenu.Content>
  </DropdownMenu.Root>
{/if}
