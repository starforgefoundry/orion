export const CENTS_PER_DOLLAR = 100;
const PERCENT = 100;

import type { EnumValue } from './enum.ts';

export const PAYMENT_TYPE = {
  PRINT_REQUEST: 'print_request',
  CLASS_BOOKING: 'class_booking',
  CAR_BAY_BOOKING: 'car_bay_booking',
  CAR_BAY_OVERRUN: 'car_bay_overrun',
  ORG_CHARGE: 'org_charge',
  BALANCE: 'balance',
  SERVICE_REQUEST: 'service_request',
} as const;
export type PaymentType = EnumValue<typeof PAYMENT_TYPE>;

export const PAYMENT_STATUS = {
  QUOTE: 'quote',
  PENDING: 'pending',
  /** A card is being charged right now, so nothing else may charge or re-price it. */
  PROCESSING: 'processing',
  PAID: 'paid',
  CANCELED: 'canceled',
  REFUNDED: 'refunded',
} as const;
export type PaymentStatus = EnumValue<typeof PAYMENT_STATUS>;

/** Amounts are in cents. */
export type BillingLineItem = {
  name: string;
  quantity: number;
  unitAmount: number;
  /** Shown under the name, and as the item note on Square receipts. */
  description?: string;
  /** Added after the discounts, so no discount applies to it. */
  fee?: true;
};

export type BillingDiscountRate = { name: string; percent: number };

/** A discount after it has been applied to a bill, in cents. */
export type BillingDiscount = { name: string; amount: number };

export type Bill = {
  lineItems: BillingLineItem[];
  discounts: BillingDiscount[];
  subtotal: number;
  total: number;
};

export function lineItemsTotal(items: BillingLineItem[]) {
  return items.reduce((total, item) => total + item.quantity * item.unitAmount, 0);
}

/** Each discount applies to what is left after the ones before it. */
export function buildBill(lineItems: BillingLineItem[], rates: BillingDiscountRate[] = []): Bill {
  const subtotal = lineItemsTotal(lineItems);
  const discounts: BillingDiscount[] = [];
  let total = subtotal;

  for (const rate of rates.filter((r) => r.percent > 0)) {
    const amount = Math.round((total * rate.percent) / PERCENT);
    discounts.push({ name: rate.name, amount });
    total -= amount;
  }

  return { lineItems, discounts, subtotal, total };
}

/** The subtotal stays the amount that the discounts apply to. */
export function addFee(bill: Bill, name: string, amount: number): Bill {
  if (amount === 0) return bill;
  return {
    ...bill,
    lineItems: [...bill.lineItems, { name, quantity: 1, unitAmount: amount, fee: true }],
    total: bill.total + amount,
  };
}

/** "12.50" for 1250, for places that print their own dollar sign. */
export function centsToDollars(cents: number) {
  return (cents / CENTS_PER_DOLLAR).toFixed(2);
}

export function formatCents(cents: number) {
  return `$${centsToDollars(cents)}`;
}

/** Settles a payment the customer owes nothing on, so it never asks for a card. */
export function initialStatus(status: PaymentStatus, total: number): PaymentStatus {
  return status === PAYMENT_STATUS.PENDING && total === 0 ? PAYMENT_STATUS.PAID : status;
}

const PAID_STATUSES: PaymentStatus[] = [PAYMENT_STATUS.PAID, PAYMENT_STATUS.PROCESSING];

/** What the customer has paid and not been refunded, with a charge that Square did not confirm yet. */
export function amountPaid(payment: { status: PaymentStatus; total: number } | null) {
  return payment && PAID_STATUSES.includes(payment.status) ? payment.total : 0;
}

type OnlinePayment = {
  type: PaymentType;
  status: PaymentStatus;
  organizationId: string | null;
  squareInvoiceId: string | null;
};

/** Organization charges are settled through the organization's balance, not one by one. */
export function isPayableOnline(payment: OnlinePayment) {
  const billedToOrganization =
    payment.organizationId !== null && payment.type !== PAYMENT_TYPE.BALANCE;
  return (
    payment.status === PAYMENT_STATUS.PENDING && !payment.squareInvoiceId && !billedToOrganization
  );
}

/** A quote the customer will owe money on is only approved by paying it. */
export function quoteRequiresCard(quote: OnlinePayment & { total: number }) {
  return quote.total > 0 && isPayableOnline({ ...quote, status: PAYMENT_STATUS.PENDING });
}

export const RELEASABLE_STATUSES: PaymentStatus[] = [
  PAYMENT_STATUS.QUOTE,
  PAYMENT_STATUS.PENDING,
  PAYMENT_STATUS.PAID,
];

/** Unpaid bills are canceled and paid ones refunded. A card being charged must finish first. */
export function canReleasePayment(payment: { status: PaymentStatus }) {
  return RELEASABLE_STATUSES.includes(payment.status);
}
