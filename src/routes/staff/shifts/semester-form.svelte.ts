import { submitWithToast } from '$lib/frontend/form-submit';
import { saveSemester } from '$lib/remotes/endpoints/shift.remote';
import type { SemesterView } from '$lib/utils/shifts';

export class SemesterForm {
  readonly id: string | undefined;
  name = $state('');
  startDate = $state('');
  endDate = $state('');
  /** For a new semester. Empty starts it with no shifts. */
  copyFromId = $state('');
  submitting = $state(false);

  constructor(options: { semester?: SemesterView; copyFromId?: string }) {
    const { semester, copyFromId } = options;
    this.id = semester?.id;
    this.name = semester?.name ?? '';
    this.startDate = semester?.startDate ?? '';
    this.endDate = semester?.endDate ?? '';
    this.copyFromId = semester ? '' : (copyFromId ?? '');
  }

  get isEdit() {
    return this.id !== undefined;
  }

  canSubmit = $derived(
    this.name.trim() !== '' && this.startDate !== '' && this.endDate > this.startDate,
  );

  /** Resolves to whether it saved. */
  async submit() {
    this.submitting = true;
    const name = this.name.trim();
    const saved = await submitWithToast(
      () =>
        saveSemester({
          id: this.id,
          name,
          startDate: this.startDate,
          endDate: this.endDate,
          copyFromId: this.copyFromId || undefined,
        }),
      { success: `${name} saved`, error: 'Error saving the semester' },
    );
    this.submitting = false;
    return saved;
  }
}
