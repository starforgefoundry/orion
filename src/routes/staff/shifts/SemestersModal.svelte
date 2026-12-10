<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import StatusBadge from '$lib/frontend/components/StatusBadge.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { modalManager } from '$lib/frontend/modal-manager.svelte';
  import { DATE_FORMAT } from '$lib/frontend/format';
  import type { SemesterView } from '$lib/utils/shifts';
  import CalendarRangeIcon from '@lucide/svelte/icons/calendar-range';
  import PencilIcon from '@lucide/svelte/icons/pencil';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import { DateTime } from 'luxon';
  import SemesterModal from './SemesterModal.svelte';

  interface Props extends ModalProps {
    semesters: SemesterView[];
    today: string;
    onSaved: () => Promise<void>;
  }

  let { onClose, semesters, today, onSaved }: Props = $props();

  const newestFirst = $derived(
    semesters.toSorted((a, b) => b.startDate.localeCompare(a.startDate)),
  );

  function formatDate(date: string) {
    return DateTime.fromISO(date).toFormat(DATE_FORMAT.MONTH_DAY_YEAR);
  }

  async function open(semester?: SemesterView) {
    const saved = await modalManager.show(SemesterModal, { semesters, semester });
    if (!saved) return;
    await onSaved();
    onClose();
  }
</script>

<Modal title="Semesters" icon={CalendarRangeIcon} {onClose}>
  <div class="flex flex-col gap-3">
    <p class="text-sm text-muted-foreground">
      Each semester has one weekly schedule. The weeks between semesters have no shifts.
    </p>
    {#if newestFirst.length === 0}
      <p class="rounded-md border p-4 text-center text-sm text-muted-foreground">
        No semesters yet.
      </p>
    {:else}
      <ul class="flex flex-col divide-y rounded-md border">
        {#each newestFirst as semester (semester.id)}
          {@const isCurrent = semester.startDate <= today && today <= semester.endDate}
          <li class="flex items-center gap-2 px-3 py-2.5">
            <div class="flex min-w-0 flex-1 flex-col">
              <span class="text-sm font-medium">{semester.name}</span>
              <span class="text-xs text-muted-foreground">
                {formatDate(semester.startDate)} – {formatDate(semester.endDate)}
              </span>
            </div>
            {#if isCurrent}
              <StatusBadge tone="success">Current</StatusBadge>
            {:else if semester.startDate > today}
              <StatusBadge tone="info">Upcoming</StatusBadge>
            {/if}
            <IconButton
              icon={PencilIcon}
              aria-label="Edit {semester.name}"
              onclick={() => open(semester)}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  {#snippet footer()}
    <Button variant="outline" onclick={() => onClose()}>Close</Button>
    <Button onclick={() => open()}>
      <PlusIcon />
      New Semester
    </Button>
  {/snippet}
</Modal>
