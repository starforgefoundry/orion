<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import { onMount } from 'svelte';
  import { openRequest } from '../queue/open-request';
  import ScanAmsButton from '../ScanAmsButton.svelte';
  import { FARM_HREF, PLATE_QUEUE_HREF } from './farm-display';
  import { Farm } from './farm.svelte';
  import FarmNotices from './FarmNotices.svelte';
  import { shareFarm } from './shared-farm';

  let { children: content } = $props();

  const TABS = [
    { title: 'Printers', href: FARM_HREF },
    { title: 'Plate Queue', href: PLATE_QUEUE_HREF },
  ];

  const farm = shareFarm(new Farm());
  const title = $derived(TABS.find((tab) => tab.href === page.url.pathname)?.title);

  $effect(() => {
    if (farm.query.current?.enabled === false) {
      void goto('/staff/print_requests/queue', { replaceState: true });
    }
  });

  onMount(() => {
    const id = page.url.searchParams.get('id');
    if (id) openRequest(id);
  });
</script>

<svelte:head><title>{title} | Orion</title></svelte:head>

<div class="mb-4 flex items-center justify-between gap-4">
  <h1 class="sr-only">{title}</h1>
  <nav aria-label="Farm" class="flex gap-5">
    {#each TABS as tab (tab.href)}
      <a
        href={tab.href}
        aria-current={tab.href === page.url.pathname ? 'page' : undefined}
        class="flex h-8 items-center border-b-2 border-transparent text-lg font-semibold tracking-tight whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground aria-[current]:border-foreground aria-[current]:text-foreground"
        >{tab.title}</a
      >
    {/each}
  </nav>
  <ScanAmsButton />
</div>

<QueryState query={farm.query} label="farm">
  {#snippet children(view)}
    {#if view.enabled}
      <FarmNotices {farm} />
      {@render content()}
    {/if}
  {/snippet}
</QueryState>
