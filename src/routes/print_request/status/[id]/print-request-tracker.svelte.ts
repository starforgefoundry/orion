import { submitWithToast } from '$lib/frontend/form-submit';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import {
  getPrintRequestStatus,
  payPrintRequest,
  respondToPrintRequestQuote,
} from '$lib/remotes/endpoints/print-request.remote';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { toast } from 'svelte-sonner';

export class PrintRequestTracker {
  readonly query;
  readonly request;
  readonly payment;
  readonly isCanceled;
  responding = $state(false);

  constructor(private readonly id: string) {
    this.query = getPrintRequestStatus(id);
    this.request = $derived(this.query.current);
    this.payment = $derived(this.request?.payment);
    this.isCanceled = $derived(this.request?.status === PRINT_REQUEST_STATUS.CANCELED);
  }

  private get quoteVersion() {
    return this.payment?.quoteVersion ?? 0;
  }

  async approve() {
    await this.respond(true, { success: 'Quote approved', error: 'Could not approve the quote' });
  }

  async approveAndPay(sourceId: string) {
    const { id, quoteVersion } = this;
    await this.send(() =>
      respondToPrintRequestQuote({ id, approve: true, quoteVersion, sourceId }),
    );
    toast.success('Quote approved and paid. Thank you!');
  }

  async decline() {
    const confirmed = await modalManager.confirm({
      title: 'Cancel Print Request',
      prompt: 'Are you sure you want to cancel this print request? This cannot be undone.',
      confirmText: 'Cancel Request',
      cancelText: 'Keep Request',
      variant: 'destructive',
    });
    if (!confirmed) return;

    await this.respond(false, {
      success: 'Print request canceled',
      error: 'Could not cancel the request',
    });
  }

  async pay(sourceId: string) {
    const { id, quoteVersion } = this;
    await this.send(() => payPrintRequest({ id, quoteVersion, sourceId }));
    toast.success('Payment received. Thank you!');
  }

  /** The server refuses an old price, so the page then shows the new one. */
  private async send<T>(answer: () => Promise<T>) {
    try {
      return await answer();
    } catch (error) {
      await this.query.refresh();
      throw error;
    }
  }

  private async respond(approve: boolean, messages: { success: string; error: string }) {
    this.responding = true;
    const { id, quoteVersion } = this;
    await submitWithToast(
      () => this.send(() => respondToPrintRequestQuote({ id, approve, quoteVersion })),
      messages,
    );
    this.responding = false;
  }
}
