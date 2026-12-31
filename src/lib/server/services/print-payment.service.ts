import type { PayPaymentDto } from '$lib/remotes/dtos/payment.dto';
import type { CreatePaymentDto } from '$lib/remotes/dtos/print-payment.dto';
import type {
  PrintRequestDto,
  RespondToQuoteDto,
  UpdatePrintRequestDiscountDto,
} from '$lib/remotes/dtos/print-request.dto';
import type { AdditionalFeeDto, HoldForPaymentDto } from '$lib/remotes/dtos/print-farm.dto';
import { NotFoundError } from '$lib/errors';
import type { Payment } from '$lib/server/db/schema';
import { DISCORD_COLOR } from '$lib/server/repositories/discord.repository';
import { isEditable, PaymentError } from '$lib/server/repositories/payment.repository';
import { BaseService, type ServiceRepositories } from '$lib/server/services/base.service';
import { runInBackground } from '$lib/server/utils/background';
import { printQueueUrl } from '$lib/server/utils/payment-links';
import { replaceInvoice, requireVersion } from '$lib/server/utils/payment';
import { emailPrintBill } from '$lib/server/utils/print-bill-email';
import {
  cancelRequestJobs,
  changeRequest,
  chargePrintRequest,
  createPlateBill,
  printBillTerms,
  replaceRequestInvoice,
} from '$lib/server/utils/print-plates';
import {
  formatCents,
  isPayableOnline,
  PAYMENT_STATUS,
  PAYMENT_TYPE,
  quoteRequiresCard,
  type PaymentStatus,
} from '$lib/utils/billing';
import { materialTypesUsed } from '$lib/utils/print-materials';
import { printBill } from '$lib/utils/print-pricing';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { DateTime } from 'luxon';

const ACTIVE_STATUSES = new Set<PaymentStatus>([PAYMENT_STATUS.QUOTE, PAYMENT_STATUS.PENDING]);
const QUOTE_ANSWERED = 'This quote has already been answered';
const CUSTOMER = 'customer';

type PrintRequestDetail = NonNullable<
  Awaited<ReturnType<ServiceRepositories['printRequestRepository']['getById']>>
>;

export class PrintPaymentError extends PaymentError {}

function requireEditable(existing: Payment | null) {
  if (!existing || isEditable(existing)) return existing;
  throw new PrintPaymentError(
    existing.status === PAYMENT_STATUS.PAID
      ? 'Payment has already been paid'
      : 'This payment can no longer be changed',
  );
}

/** A quote stays a quote until the customer answers it. */
function billStatus(request: Pick<PrintRequestDto, 'isQuote'>, existing: Payment | null) {
  const awaitingQuote = !existing || existing.status === PAYMENT_STATUS.QUOTE;
  return request.isQuote && awaitingQuote ? PAYMENT_STATUS.QUOTE : PAYMENT_STATUS.PENDING;
}

export class PrintPaymentService extends BaseService {
  private async organizationFor(billingCode: string | null | undefined) {
    if (!billingCode) return undefined;
    const code = await this.billingCodeRepository.getByCode(billingCode);
    return code?.organization ?? undefined;
  }

  async getPricingInfo(customerEmail: string, billingCode?: string) {
    const [pricing, isMember, organization] = await Promise.all([
      this.settingsRepository.getSetting('printPricing'),
      this.memberRepository.hasMembership(customerEmail, DateTime.now()),
      this.organizationFor(billingCode),
    ]);

    return { pricing, isMember, organizationName: organization?.name ?? null };
  }

  async upsertPayment(dto: CreatePaymentDto) {
    const request = await this.printRequestRepository.getById(dto.requestId);
    if (!request) throw new NotFoundError('Print request not found');
    if ((await this.printPlateRepository.getByRequests([request.id])).length > 0) {
      throw new PrintPaymentError('Orion calculates the price from the plates');
    }

    const saved = await this.savePayment(request, dto.materialCost, dto.buildPlates);
    await emailPrintBill(this, request, saved);
    return saved;
  }

