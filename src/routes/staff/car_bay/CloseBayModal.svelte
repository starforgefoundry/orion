<script lang="ts">
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { CarBayBlock, CarBayRules } from '$lib/utils/car-bay';
  import BanIcon from '@lucide/svelte/icons/ban';
  import { untrack } from 'svelte';
  import ClosureFields from './ClosureFields.svelte';
  import { CarBayClosureForm } from './staff-entry.svelte';

  interface Props extends ModalProps<boolean> {
    date: string;
    startHour: number;
    blocks: () => CarBayBlock[];
    rules: CarBayRules;
  }

  let { onClose, date, startHour, blocks, rules }: Props = $props();

  const fieldId = $props.id();

  const form = untrack(() => new CarBayClosureForm({ rules, blocks }, { date, startHour }));

  async function handleSubmit() {
    if (await form.submit()) onClose(true);
  }
</script>

<ModalForm
  title="Close the Car Bay"
  icon={BanIcon}
  onClose={() => onClose()}
  submitLabel="Close Bay"
  submitIcon={BanIcon}
  canSubmit={form.fits}
  submitting={form.submitting}
  onSubmit={handleSubmit}
>
  <FormField label="Date" for="{fieldId}-date" required>
    <TextInput
      id="{fieldId}-date"
      type="date"
      bind:value={() => form.startDate, (value) => form.setStartDate(value)}
    />
  </FormField>

  <ClosureFields {form} />
  <p class="text-xs text-muted-foreground">
    Customers see closed times as unavailable. Click the closure on the schedule to reopen. To stop
    all bookings until further notice, turn off Accept Car Bay Bookings in settings.
  </p>
</ModalForm>
