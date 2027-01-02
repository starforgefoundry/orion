import type { EnumValue } from '$lib/utils/enum';
import { errorDescription } from '$lib/frontend/form-submit';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import { cancelAutoplateJob, getAutoplateJob } from '$lib/remotes/endpoints/autoplate.remote';
import {
  getPrintRequestById,
  getPrintRequestComments,
  getPrintRequestDownloadUrl,
  updatePrintRequestDiscount,
} from '$lib/remotes/endpoints/print-request.remote';
import { AUTOPLATE_STATUS } from '$lib/utils/autoplate';
import { canReleasePayment, PAYMENT_STATUS } from '$lib/utils/billing';
import { fuckmeshUrl, opensInFuckmesh } from '$lib/utils/fuckmesh';
import { toast } from 'svelte-sonner';
import CustomerEditModal from './CustomerEditModal.svelte';
import DiscountCodeModal from './DiscountCodeModal.svelte';
import PaymentModal from './PaymentModal.svelte';
import { QuantityEditor } from './quantity-editor.svelte';
import { orcaSlicerUrl } from './utils';
import {
  cancelRequest,
  changeStatus,
  isAwaitingPayment,
  isClosed,
  sendPickupEmail,
  STATUS,
  unmarkPickedUp,
} from './request-actions';
import { RequestPlates } from './request-plates.svelte';
import { showRequestInUrl } from './request-url';

export const REQUEST_DETAIL_TABS = {
  PLATES: 'plates',
  AUTOPLATE: 'autoplate',
  FILES: 'files',
  COMMENTS: 'comments',
} as const;
export type RequestDetailTab = EnumValue<typeof REQUEST_DETAIL_TABS>;

export const BILLING_TYPE = { QUOTE: 'Quote', PAYMENT: 'Payment' } as const;

const SQUARE_INVOICE_URL = 'https://app.squareup.com/dashboard/invoices/';

export class RequestDetail {
  updatingStatus = $state(false);
  cancelingAutoplate = $state(false);
  readonly quantities = new QuantityEditor();
  readonly plates = new RequestPlates(() => this.requestId);

  readonly query = $derived(getPrintRequestById(this.requestId));
  readonly autoplate = $derived(getAutoplateJob(this.requestId));
  readonly comments = $derived(getPrintRequestComments(this.requestId));
  readonly downloadPath = $derived(getPrintRequestDownloadUrl(this.requestId));

  private selectedTab = $state<RequestDetailTab>();
  private getRequestId: () => string;
  private onClose: () => void;

  constructor(getRequestId: () => string, onClose: () => void) {
    this.getRequestId = getRequestId;
    this.onClose = onClose;
  }

  get requestId() {
    return this.getRequestId();
  }

  get request() {
    return this.query.current;
  }

  get hasAutoplate() {
    return this.autoplate.current !== null;
  }

  get defaultTab(): RequestDetailTab {
    if (this.plates.exist) return REQUEST_DETAIL_TABS.PLATES;
    return this.hasAutoplate ? REQUEST_DETAIL_TABS.AUTOPLATE : REQUEST_DETAIL_TABS.FILES;
  }

  get activeTab() {
    return this.selectedTab ?? this.defaultTab;
  }

  set activeTab(tab: RequestDetailTab) {
    this.selectedTab = tab;
  }

  get partCount() {
    return this.request?.files.reduce((total, { quantity }) => total + quantity, 0) ?? 0;
  }

  get commentCount() {
    return this.comments.current?.length ?? 0;
  }

  get downloadUrl() {
    const path = this.downloadPath.current;
    return path && new URL(path, window.location.origin).href;
  }

  get slicerUrl() {
    const url = this.downloadUrl;
    return url && orcaSlicerUrl(url);
  }

  get fuckmeshUrl() {
    const url = this.downloadUrl;
    const hasModels = this.request?.files.some((file) => opensInFuckmesh(file.fileName));
    return url && hasModels ? fuckmeshUrl(url) : undefined;
  }

  get autoplateWorking() {
    return this.autoplate.current?.status === AUTOPLATE_STATUS.WORKING;
  }

  get statusPageUrl() {
    return `/print_request/status/${this.requestId}`;
  }

  get squareInvoiceUrl() {
    const invoiceId = this.request?.payment?.squareInvoiceId;
    return invoiceId ? `${SQUARE_INVOICE_URL}${invoiceId}` : undefined;
  }

  get billingType() {
    const request = this.request;
    const quoteNotSent = !request?.payment || request.payment.status === PAYMENT_STATUS.QUOTE;
    return request?.isQuote && quoteNotSent ? BILLING_TYPE.QUOTE : BILLING_TYPE.PAYMENT;
  }

  get canEditPayment() {
    const request = this.request;
    return (
      !!request?.payment &&
      request.status !== STATUS.CANCELED &&
      request.payment.status !== PAYMENT_STATUS.PAID &&
      request.payment.status !== PAYMENT_STATUS.CANCELED
    );
  }

