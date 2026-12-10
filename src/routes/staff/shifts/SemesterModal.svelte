<script lang="ts">
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import OptionSelect from '$lib/frontend/components/form/OptionSelect.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { SemesterView } from '$lib/utils/shifts';
  import CalendarRangeIcon from '@lucide/svelte/icons/calendar-range';
  import { untrack } from 'svelte';
  import { SemesterForm } from './semester-form.svelte';

  interface Props extends ModalProps<boolean> {
    semesters: SemesterView[];
    /** The semester to edit. Without it, the modal adds a semester. */
    semester?: SemesterView;
  }

  let { onClose, semesters, semester }: Props = $props();

  const fieldId = $props.id();
  const form = untrack(() => new SemesterForm({ semester, copyFromId: semesters.at(-1)?.id }));

  async function handleSubmit() {
    if (await form.submit()) onClose(true);
  }
</script>

<ModalForm
  title={form.isEdit ? `Edit ${semester?.name}` : 'New Semester'}
  icon={CalendarRangeIcon}
  onClose={() => onClose()}
  submitLabel={form.isEdit ? 'Save' : 'Create'}
  canSubmit={form.canSubmit}
  submitting={form.submitting}
  onSubmit={handleSubmit}
>
  <FormField label="Name" for="{fieldId}-name" required>
    <TextInput id="{fieldId}-name" bind:value={form.name} placeholder="Summer 2027" />
  </FormField>

  <div class="grid gap-4 sm:grid-cols-2">
    <FormField label="First day" for="{fieldId}-start" required>
      <TextInput id="{fieldId}-start" type="date" bind:value={form.startDate} />
    </FormField>
    <FormField label="Last day" for="{fieldId}-end" required>
      <TextInput id="{fieldId}-end" type="date" min={form.startDate} bind:value={form.endDate} />
    </FormField>
  </div>

  {#if form.isEdit}
    <p class="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
      Shifts that ran to the old first or last day move with it. Shifts outside the new dates are
      removed.
    </p>
  {:else}
    <FormField
      label="Start with shifts from"
      description="Copies the weekly shifts as they are at the end of that semester."
    >
      <OptionSelect
        options={semesters.map((item) => ({ value: item.id, label: item.name }))}
        noneLabel="No shifts"
        bind:value={form.copyFromId}
      />
    </FormField>
  {/if}
</ModalForm>
