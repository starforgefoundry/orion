<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import { enhanceForm } from '$lib/frontend/form-submit';
  import { requestPassEmailForm } from '$lib/remotes/endpoints/onboarding.remote';
  import { toast } from 'svelte-sonner';
  import type { KioskSession } from './kiosk-session.svelte';
  import KioskFormScreen from './KioskFormScreen.svelte';

  interface Props {
    kiosk: KioskSession;
    requestId: string;
  }

  let { kiosk, requestId }: Props = $props();

  const passEmailForm = $derived(requestPassEmailForm.for(requestId));
  const submitting = $derived(passEmailForm.pending > 0);

  const enhanced = $derived(
    enhanceForm(passEmailForm, {
      onIssue: (message) => toast.error(message),
      onError: (error) => kiosk.fail(error),
      onSuccess: (result) =>
        result?.requested &&
        kiosk.emailSent(
          'Check your inbox',
          'If that email belongs to an active member, your pass is on its way.',
        ),
    }),
  );
</script>

<KioskFormScreen
  {kiosk}
  title="Email my pass"
  description="Enter the email you signed up with and we'll send your member pass."
>
  <form {...enhanced} class="flex flex-col gap-6 rounded-xl border bg-card p-6">
    <FormField label="Email" required>
      <TextInput
        {...passEmailForm.fields.email.as('email')}
        placeholder="john@example.com"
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
      Send my pass
    </Button>
  </form>
</KioskFormScreen>
