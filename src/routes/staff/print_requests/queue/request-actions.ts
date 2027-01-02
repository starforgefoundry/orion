import { modalManager } from '$lib/frontend/modal-manager.svelte';
import type { PrintRequestDto } from '$lib/remotes/dtos/print-request.dto';
import {
  getPrintRequestById,
  getPrintRequests,
  sendPickupNotification,
  updatePrintRequestStatus,
} from '$lib/remotes/endpoints/print-request.remote';
import { PAYMENT_STATUS } from '$lib/utils/billing';
import { PRINT_REQUEST_STATUS, type PrintRequestStatus } from '$lib/utils/print-request';
import { isHttpError } from '@sveltejs/kit';
import { toast } from 'svelte-sonner';

const CONFLICT = 409;

export const STATUS = PRINT_REQUEST_STATUS;

export const STATUS_LABELS: Record<PrintRequestStatus, string> = {
  in_queue: 'Print Queue',
  printing: 'Printing',
  done: 'Ready for Pickup',
  picked_up: 'Picked Up',
  canceled: 'Canceled',
};

type RequestSummary = Pick<PrintRequestDto, 'id' | 'status' | 'payment'>;

export function isAwaitingPayment(request: RequestSummary) {
  return !!request.payment && request.payment.status !== PAYMENT_STATUS.PAID;
}

export function isClosed(request: RequestSummary) {
  return request.status === STATUS.CANCELED || request.status === STATUS.PICKED_UP;
}

export async function changeStatus(request: RequestSummary, status: PrintRequestStatus) {
  if (status === request.status) return false;

  if (status === STATUS.PICKED_UP && isAwaitingPayment(request)) {
    toast.error('Payment required', {
      description: 'Mark the payment as paid before marking this request picked up.',
    });
    return false;
  }

  if (status === STATUS.DONE) {
    const confirmed = await modalManager.confirm({
      title: 'Mark as Ready',
      prompt: 'Is this print complete and ready for pickup?',
      confirmText: 'Mark Ready',
    });
    if (!confirmed) return false;
  }

  try {
    await sendStatus(request, status);
    return true;
  } catch (error) {
    if (status === STATUS.DONE && isHttpError(error, CONFLICT)) {
      return await markUnfinishedReady(request, error.body.message);
    }
    reportStatusError(error);
    return false;
  }
}

function sendStatus({ id }: RequestSummary, status: PrintRequestStatus, confirmUnfinished = false) {
  return updatePrintRequestStatus({ id, status, confirmUnfinished }).updates(
    getPrintRequests().withOverride((current) =>
      current.map((item) => (item.id === id ? { ...item, status } : item)),
    ),
    getPrintRequestById(id),
  );
}

function reportStatusError(error: unknown) {
  toast.error('Failed to update print request status.', {
    description: isHttpError(error, CONFLICT) ? error.body.message : undefined,
  });
}

/** The server refuses "ready" while a plate is not done, until staff confirm it. */
async function markUnfinishedReady(request: RequestSummary, reason: string) {
  const confirmed = await modalManager.confirm({
    title: 'Mark as Ready?',
    prompt: `${reason}.`,
    confirmText: 'Mark Ready',
    variant: 'destructive',
  });
  if (!confirmed) return false;

  try {
    await sendStatus(request, STATUS.DONE, true);
    return true;
  } catch (error) {
    reportStatusError(error);
    return false;
  }
}

export async function unmarkPickedUp(request: RequestSummary) {
  const confirmed = await modalManager.confirm({
    title: 'Unmark Picked Up',
    prompt: 'Move this print request back to Ready for Pickup?',
    confirmText: 'Unmark',
  });
  if (!confirmed) return false;

  try {
    await updatePrintRequestStatus({ id: request.id, status: STATUS.DONE }).updates(
      getPrintRequestById(request.id),
    );
    return true;
  } catch {
    toast.error('Failed to update print request status.');
    return false;
  }
}

export async function cancelRequest(request: RequestSummary) {
  const confirmed = await modalManager.confirm({
    title: 'Cancel Print Request',
    prompt:
      request.payment?.status === PAYMENT_STATUS.PAID
        ? 'Are you sure you want to cancel this print request? The payment will be refunded. This action cannot be undone.'
        : 'Are you sure you want to cancel this print request? This action cannot be undone.',
    confirmText: 'Cancel Request',
    cancelText: 'Keep Request',
    variant: 'destructive',
  });

  if (!confirmed) return false;

  try {
    await updatePrintRequestStatus({ id: request.id, status: STATUS.CANCELED }).updates(
      getPrintRequestById(request.id),
    );
    return true;
  } catch {
    toast.error('Failed to cancel print request.');
    return false;
  }
}

export async function sendPickupEmail(requestId: string) {
  try {
    await sendPickupNotification(requestId);
    toast.success('Pickup notification sent');
  } catch {
    toast.error('Failed to send pickup notification.');
  }
}
