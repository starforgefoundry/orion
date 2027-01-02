<script lang="ts">
  import { replaceState } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount, tick } from 'svelte';
  import { openBridge } from './bridge';
  import Notice from './Notice.svelte';
  import './orca.css';
  import { OrionApi } from './orion-api';
  import { ProblemError, problemText } from './problem';
  import { SessionManager, setSession } from './session.svelte';

  const ORCA_DEFAULTS_STYLE_ID = 'orca-plugin-defaults';

  let { children } = $props();

  const bridge = openBridge();
  const session = bridge && setSession(new SessionManager(bridge, new OrionApi()));

  onMount(async () => {
    // The router permits this only after the first render.
    await tick();
    replaceState(page.url.pathname, page.state);
  });

  // OrcaSlicer adds unlayered element styles that are stronger than the layers of Tailwind.
  onMount(() => {
    const remove = () => document.getElementById(ORCA_DEFAULTS_STYLE_ID)?.remove();
    remove();
    const observer = new MutationObserver(remove);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    return () => observer.disconnect();
  });
</script>

<svelte:head><title>Orion</title></svelte:head>

<main class="flex h-dvh flex-col overflow-hidden bg-background text-[13px] text-foreground">
  {#if session}
    {#await session.open() then}
      {#if session.outdated}
        <Notice text="Update the plugin" onclose={session.bridge.close} />
      {:else}
        {@render children()}
      {/if}
    {:catch error}
      <Notice text={problemText((error as ProblemError).problem)} onclose={session.bridge.close} />
    {/await}
  {:else}
    <Notice text="Open this page in OrcaSlicer" />
  {/if}
</main>
