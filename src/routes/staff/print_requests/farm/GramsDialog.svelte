<script lang="ts">
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import ModalForm from '$lib/frontend/components/ModalForm.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import type { FarmJobView, JobGramsDto } from '$lib/remotes/dtos/print-farm.dto';
  import ScaleIcon from '@lucide/svelte/icons/scale';
  import { untrack } from 'svelte';
  import { GramsEditor } from './grams-editor.svelte';
  import GramsLines from './GramsLines.svelte';
  import PlateSummary from './PlateSummary.svelte';

  type Props = ModalProps & {
    job: FarmJobView;
    save: (change: Omit<JobGramsDto, 'jobId'>) => Promise<boolean>;
  };

  let { job, save, onClose }: Props = $props();

  const editor = untrack(
    () =>
      new GramsEditor(
        job.filaments,
        job.filaments.flatMap(({ filamentIndex, used }) =>
          used ? [{ filamentIndex, milligrams: used.milligrams }] : [],
        ),
      ),
  );
  let reason = $state('');
  let submitting = $state(false);

  async function submit() {
    submitting = true;
    if (await save({ use: editor.changes, reason })) onClose();
    submitting = false;
  }
</script>

<ModalForm
  title="Correct grams"
  icon={ScaleIcon}
  {onClose}
  submitLabel="Save"
  canSubmit={editor.changes.length > 0 && reason.trim() !== ''}
  {submitting}
  onSubmit={submit}
>
  <PlateSummary {job} />
  <GramsLines {editor} />
  <FormField label="Reason" for="grams-reason" required>
    <TextInput id="grams-reason" bind:value={reason} />
  </FormField>
</ModalForm>
