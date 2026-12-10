<script lang="ts">
  import * as Alert from '$lib/components/ui/alert';
  import PublicShell from '$lib/frontend/components/PublicShell.svelte';
  import { getServicesClosedReason } from '$lib/remotes/endpoints/service.remote';
  import CalendarOffIcon from '@lucide/svelte/icons/calendar-off';

  let { children } = $props();

  const closedReason = getServicesClosedReason();
</script>

<PublicShell title="Starforge Services" href="/services">
  {#if closedReason.current}
    <Alert.Root variant="warning" class="mb-4">
      <CalendarOffIcon />
      <Alert.Description>
        {closedReason.current} You can look at the services, but you cannot send a request until then.
      </Alert.Description>
    </Alert.Root>
  {/if}
  {@render children()}
</PublicShell>
