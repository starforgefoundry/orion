import { UserError } from '$lib/errors';
import { schema, type Payment } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import {
  initialStatus,
  RELEASABLE_STATUSES,
  PAYMENT_STATUS,
  type Bill,
  type PaymentStatus,
  type PaymentType,
} from '$lib/utils/billing';
import {
  and,
  eq,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type InferInsertModel,
  type SQL,
} from 'drizzle-orm';
import { DateTime } from 'luxon';

export type PaymentCustomer = { name: string; email: string };

export type NewPayment = {
  type: PaymentType;
  status: PaymentStatus;
  customer: PaymentCustomer;
  bill: Pick<Bill, 'lineItems' | 'discounts' | 'total'>;
  organizationId?: string | null;
};

/** Safe to show the customer. */
export class PaymentError extends UserError {}

export class PaymentStateError extends PaymentError {}

const EDITABLE_STATUSES: PaymentStatus[] = [PAYMENT_STATUS.QUOTE, PAYMENT_STATUS.PENDING];

/** A bill of $0 is `paid` with no card, so it stays open for the price of the next plate. */
export function isEditable({ status, total }: Pick<Payment, 'status' | 'total'>) {
  return EDITABLE_STATUSES.includes(status) || (status === PAYMENT_STATUS.PAID && total === 0);
}

const isEditableRow = or(
  inArray(schema.payment.status, EDITABLE_STATUSES),
  and(eq(schema.payment.status, PAYMENT_STATUS.PAID), eq(schema.payment.total, 0)),
);

/** The bill did not change since the customer saw it. */
function isVersion({ quoteVersion }: Pick<Payment, 'quoteVersion'>) {
  return eq(schema.payment.quoteVersion, quoteVersion);
}

export class PaymentRepository extends BaseRepository {
  async getById(paymentId: string) {
    const [payment] = await this.db
      .select()
      .from(schema.payment)
      .where(eq(schema.payment.id, paymentId));
    return payment;
  }

  /**
   * Writes `payment` over the row with `id`, or a new row when there is none. Only a quote or an
   * unpaid bill can be overwritten.
   */
  async save(payment: NewPayment, id?: string) {
    const status = initialStatus(payment.status, payment.bill.total);
    const values = {
      type: payment.type,
      status,
      issuedDate: DateTime.now(),
      paymentDate: status === PAYMENT_STATUS.PAID ? DateTime.now() : null,
      customerName: payment.customer.name,
      customerEmail: payment.customer.email,
      lineItems: payment.bill.lineItems,
      discounts: payment.bill.discounts,
      total: payment.bill.total,
      organizationId: payment.organizationId ?? null,
      // Only payments from before Orion billing keep a Square invoice and its link.
      paymentUrl: null,
      squareInvoiceId: null,
    };

    const [result] = await this.db
      .insert(schema.payment)
      .values({ ...values, ...(id && { id }) })
      .onConflictDoUpdate({
        target: schema.payment.id,
        set: { ...values, quoteVersion: sql`${schema.payment.quoteVersion} + 1` },
        setWhere: isEditableRow,
      })
      .returning();
    if (!result) throw new PaymentStateError('This payment can no longer be changed');
    return result;
  }

  async update(paymentId: string, updates: Partial<InferInsertModel<typeof schema.payment>>) {
    const [payment] = await this.db
      .update(schema.payment)
      .set(updates)
      .where(eq(schema.payment.id, paymentId))
      .returning();
    return payment;
  }

  /**
   * Moves a payment out of `from` only if nothing else already did. With `condition`, also only if
   * the stored row agrees with it.
   */
  async transition(
    paymentId: string,
    from: PaymentStatus,
    updates: Partial<InferInsertModel<typeof schema.payment>>,
    condition?: SQL,
  ) {
    const [payment] = await this.db
      .update(schema.payment)
      .set(updates)
      .where(and(eq(schema.payment.id, paymentId), eq(schema.payment.status, from), condition))
      .returning();
    return payment;
  }

  /** Writes a new price over an editable bill. A quote must be approved again. */
  async reprice(
    payment: Payment,
    { bill, organizationId, ...wanted }: Pick<NewPayment, 'status' | 'bill' | 'organizationId'>,
  ) {
    const status = initialStatus(wanted.status, bill.total);
    const [repriced] = await this.db
      .update(schema.payment)
      .set({
        status,
        paymentDate: status === PAYMENT_STATUS.PAID ? DateTime.now() : null,
        lineItems: bill.lineItems,
        discounts: bill.discounts,
        total: bill.total,
        organizationId,
        quoteVersion: sql`${schema.payment.quoteVersion} + 1`,
      })
      .where(
        and(
          eq(schema.payment.id, payment.id),
          eq(schema.payment.status, payment.status),
          eq(schema.payment.quoteVersion, payment.quoteVersion),
        ),
      )
      .returning();
    return repriced;
  }

