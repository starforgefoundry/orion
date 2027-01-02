<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import { submitWithToast } from '$lib/frontend/form-submit';
  import { modalManager } from '$lib/frontend/modal-manager.svelte';
  import type { PluginToken } from '$lib/remotes/dtos/print-farm.dto';
  import { getPluginTokens, revokePluginToken } from '$lib/remotes/endpoints/farm-settings.remote';
  import PlusIcon from '@lucide/svelte/icons/plus';

  const tokens = getPluginTokens();

  async function revoke({ id, deviceName, staff }: PluginToken) {
    const confirmed = await modalManager.confirm({
      title: `Revoke ${deviceName}?`,
      prompt: staff.name,
      confirmText: 'Revoke',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await submitWithToast(() => revokePluginToken(id), {
      success: `${deviceName} revoked`,
      error: 'Failed to revoke the sign-in',
    });
  }
</script>

<section class="overflow-hidden rounded-lg border">
  <div class="flex items-center justify-between border-b bg-muted/50 py-1 pr-2 pl-4">
    <h2 class="text-sm font-medium">OrcaSlicer sign-ins</h2>
    <Button size="sm" variant="outline" href="/staff/device"><PlusIcon />Add sign-in</Button>
  </div>
  <QueryState query={tokens} label="sign-ins">
    {#snippet children(signIns)}
      <ul class="divide-y text-sm">
        {#each signIns as token (token.id)}
          <li class="flex items-center gap-3 px-4 py-2.5">
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium">{token.staff.name}</p>
              <p class="truncate text-xs text-muted-foreground">
                {token.deviceName} · {token.lastUsedDate.toRelative()}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              class="text-red-700 dark:text-red-300"
              onclick={() => revoke(token)}>Revoke</Button
            >
          </li>
        {:else}
          <li class="p-6 text-center text-muted-foreground">No sign-ins</li>
        {/each}
      </ul>
    {/snippet}
  </QueryState>
</section>
