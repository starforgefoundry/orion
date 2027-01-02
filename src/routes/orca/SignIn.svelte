<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import { formatElapsed } from '$lib/frontend/format';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import logo from './logo.png';
  import ProblemAlert from './ProblemAlert.svelte';
  import type { SessionManager } from './session.svelte';

  let { session }: { session: SessionManager } = $props();
  let copiedCode = $state<string>();

  async function copy() {
    await navigator.clipboard.writeText(session.code!);
    copiedCode = session.code;
  }
</script>

<div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
  <img src={logo} alt="Orion" class="h-14" />
  {#if session.problem}
    <div class="w-full max-w-sm text-left">
      <ProblemAlert problem={session.problem} onretry={session.signIn} />
    </div>
  {:else if session.code}
    <div class="flex flex-col gap-2">
      <h2 class="text-sm font-semibold">Type this code in Orion</h2>
      <div class="relative">
        <p class="font-mono text-4xl font-semibold tracking-widest select-all">{session.code}</p>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Copy"
          class="absolute top-1/2 left-full ml-1 -translate-y-1/2"
          onclick={copy}
          >{#if copiedCode === session.code}<CheckIcon class="text-success" />{:else}<CopyIcon
            />{/if}</Button
        >
      </div>
    </div>
    <p class="flex items-center gap-2 text-sm tabular-nums">
      <Spinner />Wait for approval · {formatElapsed(session.remainingMs)}
    </p>
    <Button variant="outline" onclick={session.openBrowser}><ExternalLink />Open browser</Button>
  {:else}
    <Spinner />
  {/if}
</div>
<footer class="flex shrink-0 justify-end border-t px-5 py-4">
  <Button variant="outline" onclick={session.bridge.close}>Cancel</Button>
</footer>
