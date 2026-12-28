import type { Payment, PrintRequest } from '$lib/server/db/schema';
import { SENDERS } from '$lib/server/utils/email-templates/senders';
import { sendTemplate } from '$lib/server/utils/email';
import { printRequestStatusUrl } from '$lib/server/utils/payment-links';
import { centsToDollars, PAYMENT_STATUS } from '$lib/utils/billing';

type EmailRepositories = Parameters<typeof sendTemplate>[0];
type BilledRequest = Pick<PrintRequest, 'id' | 'email' | 'customerName' | 'projectName'>;

/** Organizations are billed for their balance, so only individuals get a payment email. */
export async function emailPrintBill(
  repos: EmailRepositories,
  request: BilledRequest,
  payment: Payment,
) {
  const { customerName, projectName } = request;
  if (payment.status === PAYMENT_STATUS.QUOTE) {
    await sendTemplate(repos, request.email, SENDERS.print, 'print_quote', {
      customerName,
      projectName,
      quotePrice: centsToDollars(payment.total),
      quoteURL: printRequestStatusUrl(request.id),
    });
  } else if (payment.status === PAYMENT_STATUS.PENDING && !payment.organizationId) {
    await sendTemplate(repos, request.email, SENDERS.print, 'print_payment', {
      customerName,
      projectName,
      total: centsToDollars(payment.total),
      paymentURL: printRequestStatusUrl(request.id),
    });
  }
}
