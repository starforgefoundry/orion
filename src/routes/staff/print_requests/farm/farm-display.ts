import h2sPhoto from '$lib/assets/printers/h2s.png';
import p1sPhoto from '$lib/assets/printers/p1s.png';
import type { StatusDisplay, Tone } from '$lib/frontend/components/StatusBadge.svelte';
import { DATE_FORMAT, TIME_FORMAT } from '$lib/frontend/format';
import {
  PRINTER_STATUS,
  type FarmJobView,
  type FarmMaterial,
  type PrinterStatus,
  type PrinterView,
} from '$lib/remotes/dtos/print-farm.dto';
import {
  BLOCKED_REASON,
  HOLD_REASON,
  JOB_OUTCOME,
  MILLIGRAMS_PER_GRAM,
  PLATE_STATUS,
  WAITING_REASON,
  type HoldReason,
  type PlateStatus,
  type WaitingReason,
} from '$lib/utils/print-farm';
import { materialLabel } from '$lib/utils/print-materials';
import { SPACE_ZONE } from '$lib/utils/space';
import AlertIcon from '@lucide/svelte/icons/triangle-alert';
import BanIcon from '@lucide/svelte/icons/ban';
import CheckIcon from '@lucide/svelte/icons/circle-check';
import ClipboardIcon from '@lucide/svelte/icons/clipboard-check';
import ClockIcon from '@lucide/svelte/icons/clock';
import LayersIcon from '@lucide/svelte/icons/layers';
import LockIcon from '@lucide/svelte/icons/lock-keyhole';
import OfflineIcon from '@lucide/svelte/icons/wifi-off';
import PauseIcon from '@lucide/svelte/icons/circle-pause';
import PrinterIcon from '@lucide/svelte/icons/printer-3d';
import QuestionIcon from '@lucide/svelte/icons/circle-question-mark';
import StopIcon from '@lucide/svelte/icons/circle-stop';
import WrenchIcon from '@lucide/svelte/icons/wrench';
import { DateTime, Duration } from 'luxon';

export const FARM_HREF = '/staff/print_requests/farm';
export const PRINTERS_HREF = '/staff/print_requests/printers';
export const PLATE_QUEUE_HREF = `${FARM_HREF}/queue`;

export const PRINTER_PHOTO: Record<string, string> = { P1S: p1sPhoto, H2S: h2sPhoto };

const NO_VALUE = '—';

/** The badge colors of Orion are too light on their own background for small text. */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-foreground/75',
  info: 'text-sky-800 dark:text-sky-300',
  success: 'text-emerald-800 dark:text-emerald-300',
  warning: 'text-amber-800 dark:text-amber-300',
  danger: 'text-red-700 dark:text-red-300',
  primary: 'text-primary',
};

export const PLATE_DISPLAY: Record<PlateStatus, StatusDisplay> = {
  [PLATE_STATUS.HELD]: { label: 'Held', tone: 'warning', icon: LockIcon },
  [PLATE_STATUS.CHECK]: { label: 'Check printer', tone: 'warning', icon: QuestionIcon },
  [PLATE_STATUS.BLOCKED]: { label: 'Failed', tone: 'danger', icon: AlertIcon },
  [PLATE_STATUS.FAILED]: { label: 'Failed', tone: 'danger', icon: AlertIcon },
  [PLATE_STATUS.STOPPED]: { label: 'Stopped', tone: 'warning', icon: StopIcon },
  [PLATE_STATUS.PREPARING]: { label: 'Preparing', tone: 'info', icon: ClockIcon },
  [PLATE_STATUS.PRINTING]: { label: 'Printing', tone: 'info', icon: PrinterIcon },
  [PLATE_STATUS.PAUSED]: { label: 'Paused', tone: 'warning', icon: PauseIcon },
  [PLATE_STATUS.QUEUED]: { label: 'Queued', tone: 'neutral', icon: ClockIcon },
  [PLATE_STATUS.ON_BED]: { label: 'On bed', tone: 'primary', icon: LayersIcon },
  [PLATE_STATUS.DONE]: { label: 'Done', tone: 'success', icon: CheckIcon },
  [PLATE_STATUS.CANCELED]: { label: 'Canceled', tone: 'neutral', icon: BanIcon },
};

export const PRINTER_DISPLAY: Record<PrinterStatus, StatusDisplay> = {
  [PRINTER_STATUS.OFFLINE]: { label: 'Offline', tone: 'neutral', icon: OfflineIcon },
  [PRINTER_STATUS.STALE]: { label: 'Stale data', tone: 'warning', icon: OfflineIcon },
  [PRINTER_STATUS.CHECK]: PLATE_DISPLAY.check,
  [PRINTER_STATUS.ERROR]: { label: 'Error', tone: 'danger', icon: AlertIcon },
  [PRINTER_STATUS.MAINTENANCE]: { label: 'Maintenance', tone: 'neutral', icon: WrenchIcon },
  [PRINTER_STATUS.PAUSED]: PLATE_DISPLAY.paused,
  [PRINTER_STATUS.PRINTING]: PLATE_DISPLAY.printing,
  [PRINTER_STATUS.PREPARING]: PLATE_DISPLAY.preparing,
  [PRINTER_STATUS.ON_BED]: PLATE_DISPLAY.on_bed,
  [PRINTER_STATUS.CLEAR_BED]: { label: 'Clear bed', tone: 'warning', icon: LayersIcon },
  [PRINTER_STATUS.IDLE]: { label: 'Idle', tone: 'success', icon: CheckIcon },
};

