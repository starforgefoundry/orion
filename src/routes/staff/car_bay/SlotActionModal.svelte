<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { DATE_FORMAT, TIME_FORMAT } from '$lib/frontend/format';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { SPACE_ZONE } from '$lib/utils/space';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CarIcon from '@lucide/svelte/icons/car';
  import { DateTime } from 'luxon';
  import { SLOT_ACTION, type SlotAction } from './staff-entry.svelte';

  interface Props extends ModalProps<SlotAction> {
    date: string;
    startHour: number;
  }

  let { onClose, date, startHour }: Props = $props();

  const slot = $derived(DateTime.fromISO(date, { zone: SPACE_ZONE }).set({ hour: startHour }));
</script>

<Modal
  title={`${slot.toFormat(DATE_FORMAT.WEEKDAY_MONTH_DAY)}, ${slot.toFormat(TIME_FORMAT)}`}
  icon={CarIcon}
  size="sm"
  onClose={() => onClose()}
>
  <div class="flex flex-col gap-2">
    <Button onclick={() => onClose(SLOT_ACTION.BOOK)}>
      <CarIcon />
      Staff Booking
    </Button>
    <Button variant="outline" onclick={() => onClose(SLOT_ACTION.CLOSE)}>
      <BanIcon />
      Close Bay
    </Button>
  </div>
</Modal>
