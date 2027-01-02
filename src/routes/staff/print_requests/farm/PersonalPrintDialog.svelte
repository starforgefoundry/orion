<script lang="ts">
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { FarmJobView } from '$lib/remotes/dtos/print-farm.dto';
  import { formatCents } from '$lib/utils/billing';
  import UserIcon from '@lucide/svelte/icons/user-round';
  import FilamentList from './FilamentList.svelte';
  import PlateSummary from './PlateSummary.svelte';

  type Props = ModalProps & { job: FarmJobView };

  let { job, onClose }: Props = $props();

  const overBudgetCents = $derived(job.owner.kind === 'staff' ? job.owner.overBudgetCents : 0);
</script>

<Modal title="Personal print" icon={UserIcon} {onClose}>
  <PlateSummary {job} />
  <div class="mt-3 border-t pt-3"><FilamentList filaments={job.filaments} /></div>
  {#if overBudgetCents > 0}
    <p class="mt-3 border-t pt-3 text-sm text-amber-800 dark:text-amber-300">
      {formatCents(overBudgetCents)} over budget
    </p>
  {/if}
</Modal>
