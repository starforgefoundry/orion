import type { StatusDisplay } from '$lib/frontend/components/StatusBadge.svelte';
import { AUTOPLATE_STATUS_LABELS, type AutoplateStatus } from '$lib/utils/autoplate';
import type { PrintRequestStatus } from '$lib/utils/print-request';
import { Spinner } from '$lib/components/ui/spinner';
import BanIcon from '@lucide/svelte/icons/ban';
import CheckIcon from '@lucide/svelte/icons/check';
import EyeIcon from '@lucide/svelte/icons/eye';
import ListTodoIcon from '@lucide/svelte/icons/list-todo';
import PackageCheckIcon from '@lucide/svelte/icons/package-check';
import PackageOpenIcon from '@lucide/svelte/icons/package-open';
import Printer3dIcon from '@lucide/svelte/icons/printer-3d';
import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';

export const REQUEST_STATUS_DISPLAY: Record<PrintRequestStatus, StatusDisplay> = {
  in_queue: {
    label: 'Queued',
    tone: 'neutral',
    icon: ListTodoIcon,
  },
  printing: {
    label: 'Printing',
    tone: 'info',
    icon: Printer3dIcon,
  },
  done: {
    label: 'Ready',
    tone: 'success',
    icon: PackageOpenIcon,
  },
  picked_up: {
    label: 'Picked Up',
    tone: 'neutral',
    icon: PackageCheckIcon,
  },
  canceled: {
    label: 'Canceled',
    tone: 'danger',
    icon: BanIcon,
  },
};

export const AUTOPLATE_STATUS_DISPLAY: Record<AutoplateStatus, StatusDisplay> = {
  working: { label: AUTOPLATE_STATUS_LABELS.working, tone: 'info', icon: Spinner },
  ready: { label: AUTOPLATE_STATUS_LABELS.ready, tone: 'success', icon: CheckIcon },
  check: { label: AUTOPLATE_STATUS_LABELS.check, tone: 'warning', icon: EyeIcon },
  failed: { label: AUTOPLATE_STATUS_LABELS.failed, tone: 'danger', icon: TriangleAlertIcon },
  canceled: { label: AUTOPLATE_STATUS_LABELS.canceled, tone: 'neutral', icon: BanIcon },
};

/** OrcaSlicer fetches the file itself, so `path` must work without a session. */
export function orcaSlicerUrl(path: string) {
  const url = new URL(path, window.location.origin).href;
  return `orcaslicer://open?file=${encodeURIComponent(url)}`;
}