  /** An invoice with no link is one that Orion replaces, so its end does not cancel the bill. */
  async startInvoiceReplacement({ id }: Pick<Payment, 'id'>) {
    await this.update(id, { paymentUrl: null });
  }

  async clearInvoice({ id, status }: Pick<Payment, 'id' | 'status'>) {
    await this.transition(id, status, { squareInvoiceId: null });
  }

  async startRelease({ id }: Pick<Payment, 'id'>) {
    await this.update(id, { releaseStartedAt: DateTime.now() });
  }

  async getStoppedReleases(startedBefore: DateTime) {
    return await this.db
      .select()
      .from(schema.payment)
      .where(
        and(
          inArray(schema.payment.status, RELEASABLE_STATUSES),
          lt(schema.payment.releaseStartedAt, startedBefore),
        ),
      );
  }

  async approveQuote(payment: Payment) {
    return await this.transition(
      payment.id,
      PAYMENT_STATUS.QUOTE,
      {
        status: initialStatus(PAYMENT_STATUS.PENDING, payment.total),
        paymentDate: payment.total === 0 ? DateTime.now() : null,
      },
      isVersion(payment),
    );
  }

  async declineQuote(paymentId: string) {
    return await this.transition(paymentId, PAYMENT_STATUS.QUOTE, {
      status: PAYMENT_STATUS.CANCELED,
    });
  }

  async reopenQuote(paymentId: string) {
    return await this.transition(paymentId, PAYMENT_STATUS.PENDING, {
      status: PAYMENT_STATUS.QUOTE,
      paymentDate: null,
    });
  }

  async markPaid(paymentId: string) {
    return await this.transition(paymentId, PAYMENT_STATUS.PENDING, {
      status: PAYMENT_STATUS.PAID,
      paymentDate: DateTime.now(),
    });
  }

  /** Each try has its own key, because Square refuses a key that comes again with a new card. */
  async startCharge(payment: Payment) {
    const started = await this.transition(
      payment.id,
      PAYMENT_STATUS.PENDING,
      {
        status: PAYMENT_STATUS.PROCESSING,
        chargeKey: crypto.randomUUID(),
        chargeStartedAt: DateTime.now(),
      },
      and(isVersion(payment), isNull(schema.payment.releaseStartedAt)),
    );
    if (!started) throw new PaymentStateError('This payment is not waiting to be paid');
    return started;
  }

  /** Changes nothing when the charge ended, or got its Square payment ID, after the caller's read. */
  async updateCharge(
    { id, chargeKey, squarePaymentId }: Pick<Payment, 'id' | 'chargeKey' | 'squarePaymentId'>,
    updates: Partial<InferInsertModel<typeof schema.payment>>,
  ) {
    const [payment] = await this.db
      .update(schema.payment)
      .set(updates)
      .where(
        and(
          eq(schema.payment.id, id),
          eq(schema.payment.status, PAYMENT_STATUS.PROCESSING),
          eq(schema.payment.chargeKey, chargeKey!),
          squarePaymentId === null
            ? isNull(schema.payment.squarePaymentId)
            : eq(schema.payment.squarePaymentId, squarePaymentId),
        ),
      )
      .returning();
    return payment;
  }

  async getStoppedCharges(startedBefore: DateTime) {
    return await this.db
      .select()
      .from(schema.payment)
      .where(
        and(
          eq(schema.payment.status, PAYMENT_STATUS.PROCESSING),
          lt(schema.payment.chargeStartedAt, startedBefore),
        ),
      );
  }

  /** Square invoices only exist on payments made before Orion billing. */
  async updateInvoiceStatus(
    invoiceId: string,
    status: typeof PAYMENT_STATUS.PAID | typeof PAYMENT_STATUS.CANCELED,
  ) {
    const isOfInvoice = eq(schema.payment.squareInvoiceId, invoiceId);
    if (status === PAYMENT_STATUS.CANCELED) {
      await this.db
        .update(schema.payment)
        .set({ squareInvoiceId: null })
        .where(and(isOfInvoice, isNull(schema.payment.paymentUrl), isEditableRow));
    }
    await this.db
      .update(schema.payment)
      .set({
        status: status,
        paymentDate: status === PAYMENT_STATUS.PAID ? DateTime.now() : undefined,
      })
      .where(isOfInvoice)
      .execute();
  }
}
