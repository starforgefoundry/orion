<script lang="ts">
  import MailCheckIcon from '@lucide/svelte/icons/mail-check';

  interface Props {
    /** Set when a member sent a guest pass, instead of asking for their own pass. */
    guestEmail: string | null;
    onDismiss: () => void;
  }

  let { guestEmail, onDismiss }: Props = $props();
</script>

<button
  type="button"
  class="flex h-full w-full flex-col items-center justify-center gap-8 p-12 text-center"
  onclick={onDismiss}
>
  <MailCheckIcon class="size-40 text-primary" />
  <h1 class="text-6xl font-semibold">{guestEmail ? 'Guest pass sent' : 'Check your inbox'}</h1>
  <p class="max-w-3xl text-3xl text-muted-foreground">
    {#if guestEmail}
      We emailed it to {guestEmail}. Your guest scans it here to check in.
    {:else}
      If that email belongs to an active member, your pass is on its way.
    {/if}
  </p>
</button>
