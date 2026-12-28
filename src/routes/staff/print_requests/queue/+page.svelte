<script lang="ts">
  import WorkOrderQueue from '$lib/frontend/components/WorkOrderQueue.svelte';
  import Kanban from './Kanban.svelte';
  import { openRequest } from './open-request';
  import Table from './Table.svelte';
  import ScanAmsButton from '../ScanAmsButton.svelte';
  import { getFarmSettings } from '$lib/remotes/endpoints/farm-settings.remote';

  const farmEnabled = $derived(getFarmSettings().current?.enabled ?? false);
</script>

<WorkOrderQueue title="Request Queue" formHref="/print_request" {openRequest}>
  {#snippet actions()}
    {#if farmEnabled}<ScanAmsButton />{/if}
  {/snippet}
  {#snippet board()}
    <Kanban />
  {/snippet}
  {#snippet list()}
    <Table />
  {/snippet}
</WorkOrderQueue>
