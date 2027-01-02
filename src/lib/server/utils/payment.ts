import { ConflictError } from '$lib/errors';
import type { Payment } from '$lib/server/db/schema';
import {
  isEditable,
  PaymentError,
  PaymentStateError,
  type NewPayment,
  type PaymentRepository,
} from '$lib/server/repositories/payment.repository';
import type { SettingsRepository } from '$lib/server/repositories/settings.repository';
import type { SquareRepository } from '$lib/server/repositories/square.repository';
import { SQUARE_CURRENCY, SQUARE_PAYMENT_STATUS, squareOrderLines } from '$lib/server/utils/square';
import { lineItemsTotal, PAYMENT_STATUS } from '$lib/utils/billing';
import { runInBackground } from '$lib/server/utils/background';
import { DateTime } from 'luxon';

export class PaymentDeclinedError extends PaymentError {
  constructor(options?: ErrorOptions) {
    super('Payment failed. Please check your card details and try again.', options);
  }
}

/** The bill stays `processing` until Square answers. */
export class PaymentUnknownError extends PaymentError {
  constructor(options?: ErrorOptions) {
    super(
      'Square did not confirm your payment yet. Do not pay again. Check this page in a few minutes.',
      options,
    );
  }
}

const REFUND_KEY_PREFIX = 'refund-';
const PAYMENT_CHANGED_MESSAGE = 'This payment changed while it was being canceled. Try again.';

const CHARGING_MESSAGE = 'A card is being charged for this payment. Try again in a few minutes.';
/** Square releases a hold by itself after this time, also when Orion never got its payment ID. */
const HOLD_DURATION = 'PT1H';
const RELEASE_HOLD = 'release a card hold';
const NO_CHARGE = {
  status: PAYMENT_STATUS.PENDING,
  chargeKey: null,
  chargeStartedAt: null,
  squareOrderId: null,
  squarePaymentId: null,
};

function discountTotal(payment: Pick<Payment, 'discounts'>) {
  return payment.discounts.reduce((total, discount) => total + discount.amount, 0);
}

export type PaymentRepositories = {
  paymentRepository: PaymentRepository;
  squareRepository: SquareRepository;
  settingsRepository: SettingsRepository;
};

/**
 * Cancels an unpaid bill, and any Square invoice a pre-Orion payment was sent as. Only cancels
 * from the status the caller read, so a checkout that started charging since then wins. Invoices
 * cannot be paid through Orion checkout, so canceling one in Square first cannot race a charge.
 */
export async function cancelPayment(repos: PaymentRepositories, payment: Payment) {
  if (payment.status === PAYMENT_STATUS.CANCELED) return payment;
  if (payment.squareInvoiceId) {
    await repos.squareRepository.cancelInvoice(payment.squareInvoiceId);
  }
  const canceled = await repos.paymentRepository.transition(payment.id, payment.status, {
    status: PAYMENT_STATUS.CANCELED,
  });
  if (canceled) return canceled;

  // Square's invoice.canceled webhook can land before this update does.
  const current = await repos.paymentRepository.getById(payment.id);
  if (current?.status === PAYMENT_STATUS.CANCELED) return current;
  throw new PaymentStateError(PAYMENT_CHANGED_MESSAGE);
}

/** Bills from before Orion billing were sent as Square invoices, which must not stay payable. */
export async function replaceInvoice(repos: PaymentRepositories, payment: Payment | null) {
  if (!payment?.squareInvoiceId || !isEditable(payment)) return;
  await repos.paymentRepository.startInvoiceReplacement(payment);
  await repos.squareRepository.cancelInvoice(payment.squareInvoiceId);
  await repos.paymentRepository.clearInvoice(payment);
}

/**
 * Holds the amount on the card without taking it, so a booking that falls through can be
 * voided instead of refunded. The payment stays pending until `capturePayment`.
 */
