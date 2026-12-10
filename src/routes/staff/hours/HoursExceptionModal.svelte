<script lang="ts">
  import { Label } from '$lib/components/ui/label';
  import { Switch } from '$lib/components/ui/switch';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { HOURS_AREA, HOURS_AREA_NAMES, type HoursException } from '$lib/utils/hours';
  import CalendarOffIcon from '@lucide/svelte/icons/calendar-off';
  import { untrack } from 'svelte';
  import { DAY_MODE, HoursExceptionForm, type DayMode } from './exception-form.svelte';
  import PeriodsEditor from './PeriodsEditor.svelte';

  interface Props extends ModalProps<boolean> {
    exception?: HoursException;
  }

  let { onClose, exception }: Props = $props();

  const fieldId = $props.id();
  const form = untrack(() => new HoursExceptionForm(exception));

  async function handleSubmit() {
    if (await form.submit()) onClose(true);
  }
</script>

<ModalForm
  title={exception ? `Edit ${exception.name}` : 'Add Holiday Hours'}
  icon={CalendarOffIcon}
  onClose={() => onClose()}
  submitLabel="Save"
  canSubmit={form.canSubmit}
  submitting={form.submitting}
  onSubmit={handleSubmit}
>
  <FormField label="Name" for="{fieldId}-name" required description="Customers see this name.">
    <TextInput id="{fieldId}-name" bind:value={form.name} placeholder="Christmas" />
  </FormField>

  <div class="grid gap-4 sm:grid-cols-2">
    <FormField label="From" for="{fieldId}-start" required>
      <TextInput
        id="{fieldId}-start"
        type="date"
        bind:value={() => form.startDate, (value) => form.setStartDate(value)}
      />
    </FormField>
    <FormField label="Until" for="{fieldId}-end" required>
      <TextInput id="{fieldId}-end" type="date" min={form.startDate} bind:value={form.endDate} />
    </FormField>
  </div>

  <FormField label="Hours">
    <ToggleGroup.Root
      type="single"
      variant="outline"
      class="self-start"
      value={form.mode}
      onValueChange={(value) => value && (form.mode = value as DayMode)}
    >
      <ToggleGroup.Item value={DAY_MODE.CLOSED}>Closed all day</ToggleGroup.Item>
      <ToggleGroup.Item value={DAY_MODE.CUSTOM}>Special hours</ToggleGroup.Item>
    </ToggleGroup.Root>
  </FormField>

  {#if form.mode === DAY_MODE.CUSTOM}
    <PeriodsEditor
      periods={form.periods}
      label="Special hours"
      onAdd={() => form.addPeriod()}
      onRemove={(index) => form.removePeriod(index)}
    />
  {/if}

  <FormField
    label="Close for the whole period"
    description="Customers cannot book or submit requests for these areas on these days."
  >
    <div class="flex flex-col divide-y rounded-md border">
      {#each Object.values(HOURS_AREA) as area (area)}
        <Label class="flex items-center justify-between px-3 py-2.5 font-normal">
          {HOURS_AREA_NAMES[area]}
          <Switch
            checked={form.isAreaClosed(area)}
            onCheckedChange={(closed) => form.setAreaClosed(area, closed)}
          />
        </Label>
      {/each}
    </div>
  </FormField>
</ModalForm>