  private async savePayment(request: PrintRequestDto, materialCost: number, buildPlates: number) {
    const existing = requireEditable(request.payment);
    const { bill, organization } = await this.priceRequest(request, materialCost, buildPlates);
    await replaceInvoice(this, existing);

    const payment = await this.paymentRepository.save(
      {
        type: PAYMENT_TYPE.PRINT_REQUEST,
        status: billStatus(request, existing),
        customer: { name: request.customerName, email: request.email },
        bill,
        organizationId: organization?.id,
      },
      existing?.id,
    );
    await this.printRequestRepository.update(request.id, {
      paymentId: payment.id,
      materialCost,
      buildplateCount: buildPlates,
    });
    return payment;
  }

  private async priceRequest(request: PrintRequestDto, materialCost: number, buildPlates: number) {
    const organization = await this.organizationFor(request.billingCode);
    const { pricing, ...terms } = await printBillTerms(this, {
      ...request,
      organizationId: organization?.id ?? null,
    });
    const bill = printBill(
      {
        ...terms,
        materialType: materialTypesUsed(request.material, request.files),
        materialCost,
        buildPlates,
      },
      pricing,
    );
    return { bill, organization };
  }

  /** Makes the first quote or bill from the plates. Later changes only write a new price. */
  async sendBill(requestId: string) {
    await replaceRequestInvoice(this, requestId);
    const request = await this.inTransaction(async (repositories) => {
      await changeRequest(repositories, requestId, () => createPlateBill(repositories, requestId));
      return await repositories.printRequestRepository.getById(requestId);
    });

    if (request?.payment) await emailPrintBill(this, request, request.payment);
    return request?.payment ?? null;
  }

  async setAdditionalFee({ requestId, cents }: AdditionalFeeDto) {
    await this.changeRequest(requestId, async (repositories, request) => {
      requireEditable(request.payment);
      await repositories.printRequestRepository.update(requestId, { additionalFee: cents });
    });

    // A typed bill has no plates to calculate it from, so it is saved again with the new fee.
    const updated = await this.printRequestRepository.getById(requestId);
    const hasPlates = (await this.printPlateRepository.getByRequests([requestId])).length > 0;
    if (updated?.payment && !hasPlates) {
      await this.savePayment(updated, updated.materialCost ?? 0, updated.buildplateCount ?? 1);
    }
  }

  async setHoldForPayment({ requestId, on }: HoldForPaymentDto) {
    await this.changeRequest(requestId, async (repositories) => {
      await repositories.printRequestRepository.update(requestId, { holdForPayment: on });
    });
  }

  private async changeRequest(
    id: string,
    change: (repositories: ServiceRepositories, request: PrintRequestDetail) => Promise<void>,
  ) {
    await this.inTransaction((repositories) =>
      changeRequest(repositories, id, async () => {
        const request = await repositories.printRequestRepository.getById(id);
        if (!request) throw new NotFoundError('Print request not found');
        await change(repositories, request);
      }),
    );
  }

  /** Changing the group code moves who pays, so any unpaid bill is rebuilt and resent. */
  async updatePrintRequestDiscount(id: string, dto: UpdatePrintRequestDiscountDto) {
    const request = await this.printRequestRepository.getById(id);
    if (!request) throw new NotFoundError('Print request not found');

    const newCode = dto.billingCode?.trim() || '';
    if (newCode !== '' && !(await this.billingCodeRepository.getByCode(newCode))) {
      throw new NotFoundError('Group code not found');
    }

    await this.changeRequest(id, async (repositories) => {
      await repositories.printRequestRepository.update(id, { billingCode: newCode || null });
    });

    const hasPlates = (await this.printPlateRepository.getByRequests([id])).length > 0;
    if (!hasPlates && request.payment && ACTIVE_STATUSES.has(request.payment.status)) {
      const updated = await this.printRequestRepository.getById(id);
      if (updated) {
        const saved = await this.savePayment(
          updated,
          request.materialCost ?? 0,
          request.buildplateCount ?? 1,
        );
        await emailPrintBill(this, updated, saved);
      }
    }

    return await this.printRequestRepository.getById(id);
  }