export async function authorizePayment(
  repos: PaymentRepositories,
  payment: NewPayment,
  sourceId: string,
) {
  const created = await repos.paymentRepository.save({
    ...payment,
    status: PAYMENT_STATUS.PENDING,
  });
  if (created.status === PAYMENT_STATUS.PAID) return created;

  const key = crypto.randomUUID();
  const ids = await holdCard(repos, created, key, sourceId).catch(async (error) => {
    runInBackground(repos.squareRepository.cancelPaymentByKey(key), RELEASE_HOLD);
    await repos.paymentRepository.update(created.id, { status: PAYMENT_STATUS.CANCELED });
    throw error;
  });
  return await repos.paymentRepository.update(created.id, ids);
}

export async function capturePayment(repos: PaymentRepositories, payment: Payment) {
  if (!payment.squarePaymentId) return payment;
  const started = await repos.paymentRepository.startCharge(payment);
  const ended = await endCharge(repos, started).catch((error) => {
    console.error(`No result yet for the charge of payment ${payment.id}:`, error);
    return started;
  });
  if (ended.status === PAYMENT_STATUS.PENDING) {
    await repos.paymentRepository.update(payment.id, { status: PAYMENT_STATUS.CANCELED });
    throw new PaymentDeclinedError();
  }
  return ended;
}

export async function voidPayment(repos: PaymentRepositories, payment: Payment) {
  if (payment.squarePaymentId) {
    await repos.squareRepository.cancelPayment(payment.squarePaymentId);
  }
  return await repos.paymentRepository.update(payment.id, { status: PAYMENT_STATUS.CANCELED });
}

/** The customer answers the price that the page showed, not a price that changed since then. */
export function requireVersion(payment: Payment, quoteVersion: number) {
  if (payment.quoteVersion !== quoteVersion) {
    throw new ConflictError('The price changed. Check the new price, then try again.');
  }
}

/**
 * Charges the card for a payment the customer was asked to pay. The card is held first, and only the
 * hold with the stored payment ID is captured. So a lost answer cannot take the money two times.
 */
export async function chargePayment(
  repos: PaymentRepositories,
  payment: Payment,
  sourceId: string,
) {
  const started = await repos.paymentRepository.startCharge(payment);
  const ids = await holdCard(repos, started, started.chargeKey!, sourceId).catch(async (error) => {
    await endCharge(repos, started).catch((cause) => {
      console.error(`Could not release the card for payment ${payment.id}:`, cause);
    });
    throw error;
  });

  const held = await repos.paymentRepository.updateCharge(started, ids);
  if (!held) {
    runInBackground(repos.squareRepository.cancelPayment(ids.squarePaymentId), RELEASE_HOLD);
    throw new PaymentDeclinedError();
  }

  const ended = await endCharge(repos, held).catch((error) => {
    throw new PaymentUnknownError({ cause: error });
  });
  if (ended.status !== PAYMENT_STATUS.PAID) throw new PaymentDeclinedError();
  return ended;
}

/** Finishes a charge that started: paid when Square has the money, and open again when not. */
export async function endCharge(repos: PaymentRepositories, payment: Payment): Promise<Payment> {
  const isPaid = await takeHeldMoney(repos.squareRepository, payment);
  const ended = await repos.paymentRepository.updateCharge(
    payment,
    isPaid ? { status: PAYMENT_STATUS.PAID, paymentDate: DateTime.now() } : NO_CHARGE,
  );
  return ended ?? (await repos.paymentRepository.getById(payment.id));
}