  /** The form of the payment is only for a request with no plates. */
  get canTypePayment() {
    return !this.plates.exist && (this.canEditPayment || this.canCreatePayment);
  }

  get canCreatePayment() {
    const request = this.request;
    return !!request && !request.payment && request.status !== STATUS.CANCELED;
  }

  /** Orion makes the price of the plates, so staff only send it. */
  get canSendBill() {
    const request = this.request;
    return (
      this.plates.exist &&
      !!this.plates.data?.feeEditable &&
      !!request &&
      !isClosed(request) &&
      request.payment?.status !== PAYMENT_STATUS.CANCELED
    );
  }

  get canHoldForPayment() {
    return this.canSendBill && this.billingType === BILLING_TYPE.PAYMENT;
  }

  /** Each plate is done, and staff did not look at the parts. */
  get needsCheck() {
    return this.request?.status === STATUS.PRINTING && this.plates.allDone;
  }

  get canCancel() {
    const request = this.request;
    return (
      !!request &&
      !isClosed(request) &&
      request.status !== STATUS.DONE &&
      (!request.payment || canReleasePayment(request.payment))
    );
  }

  get readyForPickup() {
    return this.request?.status === STATUS.DONE;
  }

  get pickedUp() {
    return this.request?.status === STATUS.PICKED_UP;
  }

  get awaitingPayment() {
    return !!this.request && isAwaitingPayment(this.request);
  }

  get quoteNotice() {
    const request = this.request;
    if (!request?.isQuote || request.status === STATUS.CANCELED) return undefined;
    if (!request.payment) {
      return {
        title: 'Quote requested',
        description: 'Create a quote for the customer to approve before printing.',
      };
    }
    if (request.payment.status === PAYMENT_STATUS.QUOTE) {
      return {
        title: 'Quote sent, awaiting approval',
        description: 'Hold off on printing until the customer approves the quote.',
      };
    }
    return undefined;
  }

  get hasFooterActions() {
    return (
      this.canCancel ||
      this.canSendBill ||
      this.canTypePayment ||
      this.readyForPickup ||
      this.pickedUp
    );
  }

  close() {
    showRequestInUrl(null);
    this.onClose();
  }

  /** Closes the dialog for a link to a different page. */
  leave() {
    this.onClose();
  }

  async markReady() {
    if (this.request) await changeStatus(this.request, STATUS.DONE);
  }

  async sendBill() {
    if (this.request) await this.plates.sendBill(this.billingType, this.request.email);
  }

  async markPickedUp() {
    if (!this.request) return;

    this.updatingStatus = true;
    try {
      if (await changeStatus(this.request, STATUS.PICKED_UP)) this.close();
    } finally {
      this.updatingStatus = false;
    }
  }

  async unmarkPickedUp() {
    if (this.request) await unmarkPickedUp(this.request);
  }

  async cancel() {
    if (this.request && (await cancelRequest(this.request))) this.close();
  }

  async sendPickupReminder() {
    await sendPickupEmail(this.requestId);
  }

  async cancelAutoplate() {
    this.cancelingAutoplate = true;
    try {
      await cancelAutoplateJob(this.requestId);
    } catch (error) {
      toast.error('Failed to cancel Autoplate', { description: errorDescription(error) });
    } finally {
      this.cancelingAutoplate = false;
    }
  }

  editQuantities() {
    if (this.request) this.quantities.start(this.request.files);
  }

  async saveQuantities() {
    await this.quantities.save(this.requestId);
  }

  openPayment() {
    const request = this.request;
    if (!request) return;

    modalManager.show(PaymentModal, {
      request,
      billingType: this.billingType,
      ...(this.canEditPayment && {
        prefill: {
          buildPlates: request.buildplateCount ?? 1,
          materialCost: request.materialCost ?? 0,
        },
        isEdit: true,
      }),
    });
  }

  editCustomer() {
    const request = this.request;
    if (!request) return;

    modalManager.show(CustomerEditModal, {
      requestId: request.id,
      currentName: request.customerName,
      currentEmail: request.email,
    });
  }

  editDiscountCode() {
    const request = this.request;
    if (!request) return;

    const id = request.id;
    modalManager.show(DiscountCodeModal, {
      currentCode: request.billingCode ?? '',
      onSave: async (code: string) => {
        try {
          await updatePrintRequestDiscount({ id, billingCode: code });
          toast.success('Discount code updated', {
            description: code ? `Billing code set to "${code}".` : 'Billing code removed.',
          });
        } catch (error) {
          toast.error('Failed to update discount code', {
            description: errorDescription(error),
          });
        }
      },
    });
  }
}

export type PrintRequestDetail = NonNullable<RequestDetail['request']>;
export type AutoplateResult = NonNullable<RequestDetail['autoplate']['current']>;
