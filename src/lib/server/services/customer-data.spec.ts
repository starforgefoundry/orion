import { PAYMENT_STATUS } from '$lib/utils/billing';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { describeWithDatabase } from '$test/db';
import { STAFF, useFarm } from '$test/farm';
import { expect, it, vi } from 'vitest';
import { PaymentService } from './payment.service';
import { PrintRequestService } from './print-request.service';

const COST_FIELD = /cost|purchase|ledger|budget|milligrams|waste/i;
// 42.5 g at $40 is $1.70 for the customer. The space paid $0.47 for it, and $0.22 for the failed print.
const COSTS = ['0.47', '0.22', '0.69'];

function fieldNames(value: unknown): string[] {
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => [
    ...(Array.isArray(value) ? [] : [key]),
    ...fieldNames(child),
  ]);
}

describeWithDatabase('the data of a customer', () => {
  const current = useFarm('customer_data');

  it('never has a cost of the space', async () => {
    const { farm } = current;
    const { id } = await farm.addRequest({ isQuote: true, holdForPayment: false });
    const { plates } = await farm.send({ request_id: id, send_quote: true });
    const requests = farm.service(PrintRequestService);
    const { payment } = await farm.getRequest(id);

    const checkout = await farm.service(PaymentService).getCheckout(payment!.id);
    const quote = await requests.getStatus(id);
    await farm.repositories.paymentRepository.update(payment!.id, { status: PAYMENT_STATUS.PAID });
    await farm.repositories.farmJobRepository.setHold([plates[0].jobs[0].id], false);
    await farm.print(plates[0].jobs[0].id, { outcome: 'failed', milligrams: 20_000 });
    const [, again] = (await farm.getPlate(plates[0].jobs[0].id)).jobs;
    await farm.print(again.id);
    await requests.updatePrintRequestStatus(id, { status: PRINT_REQUEST_STATUS.DONE }, STAFF);
    const ready = await requests.getStatus(id);

    const send = vi.mocked(farm.mocks.resendRepository.send);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    const emails = send.mock.calls.map(([email]) => email);

    expect(ready?.payment?.total).toBe(170);
    for (const data of [checkout, quote, ready]) {
      expect(fieldNames(data).filter((name) => COST_FIELD.test(name))).toEqual([]);
    }
    for (const amount of COSTS) {
      expect(JSON.stringify([checkout, quote, ready, emails])).not.toContain(amount);
    }
  });
});