/** Square completes and cancels only a payment that is `APPROVED`, so one of the two wins. */
async function takeHeldMoney(square: SquareRepository, payment: Payment) {
  const { id, chargeKey, squarePaymentId } = payment;
  if (!squarePaymentId) {
    // Orion takes only a hold with a stored ID, so a refusal here cannot lose money.
    await square.cancelPaymentByKey(chargeKey!).catch((error) => {
      console.error(`Could not release the card hold of payment ${id}:`, error);
    });
    return false;
  }

  const completed = await square.completePayment(squarePaymentId).catch(() => undefined);
  const { status } = completed ?? (await square.getPayment(squarePaymentId)) ?? {};
  switch (status) {
    case SQUARE_PAYMENT_STATUS.COMPLETED:
      return true;
    case SQUARE_PAYMENT_STATUS.APPROVED:
      await square.cancelPayment(squarePaymentId);
      return false;
    case SQUARE_PAYMENT_STATUS.CANCELED:
    case SQUARE_PAYMENT_STATUS.FAILED:
      return false;
    default:
      throw new Error(`Square payment ${squarePaymentId} has the status ${status}`);
  }
}

/** The Square payment that took the money, including one made by paying a pre-Orion invoice. */
async function squarePaymentIdFor(repos: PaymentRepositories, payment: Payment) {
  if (payment.squarePaymentId || !payment.squareInvoiceId) return payment.squarePaymentId;
  const paymentId = await repos.squareRepository.getInvoicePaymentId(payment.squareInvoiceId);
  if (!paymentId) {
    throw new PaymentStateError(
      'Could not find the Square payment for this invoice. Refund it in Square instead.',
    );
  }
  return paymentId;
}

/**
 * Refunds in Square before marking the payment refunded, so a refund Square refuses changes
 * nothing. Square treats repeats of one payment's refund key as the same refund, so racing
 * cancels return the money once.
 */
export async function refundPayment(repos: PaymentRepositories, payment: Payment) {
  if (payment.status === PAYMENT_STATUS.PROCESSING) throw new PaymentStateError(CHARGING_MESSAGE);
  if (payment.status !== PAYMENT_STATUS.PAID) return false;
  const squarePaymentId = payment.total > 0 ? await squarePaymentIdFor(repos, payment) : null;

  if (squarePaymentId) {
    await repos.squareRepository.refundPayment(
      squarePaymentId,
      payment.total,
      `${REFUND_KEY_PREFIX}${payment.id}`,
    );
  }
  await repos.paymentRepository.transition(payment.id, PAYMENT_STATUS.PAID, {
    status: PAYMENT_STATUS.REFUNDED,
    refundedDate: DateTime.now(),
  });
  return true;
}

async function holdCard(
  repos: PaymentRepositories,
  payment: Payment,
  idempotencyKey: string,
  sourceId: string,
) {
  const charged = lineItemsTotal(payment.lineItems) - discountTotal(payment);
  if (charged !== payment.total) {
    throw new Error(`Payment ${payment.id} line items do not add up to its total`);
  }

  const { locationId } = await repos.settingsRepository.getSetting('printRequestSquare');
  const customer = await repos.squareRepository.upsertCustomer(
    payment.customerName,
    payment.customerEmail,
  );
  const order = await repos.squareRepository.createOrder({
    idempotencyKey: crypto.randomUUID(),
    order: {
      locationId,
      customerId: customer.id,
      referenceId: payment.id,
      ...squareOrderLines(payment.lineItems, payment.discounts),
    },
  });
  if (!order?.id) throw new Error('Failed to create order in Square');

  const squarePayment = await repos.squareRepository
    .createPayment({
      sourceId,
      idempotencyKey,
      amountMoney: { amount: BigInt(payment.total), currency: SQUARE_CURRENCY },
      orderId: order.id,
      locationId,
      customerId: customer.id,
      buyerEmailAddress: payment.customerEmail || undefined,
      autocomplete: false,
      delayDuration: HOLD_DURATION,
    })
    .catch((error) => {
      throw new PaymentDeclinedError({ cause: error });
    });
  if (!squarePayment?.id || squarePayment.status !== SQUARE_PAYMENT_STATUS.APPROVED) {
    throw new PaymentDeclinedError();
  }

  return { squareOrderId: order.id, squarePaymentId: squarePayment.id };
}