  private async requireQuote(id: string) {
    const request = await this.printRequestRepository.getById(id);
    if (!request) throw new NotFoundError('Print request not found');
    if (request.payment?.status !== PAYMENT_STATUS.QUOTE || !request.isQuote) {
      throw new PrintPaymentError(QUOTE_ANSWERED);
    }
    return { request, payment: request.payment };
  }

  async respondToQuote(dto: RespondToQuoteDto) {
    const { request, payment } = await this.requireQuote(dto.id);
    requireVersion(payment, dto.quoteVersion);

    if (!dto.approve) {
      await this.changeRequest(request.id, async (repositories) => {
        const declined = await repositories.paymentRepository.declineQuote(payment.id);
        if (!declined) throw new PrintPaymentError(QUOTE_ANSWERED);
        await repositories.printRequestRepository.update(request.id, {
          status: PRINT_REQUEST_STATUS.CANCELED,
          completionDate: DateTime.now(),
        });
        await cancelRequestJobs(repositories, request.id, CUSTOMER);
      });
      if (payment.squareInvoiceId) {
        await this.squareRepository.cancelInvoice(payment.squareInvoiceId);
      }
      return null;
    }

    const approved = await this.approveQuote(request.id, payment, dto.sourceId);

    runInBackground(
      this.sendQuoteApprovedNotification(request, payment.total),
      'send quote approved notification',
    );

    return approved;
  }

  /** Staff can change who pays while the customer is answering, so the saved row decides. */
  private async approveQuote(requestId: string, quote: Payment, sourceId: string | undefined) {
    const approved = await this.inTransaction((repositories) =>
      changeRequest(repositories, requestId, async () => {
        const answered = await repositories.paymentRepository.approveQuote(quote);
        if (!answered) throw new PrintPaymentError(QUOTE_ANSWERED);
        return answered;
      }),
    );
    if (!quoteRequiresCard(approved)) return approved;

    try {
      if (!sourceId) throw new PrintPaymentError('Pay for this quote to approve it');
      return await chargePrintRequest(this, requestId, approved, sourceId);
    } catch (error) {
      await this.paymentRepository.reopenQuote(approved.id);
      throw error;
    }
  }

  private async sendQuoteApprovedNotification(request: PrintRequestDto, total: number) {
    const { discordWebhookUrl } = await this.settingsRepository.getSetting('printRequest');
    await this.discordRepository.notify(discordWebhookUrl, {
      content: `A quote has been approved! [View in Print Queue](${printQueueUrl(request.id)})`,
      embeds: [
        {
          title: '✅ Quote Approved',
          color: DISCORD_COLOR.GREEN,
          fields: [
            { name: 'Project Name', value: request.projectName, inline: true },
            { name: 'Customer', value: request.customerName, inline: true },
            { name: 'Total', value: formatCents(total), inline: false },
          ],
          timestamp: new Date().toISOString(),
        },
      ],
    });
  }

  async payPrintRequest(dto: PayPaymentDto) {
    const request = await this.printRequestRepository.getById(dto.id);
    const payment = request?.payment;
    if (!payment || payment.status !== PAYMENT_STATUS.PENDING) {
      throw new PrintPaymentError('This print request has nothing to pay');
    }
    requireVersion(payment, dto.quoteVersion);
    if (!isPayableOnline(payment)) {
      throw new PrintPaymentError('This print request cannot be paid here');
    }

    return await chargePrintRequest(this, request.id, payment, dto.sourceId);
  }
}

export const printPaymentService = new PrintPaymentService();
