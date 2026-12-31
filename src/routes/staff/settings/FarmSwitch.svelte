<script lang="ts">
  import { Switch } from '$lib/components/ui/switch';
  import { submitWithToast } from '$lib/frontend/form-submit';
  import { modalManager } from '$lib/frontend/modal-manager.svelte';
  import { getFarmSettings, setFarmSettings } from '$lib/remotes/endpoints/farm-settings.remote';

  const settings = getFarmSettings();

  async function setEnabled(enabled: boolean) {
    const confirmed = await modalManager.confirm({
      title: enabled ? 'Use OrionFarm?' : 'Use Bambuddy?',
      prompt: enabled ? 'Bambuddy stops for Orion.' : 'OrionFarm stops for Orion.',
      confirmText: enabled ? 'Use OrionFarm' : 'Use Bambuddy',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await submitWithToast(() => setFarmSettings({ enabled }), {
      success: enabled ? 'OrionFarm is on' : 'OrionFarm is off',
      error: 'Failed to change OrionFarm',
    });
  }
</script>

<label
  class="flex cursor-pointer items-center justify-between rounded-xl border bg-card p-4 text-base font-semibold sm:px-6"
>
  OrionFarm
  <Switch
    disabled={!settings.current}
    bind:checked={() => settings.current?.enabled ?? false, setEnabled}
  />
</label>
