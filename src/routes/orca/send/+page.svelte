<script lang="ts">
  import { untrack } from 'svelte';
  import { getSession } from '../session.svelte';
  import SignIn from '../SignIn.svelte';
  import { SendManager } from './send.svelte';
  import SendDialog from './SendDialog.svelte';

  const session = getSession();
  const send = new SendManager(session);
  void send.open();

  $effect(() => {
    if (send.priceKey) untrack(() => void send.previewPrice());
  });
</script>

{#if session.identity}
  <SendDialog {send} oncancel={session.bridge.close} />
{:else}
  <SignIn {session} />
{/if}
