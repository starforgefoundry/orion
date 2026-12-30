<script lang="ts">
  import { Switch } from '$lib/components/ui/switch';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import HiddenField from '$lib/frontend/components/form/HiddenField.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import { initForm } from '$lib/frontend/components/form/utils.svelte';
  import { enhanceWithToast } from '$lib/frontend/form-submit';
  import { autoplateSettingsForm } from '$lib/remotes/endpoints/settings.remote';

  interface Props {
    autoplateSettings: {
      serverUrl: string;
      hasApiKey: boolean;
      notifyAfter: boolean;
    };
    formId?: string;
  }

  const { autoplateSettings, formId = 'autoplate-settings' }: Props = $props();

  initForm(autoplateSettingsForm, () => ({
    serverUrl: autoplateSettings.serverUrl,
    apiKey: '',
    notifyAfter: autoplateSettings.notifyAfter,
  }));

  let notifyAfter = $derived(autoplateSettings.notifyAfter);
</script>

<form
  id={formId}
  {...enhanceWithToast(autoplateSettingsForm, {
    success: 'Autoplate settings saved',
    error: 'Error saving settings',
  })}
>
  <div class="flex flex-col gap-5">
    <FormField label="Server URL" required>
      <TextInput
        {...autoplateSettingsForm.fields.serverUrl.as('text')}
        placeholder="https://autoplate.example.com"
      />
    </FormField>

    <FormField label="API Key">
      <TextInput
        {...autoplateSettingsForm.fields.apiKey.as('password')}
        placeholder={autoplateSettings.hasApiKey ? '••••••••' : ''}
      />
    </FormField>

    <FormField
      label="Send Discord Notification After Autoplate"
      for="notify-after-autoplate"
      description="When enabled, the Discord message about a new print request waits for Autoplate and includes its result. It is also sent if Autoplate fails or is canceled. When disabled, the message is sent as soon as the request arrives."
    >
      <Switch id="notify-after-autoplate" bind:checked={notifyAfter} />
      <HiddenField field={autoplateSettingsForm.fields.notifyAfter} value={notifyAfter} />
    </FormField>
  </div>
</form>
