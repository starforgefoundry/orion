<script lang="ts">
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import ClosureConflictList from './ClosureConflictList.svelte';
  import type { ClosureConflicts } from '$lib/remotes/dtos/hours.dto';

  interface Props extends ModalProps {
    conflicts: ClosureConflicts;
  }

  let { onClose, conflicts }: Props = $props();
</script>

<Modal title="Booked on Closed Days" icon={TriangleAlertIcon} size="lg" {onClose}>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-muted-foreground">
      Contact each person, then cancel or reschedule their booking. A booking leaves this list when
      you do.
    </p>
    <ClosureConflictList {conflicts} showShifts={false} />
  </div>
</Modal>
