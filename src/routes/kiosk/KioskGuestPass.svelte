<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import HiddenField from '$lib/frontend/components/form/HiddenField.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import { enhanceForm } from '$lib/frontend/form-submit';
  import { HTTP_STATUS } from '$lib/http';
  import { kioskGuestPassForm } from '$lib/remotes/endpoints/kiosk.remote';
  import { isHttpError } from '@sveltejs/kit';
  import { onDestroy } from 'svelte';
  import { toast } from 'svelte-sonner';
  import type { KioskSession } from './kiosk-session.svelte';

  interface Props {
    kiosk: KioskSession;
    hostPassToken: string;
  }

  let { kiosk, hostPassToken }: Props = $props();

  const guestPassForm = $derived(kioskGuestPassForm.for(hostPassToken));
  const submitting = $derived(guestPassForm.pending > 0);

  // The member may cancel while the email is still being sent.
  let closed = false;
  onDestroy(() => (closed = true));

  const enhanced = $derived(
    enhanceForm(guestPassForm, {
      onIssue: (message) => {
        if (!closed) toast.error(message);
      },
      onError: (error) => {
        if (closed) return;
        if (isHttpError(error, HTTP_STATUS.CONFLICT)) toast.error(error.body.message);
        else kiosk.fail(error);
      },
      onSuccess: (result) => {
        if (result && !closed) kiosk.guestPassSent(result.email);
      },
    }),
  );
</script>

<div class="h-full overflow-y-auto" onpointerdown={() => kiosk.keepFormOpen()} role="presentation">
  <div class="mx-auto flex max-w-3xl flex-col gap-6 p-8">
    <header class="flex items-start justify-between gap-6">
      <div>
        <h1 class="text-4xl font-semibold">Bring a guest</h1>
        <p class="mt-2 text-xl text-muted-foreground">
          One free guest day pass each billing cycle, sent by email.
        </p>
      </div>
      <Button variant="outline" class="h-14 px-8 text-lg" onclick={() => kiosk.reset()}>
        Cancel
      </Button>
    </header>

    <form {...enhanced} class="flex flex-col gap-6 rounded-xl border bg-card p-6">
      <HiddenField field={guestPassForm.fields.hostPassToken} value={hostPassToken} />

      <FormField label="Guest Name" required>
        <TextInput
          {...guestPassForm.fields.name.as('text')}
          required
          autocomplete="off"
          autocapitalize="words"
          class="h-14 text-lg"
        />
      </FormField>
      <FormField label="Guest Email" required>
        <TextInput
          {...guestPassForm.fields.email.as('email')}
          required
          autocomplete="off"
          autocapitalize="off"
          class="h-14 text-lg"
        />
      </FormField>

      <Button
        type="submit"
        class="h-16 text-xl landscape:self-end landscape:px-12"
        disabled={submitting}
      >
        {#if submitting}<Spinner />{/if}
        Send guest pass
      </Button>
    </form>
  </div>
</div>
