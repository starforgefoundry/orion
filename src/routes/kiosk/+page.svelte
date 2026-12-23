<script lang="ts">
  import { Spinner } from '$lib/components/ui/spinner';
  import { getKioskStatus } from '$lib/remotes/endpoints/kiosk.remote';
  import { onDestroy } from 'svelte';
  import { KIOSK_SCREEN, KioskSession } from './kiosk-session.svelte';
  import KioskEmailSent from './KioskEmailSent.svelte';
  import KioskGuestPass from './KioskGuestPass.svelte';
  import KioskPairing from './KioskPairing.svelte';
  import KioskPassEmail from './KioskPassEmail.svelte';
  import KioskResult from './KioskResult.svelte';
  import KioskScanner from './KioskScanner.svelte';
  import KioskWaiver from './KioskWaiver.svelte';

  const status = getKioskStatus();
  const kiosk = new KioskSession();

  const view = $derived(kiosk.view);
  const unpaired = $derived(
    status.current?.paired === false || view.screen === KIOSK_SCREEN.UNPAIRED,
  );

  onDestroy(() => kiosk.destroy());
</script>

{#if status.loading}
  <div class="flex h-full items-center justify-center">
    <Spinner class="size-16" />
  </div>
{:else if unpaired}
  <KioskPairing />
{:else if view.screen === KIOSK_SCREEN.WAIVER}
  <KioskWaiver
    {kiosk}
    passToken={view.waiver.passToken}
    name={view.waiver.name}
    email={view.waiver.email}
  />
{:else if view.screen === KIOSK_SCREEN.PASS_EMAIL}
  <KioskPassEmail {kiosk} requestId={view.requestId} />
{:else if view.screen === KIOSK_SCREEN.GUEST_PASS}
  <KioskGuestPass {kiosk} hostPassToken={view.hostPassToken} />
{:else if view.screen === KIOSK_SCREEN.EMAIL_SENT}
  <KioskEmailSent title={view.title} detail={view.detail} onDismiss={() => kiosk.reset()} />
{:else}
  <KioskScanner
    checking={view.screen === KIOSK_SCREEN.CHECKING}
    covered={view.screen === KIOSK_SCREEN.RESULT}
    onScan={(value) => kiosk.scan(value)}
    onRequestPassEmail={() => kiosk.requestPassEmail()}
  />
  {#if view.screen === KIOSK_SCREEN.RESULT}
    <div class="absolute inset-0">
      <KioskResult
        result={view.result}
        onDismiss={() => kiosk.reset()}
        onInviteGuest={(hostPassToken) => kiosk.inviteGuest(hostPassToken)}
      />
    </div>
  {/if}
{/if}
