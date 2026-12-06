<script lang="ts">
  import CarBayBookingFields from '$lib/frontend/components/CarBayBookingFields.svelte';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import OptionSelect, {
    type SelectOption,
  } from '$lib/frontend/components/form/OptionSelect.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import {
    CAR_BAY_TIER_NAMES,
    type CarBayBlock,
    type CarBayRules,
    type CarBayTier,
  } from '$lib/utils/car-bay';
  import CarIcon from '@lucide/svelte/icons/car';
  import CheckIcon from '@lucide/svelte/icons/check';
  import { untrack } from 'svelte';
  import { StaffBookingEntry } from './staff-entry.svelte';

  interface Props extends ModalProps<boolean> {
    date: string;
    startHour: number;
    blocks: () => CarBayBlock[];
    rules: CarBayRules;
  }

  let { onClose, date, startHour, blocks, rules }: Props = $props();

  const fieldId = $props.id();

  const entry = untrack(() => new StaffBookingEntry({ rules, blocks }, { date, startHour }));

  const tierOptions: SelectOption[] = Object.entries(CAR_BAY_TIER_NAMES).map(([value, label]) => ({
    value,
    label,
  }));

  async function handleSubmit() {
    if (await entry.submit()) onClose(true);
  }
</script>

<ModalForm
  title="Staff Booking"
  icon={CarIcon}
  onClose={() => onClose()}
  submitLabel="Add Booking"
  submitIcon={CheckIcon}
  canSubmit={entry.canSubmit}
  submitting={entry.submitting}
  onSubmit={handleSubmit}
>
  <div class="grid gap-4 sm:grid-cols-2">
    <FormField label="Type" required>
      <OptionSelect
        options={tierOptions}
        value={entry.booking.tier}
        onValueChange={(value) => (entry.booking.tier = value as CarBayTier)}
      />
    </FormField>
    <FormField label="Date" for="{fieldId}-date" required>
      <TextInput id="{fieldId}-date" type="date" bind:value={entry.booking.date} />
    </FormField>
  </div>

  <CarBayBookingFields form={entry.booking} editableSchedule collectsCustomer={false} />
  <p class="text-xs text-muted-foreground">
    The booking is in your name. It is free and has no overrun charges. Customers book and pay on
    the public form.
  </p>
</ModalForm>
