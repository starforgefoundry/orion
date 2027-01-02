import { modalManager } from '$lib/frontend/modal-manager.svelte';
import type { FarmJobView, PrinterSlotView, PrinterView } from '$lib/remotes/dtos/print-farm.dto';
import CameraDialog from './CameraDialog.svelte';
import CheckDialog from './CheckDialog.svelte';
import PersonalPrintDialog from './PersonalPrintDialog.svelte';
import PrinterDialog from './PrinterDialog.svelte';
import SlotDialog from './SlotDialog.svelte';
import { openRequest } from '../queue/open-request';

export function openPrinter(printerId: string) {
  void modalManager.show(PrinterDialog, { printerId });
}

export function openCamera(printerId: string) {
  void modalManager.show(CameraDialog, { printerId });
}

export function openCheck(printerId: string) {
  void modalManager.show(CheckDialog, { printerId });
}

export function openSlot(printer: PrinterView, slot: PrinterSlotView) {
  void modalManager.show(SlotDialog, { printer, slot });
}

export function openOwner(job: FarmJobView) {
  if (job.owner.kind === 'request') openRequest(job.owner.requestId);
  else void modalManager.show(PersonalPrintDialog, { job });
}
