<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { Label } from '$lib/components/ui/label';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import ClosureConflictList from './ClosureConflictList.svelte';
  import type { ClosureConflicts } from '$lib/remotes/dtos/hours.dto';

  interface Props extends ModalProps<{ cancelShifts: boolean }> {
    name: string;
    conflicts: ClosureConflicts;
  }

  let { onClose, name, conflicts }: Props = $props();

  let cancelShifts = $state(true);
</script>

<Modal title="People are booked during {name}" icon={TriangleAlertIcon} size="lg" {onClose}>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-muted-foreground">
      These bookings stay active when you close. Contact each person, then cancel or reschedule
      their booking. The Hours page lists them until you do.
    </p>

    <ClosureConflictList {conflicts} />

    {#if conflicts.shifts.length > 0}
      <Label class="flex items-center gap-2 font-normal">
        <Checkbox bind:checked={cancelShifts} />
        Cancel these staff shifts
      </Label>
    {/if}
  </div>

  {#snippet footer()}
    <Button variant="outline" onclick={() => onClose()}>Go Back</Button>
    <Button onclick={() => onClose({ cancelShifts })}>Close Anyway</Button>
  {/snippet}
</Modal>
