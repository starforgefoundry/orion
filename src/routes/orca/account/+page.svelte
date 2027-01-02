<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import logo from '../logo.png';
  import ProblemAlert from '../ProblemAlert.svelte';
  import { getSession } from '../session.svelte';
  import SignIn from '../SignIn.svelte';
  import { AccountManager } from './account.svelte';
  import PresetRow from './PresetRow.svelte';

  const session = getSession();
  const account = new AccountManager(session);
  void account.open();
</script>

<svelte:window onfocus={() => session.identity && account.refresh()} />

{#if session.identity}
  <div class="min-h-0 flex-1 overflow-y-auto">
    <div class="flex flex-col gap-6 p-5">
      <header class="flex items-center gap-4">
        <img src={logo} alt="Orion" class="h-9" />
        <div class="min-w-0 flex-1 text-right">
          <p class="truncate text-sm font-semibold">{session.identity.name}</p>
          <p class="truncate text-muted-foreground">{session.identity.email}</p>
        </div>
      </header>
      <section>
        <div class="flex items-center justify-between gap-3 border-b pb-2.5">
          <h2 class="text-sm font-semibold">Publish presets</h2>
          <span class="text-muted-foreground"
            >{account.printerModel ?? 'No farm printer selected'}</span
          >
        </div>
        <ul class="divide-y border-b">
          {#each account.presets as manager (manager)}
            <PresetRow {account} {manager} />
          {/each}
        </ul>
      </section>
    </div>
  </div>
  <footer class="flex shrink-0 flex-col gap-4 border-t px-5 py-4">
    {#if account.problem}<ProblemAlert problem={account.problem} />{/if}
    <div class="flex justify-between">
      <Button variant="outline" onclick={account.signOut}>Sign out</Button>
      <Button variant="outline" onclick={session.bridge.close}>Close</Button>
    </div>
  </footer>
{:else}
  <SignIn {session} />
{/if}
