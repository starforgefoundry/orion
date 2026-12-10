<script lang="ts" module>
  import type { HoursPeriod } from '$lib/utils/hours';
  import type { ShiftScope } from '$lib/utils/shifts';
  import type { ShiftChoice } from './shift-form.svelte';

  export const SHIFT_ACTION = {
    SAVE: 'SAVE',
    REMOVE: 'REMOVE',
  } as const;

  export type ShiftModalResult =
    | { action: typeof SHIFT_ACTION.SAVE; choice: ShiftChoice }
    | { action: typeof SHIFT_ACTION.REMOVE; scope: ShiftScope };

  const DATE_LABEL_FORMAT = 'EEE, MMM d';
  const WEEKDAY_FORMAT = 'EEEE';
</script>

<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as ToggleGroup from '$lib/components/ui/toggle-group';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import OptionSelect from '$lib/frontend/components/form/OptionSelect.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import Trash2Icon from '@lucide/svelte/icons/trash-2';
  import UserRoundIcon from '@lucide/svelte/icons/user-round';
  import { DateTime } from 'luxon';
  import { untrack } from 'svelte';
  import type { StaffMemberView } from '$lib/remotes/dtos/shift.dto';
  import { SHIFT_SCOPE, type DatedShift, type SemesterView } from '$lib/utils/shifts';
  import { ShiftForm } from './shift-form.svelte';

  interface Props extends ModalProps<ShiftModalResult> {
    staff: StaffMemberView[];
    semesterOn: (date: string) => SemesterView | undefined;
    shift?: DatedShift;
    date?: string;
    period?: HoursPeriod;
  }

  let { onClose, staff, semesterOn, shift, date, period }: Props = $props();

  const fieldId = $props.id();
  const formId = `${fieldId}-form`;
  const form = untrack(() => new ShiftForm({ shift, date, period }));

  const day = $derived(form.date ? DateTime.fromISO(form.date) : undefined);
  const dateLabel = $derived(day?.toFormat(DATE_LABEL_FORMAT) ?? '');
  const semester = $derived(form.date ? semesterOn(form.date) : undefined);
  const semesterEnd = $derived(
    semester ? DateTime.fromISO(semester.endDate).toFormat(DATE_LABEL_FORMAT) : '',
  );
  const isFollowing = $derived(form.scope === SHIFT_SCOPE.FOLLOWING);

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    onClose({ action: SHIFT_ACTION.SAVE, choice: form.toChoice() });
  }
</script>

<Modal
  title={form.isEdit ? 'Edit Shift' : 'Add Shift'}
  description={day?.toLocaleString(DateTime.DATE_HUGE)}
  icon={UserRoundIcon}
  onClose={() => onClose()}
>
  <form id={formId} class="flex flex-col gap-4" onsubmit={handleSubmit}>
    <FormField label="Staff" required>
      <OptionSelect
        options={staff.map((member) => ({ value: member.email, label: member.name }))}
        placeholder="Choose a person"
        bind:value={form.staffEmail}
      />
    </FormField>

    <div class="grid gap-4 sm:grid-cols-3">
      {#if !form.isEdit}
        <FormField label="Date" for="{fieldId}-date" required>
          <TextInput id="{fieldId}-date" type="date" bind:value={form.date} />
        </FormField>
      {/if}
      <FormField label="Start" for="{fieldId}-start" required>
        <TextInput id="{fieldId}-start" type="time" bind:value={form.period.start} />
      </FormField>
      <FormField label="End" for="{fieldId}-end" required>
        <TextInput id="{fieldId}-end" type="time" bind:value={form.period.end} />
      </FormField>
    </div>

    {#if form.canRepeat && day}
      <FormField label="Apply to">
        <ToggleGroup.Root
          type="single"
          variant="outline"
          class="self-start"
          value={form.scope}
          onValueChange={(value) => value && (form.scope = value as ShiftScope)}
        >
          <ToggleGroup.Item value={SHIFT_SCOPE.FOLLOWING}>
            {form.isEdit ? 'This week and after' : 'Every week'}
          </ToggleGroup.Item>
          <ToggleGroup.Item value={SHIFT_SCOPE.ONE_DATE}>Only {dateLabel}</ToggleGroup.Item>
        </ToggleGroup.Root>
      </FormField>
    {/if}

    <p class="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
      {#if !day}
        Choose a date.
      {:else if isFollowing && semester}
        Applies to every {day.toFormat(WEEKDAY_FORMAT)} from {dateLabel} to {semesterEnd}, the end
        of {semester.name}.
      {:else if isFollowing}
        {dateLabel} is not in a semester. Add a semester first, or apply this to one date only.
      {:else}
        Only {dateLabel} changes. Use this for a swap or a day off.
      {/if}
    </p>
  </form>

  {#snippet footer()}
    {#if form.isEdit}
      <Button
        variant="outline"
        class="mr-auto text-destructive"
        onclick={() => onClose({ action: SHIFT_ACTION.REMOVE, scope: form.scope })}
      >
        <Trash2Icon />
        {isFollowing ? `Remove from ${dateLabel} on` : `Remove on ${dateLabel} only`}
      </Button>
    {/if}
    <Button variant="outline" onclick={() => onClose()}>Cancel</Button>
    <Button type="submit" form={formId} disabled={!form.canSubmit || (isFollowing && !semester)}>
      Save
    </Button>
  {/snippet}
</Modal>
