import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DateTime } from 'luxon';
import type postgres from 'postgres';
// Relative imports: SvelteKit's $lib alias is not available to Node scripts.
import {
  PAYMENT_STATUS,
  type Bill,
  type PaymentStatus,
  type PaymentType,
} from '../src/lib/utils/billing.ts';

const STORAGE_DIR = resolve(process.env.STORAGE_DIR || 'storage');

export type Transaction = postgres.TransactionSql;

export function daysAgo(days: number) {
  return DateTime.now().minus({ days }).toISO();
}

export async function writeStorageFile(key: string, contents: string | Uint8Array) {
  const path = resolve(STORAGE_DIR, key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents);
  return key;
}

export type SeedPayment = {
  id?: string;
  type: PaymentType;
  status: PaymentStatus;
  customerName: string;
  customerEmail: string;
  bill: Pick<Bill, 'lineItems' | 'discounts' | 'total'>;
  issuedDaysAgo: number;
  organizationId?: string | null;
  /** Only payments from before Orion billing have a stored Square invoice link. */
  paymentUrl?: string | null;
  squareInvoiceId?: string | null;
};

const PAID_STATUSES: PaymentStatus[] = [PAYMENT_STATUS.PAID, PAYMENT_STATUS.REFUNDED];

export async function insertPayment(tx: Transaction, payment: SeedPayment) {
  const id = payment.id ?? randomUUID();
  const paid = PAID_STATUSES.includes(payment.status);

  await tx`
    INSERT INTO payment (id, type, status, issued_date, payment_date, refunded_date, customer_name,
      customer_email, line_items, discounts, total, organization_id, payment_url, square_invoice_id)
    VALUES (${id}, ${payment.type}, ${payment.status}, ${daysAgo(payment.issuedDaysAgo)},
      ${paid ? daysAgo(payment.issuedDaysAgo - 0.5) : null},
      ${payment.status === PAYMENT_STATUS.REFUNDED ? daysAgo(0) : null}, ${payment.customerName},
      ${payment.customerEmail}, ${tx.json(payment.bill.lineItems)}, ${tx.json(payment.bill.discounts)},
      ${payment.bill.total}, ${payment.organizationId ?? null}, ${payment.paymentUrl ?? null},
      ${payment.squareInvoiceId ?? null})`;
  return id;
}