/** All plates are done, and staff did not mark the request ready. */
export const CHECK_PARTS: StatusDisplay = {
  label: 'Check parts',
  tone: 'warning',
  icon: ClipboardIcon,
};

const HOLD_TEXT: Record<HoldReason, string> = {
  [HOLD_REASON.QUOTE]: 'Quote not approved',
  [HOLD_REASON.PAYMENT]: 'Await payment',
  [HOLD_REASON.MANUAL]: 'Staff hold',
};

const WAITING_TEXT: Record<WaitingReason, string | undefined> = {
  [WAITING_REASON.NO_FREE_PRINTER]: undefined,
  [WAITING_REASON.BED_NOT_CLEAR]: 'Clear bed',
  [WAITING_REASON.NEEDS_MATERIAL]: 'Load filament',
  [WAITING_REASON.PRINTER_OFFLINE]: 'Printer offline',
  [WAITING_REASON.CHECK]: 'Check printer',
};

const BLOCKED_TEXT = {
  [BLOCKED_REASON.TRANSFER_FAILED]: 'File transfer failed',
  [BLOCKED_REASON.REFUSED]: 'Printer refused the plate',
};

export function plateCount(count: number) {
  return count === 1 ? '1 plate' : `${count} plates`;
}

export function anyPrinter(model: string) {
  return `Any ${model}`;
}

/** Where a plate prints: its printer, its target, or each printer of its model. */
export function printerText({ printer, target, printerModel }: FarmJobView) {
  return (printer ?? target)?.name ?? anyPrinter(printerModel);
}

export function loadText([first, ...others]: FarmMaterial[]) {
  return others.length > 0
    ? `Load ${first.colorName} +${others.length}`
    : `Load ${materialLabel(first)}`;
}

/** Why a plate does not print. */
export function reasonText(job: FarmJobView) {
  if (job.hold) return HOLD_TEXT[job.hold];
  if (job.waiting) {
    const { missing, reason } = job.waiting;
    return missing.length > 0 ? loadText(missing) : WAITING_TEXT[reason];
  }
  if (job.problem) {
    const { blockedReason, text } = job.problem;
    return text || (blockedReason ? BLOCKED_TEXT[blockedReason] : undefined);
  }
  return job.outcome === JOB_OUTCOME.FAILED && job.outcomeActor ? 'Marked by staff' : undefined;
}

export function formatDuration(seconds: number) {
  const { hours, minutes } = Duration.fromObject({ minutes: Math.ceil(seconds / 60) }).shiftTo(
    'hours',
    'minutes',
  );
  return hours > 0 ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}m`;
}

/** The time today, or the date and the time. */
export function formatMoment(date: DateTime | null) {
  if (!date) return NO_VALUE;
  const isToday = date.hasSame(DateTime.now().setZone(SPACE_ZONE), 'day');
  return date.toFormat(isToday ? TIME_FORMAT : DATE_FORMAT.MONTH_DAY_TIME);
}

export function formatGrams(milligrams: number) {
  return `${Math.round(milligrams / MILLIGRAMS_PER_GRAM)} g`;
}

const timeLeft = (seconds: number) =>
  `${formatDuration(seconds)} left · ${DateTime.now().setZone(SPACE_ZONE).plus({ seconds }).toFormat(TIME_FORMAT)}`;

/** The line below the plate on a printer card. */
export function printerNote(printer: PrinterView): string {
  const { status, print, transfer, bed, lastReportDate, modeDate, modeNote } = printer;
  const error = printer.errors.at(0);
  switch (status) {
    case PRINTER_STATUS.OFFLINE:
      return `Last contact · ${formatMoment(lastReportDate)}`;
    case PRINTER_STATUS.STALE:
      return `Connection lost · ${lastReportDate?.toRelative() ?? NO_VALUE}`;
    case PRINTER_STATUS.CHECK:
      return `Since ${formatMoment(printer.checks[0].raisedDate)}`;
  }
  if (error) return error.actions.length > 0 ? error.text : `${error.code} · ${error.text}`;
  if (transfer) return `File transfer · ${transfer.percent}%`;
  if (print) {
    if (status === PRINTER_STATUS.PAUSED) return 'Paused';
    return print.remainingSeconds === null ? print.stage : timeLeft(print.remainingSeconds);
  }
  if (status === PRINTER_STATUS.MAINTENANCE) {
    return [`Since ${formatMoment(modeDate)}`, modeNote].filter(Boolean).join(' · ');
  }
  if (bed.state === 'clear') return 'Bed clear';
  return bed.lastPrint?.endedDate
    ? `Ended ${formatMoment(bed.lastPrint.endedDate)}`
    : 'Check the bed';
}
