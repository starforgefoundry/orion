import { submitWithToast } from '$lib/frontend/form-submit';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import {
  deleteHoursException,
  getNeedsAttention,
  getSpaceHours,
  getSquareHoursSync,
  syncHoursToSquare,
} from '$lib/remotes/endpoints/hours.remote';
import { dayHours, type HoursException } from '$lib/utils/hours';
import { SPACE_ZONE, spaceDate } from '$lib/utils/space';
import { DateTime } from 'luxon';
import HoursExceptionModal from './HoursExceptionModal.svelte';
import NeedsAttentionModal from './NeedsAttentionModal.svelte';

const PREVIEW_DAYS = 7;

export class HoursPage {
  readonly today = spaceDate(DateTime.now());
  readonly hours = getSpaceHours();
  readonly squareSync = getSquareHoursSync();
  readonly needsAttention = getNeedsAttention();
  syncing = $state(false);

  needsAttentionCount = $derived(
    (this.needsAttention.current?.carBay.length ?? 0) +
      (this.needsAttention.current?.classes.length ?? 0),
  );

  upcomingExceptions = $derived(this.hours.current?.exceptions ?? []);

  nextDays = $derived.by(() => {
    const current = this.hours.current;
    if (!current) return [];
    return Array.from({ length: PREVIEW_DAYS }, (_, offset) =>
      dayHours(
        current.weekly,
        current.exceptions,
        DateTime.fromISO(this.today, { zone: SPACE_ZONE }).plus({ days: offset }).toISODate()!,
      ),
    );
  });

  async syncNow() {
    this.syncing = true;
    await submitWithToast(() => syncHoursToSquare(), {
      success: 'Hours sent to Square',
      error: 'Error sending hours to Square',
    });
    this.syncing = false;
  }

  showNeedsAttention() {
    const conflicts = this.needsAttention.current;
    if (conflicts) modalManager.show(NeedsAttentionModal, { conflicts });
  }

  addException() {
    modalManager.show(HoursExceptionModal, {});
  }

  editException(exception: HoursException) {
    modalManager.show(HoursExceptionModal, { exception });
  }

  async deleteException(exception: HoursException) {
    const confirmed = await modalManager.confirm({
      title: `Remove ${exception.name}?`,
      prompt: 'The regular hours apply again on these days. Car bay closures for it are removed.',
      confirmText: 'Remove',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await submitWithToast(() => deleteHoursException({ id: exception.id }), {
      success: `${exception.name} removed`,
      error: 'Error removing holiday hours',
    });
  }
}
