<script lang="ts">
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import { formatDate } from '$lib/frontend/format';
  import { getPrintProfiles } from '$lib/remotes/endpoints/farm-settings.remote';
  import { PRESET_KIND } from '$lib/utils/print-farm';

  const KINDS = [
    { id: PRESET_KIND.MACHINE, title: 'Printer' },
    { id: PRESET_KIND.FILAMENT, title: 'Filament' },
    { id: PRESET_KIND.PROCESS, title: 'Process' },
  ];
</script>

<QueryState query={getPrintProfiles()} label="profiles">
  {#snippet children(profiles)}
    {#each KINDS as { id, title } (id)}
      <section class="overflow-hidden rounded-lg border">
        <h2 class="border-b bg-muted/50 px-4 py-2.5 text-sm font-medium">{title}</h2>
        <ul class="divide-y">
          {#each profiles.filter(({ kind }) => kind === id) as profile (profile.id)}
            <li class="flex items-center gap-3 px-4 py-3 text-sm">
              <span class="min-w-0 flex-1 truncate font-medium">{profile.name}</span>
              <span class="w-10 text-muted-foreground">{profile.printerModel}</span>
              <span
                class="text-right text-muted-foreground max-sm:text-xs sm:flex sm:w-56 sm:justify-end sm:gap-3"
                ><span class="block">{profile.updatedBy.name}</span><span class="block sm:w-28"
                  >{formatDate(profile.updatedDate)}</span
                ></span
              >
            </li>
          {:else}
            <li class="p-6 text-center text-sm text-muted-foreground">No profiles</li>
          {/each}
        </ul>
      </section>
    {/each}
  {/snippet}
</QueryState>
