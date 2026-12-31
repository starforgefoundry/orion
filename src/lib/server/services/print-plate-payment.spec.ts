import { ConflictError } from '$lib/errors';
import type { PrintRequest } from '$lib/server/db/schema';
import { FarmJobRepository } from '$lib/server/repositories/farm-job.repository';
import { PaymentRepository, PaymentStateError } from '$lib/server/repositories/payment.repository';
import { PrintRequestRepository } from '$lib/server/repositories/print-request.repository';
import { PaymentDeclinedError } from '$lib/server/utils/payment';
import { ADDITIONAL_FEES_LINE_ITEM } from '$lib/utils/print-pricing';
import { AFTER_STOP, HOLD_REASON, JOB_OUTCOME, PRICE_KIND } from '$lib/utils/print-farm';
import { PAYMENT_STATUS } from '$lib/utils/billing';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { describeWithDatabase } from '$test/db';
import { farmPrinter, PLATE_PRICE_CENTS, PRINTER, STAFF, useFarm, type TestFarm } from '$test/farm';
import { DateTime } from 'luxon';
import { setTimeout } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FarmService } from './farm.service';
import { PaymentService } from './payment.service';
import { PrintBudgetService } from './print-budget.service';
import { PrintPaymentService } from './print-payment.service';
import { PrintQueueService } from './print-queue.service';
import { PrintRequestService } from './print-request.service';
import { RequestPlatesService } from './request-plates.service';

const PLATE_CENTS = 170;
const CARD = 'cnon:ok';
const INVOICE = 'inv-1';
const LOCK_TIMEOUT = '55P03';
const LOCK_WAIT_MS = 50;

describeWithDatabase('the payment of plates', () => {
  const current = useFarm('print_plate_payment');
  let farm: TestFarm;
  let payments: PrintPaymentService;
  let requests: PrintRequestService;
  let queue: PrintQueueService;

  beforeEach(() => {
    ({ farm } = current);
    payments = farm.service(PrintPaymentService);
    requests = farm.service(PrintRequestService);
    queue = farm.service(PrintQueueService);
    const { squareRepository } = farm.mocks;
    squareRepository.upsertCustomer.mockResolvedValue({ id: 'customer-1' } as never);
    squareRepository.createOrder.mockResolvedValue({ id: 'order-1' } as never);
    squareRepository.createPayment.mockResolvedValue({ id: 'square-1', status: 'APPROVED' });
    squareRepository.completePayment.mockResolvedValue({ id: 'square-1', status: 'COMPLETED' });
    squareRepository.cancelPaymentByKey.mockResolvedValue(undefined);
  });

  afterEach(() => void vi.restoreAllMocks());

  function declineCard() {
    farm.mocks.squareRepository.createPayment.mockRejectedValue(new Error('declined'));
  }

  /** A request with one plate, and its quote or bill. */
  async function billed(overrides: Partial<PrintRequest> = {}, copies = 1) {
    const { id } = await farm.addRequest(overrides);
    const { plates } = await farm.send({ request_id: id, copies, send_quote: true });
    return { id, plate: plates[0].plate, jobs: plates[0].jobs };
  }

  const paymentOf = async (id: string) => (await farm.getRequest(id)).payment!;
  const isHeld = async (jobId: string) => (await farm.getJob(jobId)).farm?.hold;

  async function organizationCode(code = 'ACME') {
    const organization = await farm.database.insert.organization();
    await farm.database.sql`
      insert into billing_code (id, code, description, organization_id)
      values (${crypto.randomUUID()}, ${code}, '', ${organization.id})`;
    return { billingCode: code, organization };
  }

  describe('the quote version', () => {
    it('refuses an approval and a payment with an old version', async () => {
      const quote = await billed({ isQuote: true });
      const bill = await billed();
      for (const { id } of [quote, bill]) await farm.send({ request_id: id });

      const approve = payments.respondToQuote({
        id: quote.id,
        approve: true,
        quoteVersion: 1,
        sourceId: CARD,
      });
      await expect(approve).rejects.toBeInstanceOf(ConflictError);
      const pay = payments.payPrintRequest({ id: bill.id, quoteVersion: 1, sourceId: CARD });
      await expect(pay).rejects.toBeInstanceOf(ConflictError);

      expect(farm.mocks.squareRepository.createPayment).not.toHaveBeenCalled();
      expect((await paymentOf(bill.id)).status).toBe(PAYMENT_STATUS.PENDING);
    });

    it('goes back to a quote when the price changes after an approval', async () => {
      const { billingCode } = await organizationCode();
      const { id, jobs } = await billed({ isQuote: true, billingCode });
      await payments.respondToQuote({ id, approve: true, quoteVersion: 1 });
      expect(await isHeld(jobs[0].id)).toBe(false);

      await farm.send({ request_id: id });

      expect(await paymentOf(id)).toMatchObject({ status: PAYMENT_STATUS.QUOTE, quoteVersion: 2 });
      expect(await isHeld(jobs[0].id)).toBe(true);
    });

    it('does not change when the price is the same', async () => {
      const { id } = await billed();

      await payments.setHoldForPayment({ requestId: id, on: false });

      expect((await paymentOf(id)).quoteVersion).toBe(1);
    });
  });

  it('keeps a sent quote when a setting, a membership or a name changes', async () => {
    const { billingCode } = await organizationCode();
    const { id } = await billed({ isQuote: true, billingCode }, 3);
    await payments.respondToQuote({ id, approve: true, quoteVersion: 1 });
    const approved = await paymentOf(id);
    await farm.repositories.settingsRepository.setSetting('printPricing', {
      additionalBuildPlatePrice: 900,
      memberDiscountPercent: 10,
    });

    await payments.setHoldForPayment({ requestId: id, on: false });
    await requests.updatePrintRequest(id, { customerName: 'New Name' });
    await farm.outbox.applyReady();
    expect(await paymentOf(id)).toEqual(approved);

    await payments.setAdditionalFee({ requestId: id, cents: 100 });
    expect(await paymentOf(id)).toMatchObject({
      total: 3 * PLATE_CENTS + 2 * 900 + 100,
      status: PAYMENT_STATUS.QUOTE,
    });
  });

  describe('holds', () => {
    it('are corrected by the next outbox run when they fail after the charge', async () => {
      const { id, jobs } = await billed();
      vi.spyOn(FarmJobRepository.prototype, 'setHold').mockRejectedValueOnce(new Error('down'));

      await payments.payPrintRequest({ id, quoteVersion: 1, sourceId: CARD });

      expect(await paymentOf(id)).toMatchObject({
        status: PAYMENT_STATUS.PAID,
        squarePaymentId: 'square-1',
      });
      expect(await isHeld(jobs[0].id)).toBe(true);
      await farm.outbox.applyReady();
      expect(await isHeld(jobs[0].id)).toBe(false);
    });

    it('include a job that comes back from a check after a new price', async () => {
      const { billingCode } = await organizationCode();
      const { id, jobs } = await billed({ isQuote: true, billingCode });
      await payments.respondToQuote({ id, approve: true, quoteVersion: 1 });
      await farm.setRunState(jobs[0].id, 'review');
      await farm.send({ request_id: id });
      farm.mocks.farmRepository.command.mockImplementation(async () => {
        await farm.setRunState(jobs[0].id, 'waiting');
        return { result: 'acknowledged', printer: farmPrinter() };
      });

      await farm
        .service(FarmService)
        .answerCheck(
          { printerId: PRINTER.id, check: 'start_unknown', answer: 'did_not_start' },
          STAFF,
        );

      expect(await isHeld(jobs[0].id)).toBe(true);
    });

    it('releases the plates after the payment', async () => {
      const { id, jobs } = await billed();
      expect(await isHeld(jobs[0].id)).toBe(true);

      await payments.payPrintRequest({ id, quoteVersion: 1, sourceId: CARD });

      expect((await paymentOf(id)).status).toBe(PAYMENT_STATUS.PAID);
      expect(await isHeld(jobs[0].id)).toBe(false);
    });

    it('releases the plates after a payment on the general payment page', async () => {
      const { id, jobs } = await billed();
      const payment = await paymentOf(id);

      await farm.service(PaymentService).pay({ id: payment.id, quoteVersion: 1, sourceId: CARD });

      expect(await isHeld(jobs[0].id)).toBe(false);
    });

    it('keeps the hold when the card fails after the approval', async () => {
      const { id, jobs } = await billed({ isQuote: true });
      declineCard();

      await expect(
        payments.respondToQuote({ id, approve: true, quoteVersion: 1, sourceId: CARD }),
      ).rejects.toBeInstanceOf(PaymentDeclinedError);

      expect((await paymentOf(id)).status).toBe(PAYMENT_STATUS.QUOTE);
      expect(await isHeld(jobs[0].id)).toBe(true);
      const { plates } = await farm.service(RequestPlatesService).getPlates(id);
      expect(plates[0].hold).toBe(HOLD_REASON.QUOTE);
    });

    it('does not hold the plates of an organization for its payment', async () => {
      const { billingCode } = await organizationCode();

      const { jobs } = await billed({ billingCode });

      expect(await isHeld(jobs[0].id)).toBe(false);
    });

    it('accepts the group code in lower case', async () => {
      const { billingCode, organization } = await organizationCode();

      const { id } = await billed({ billingCode: billingCode.toLowerCase() });

      expect((await paymentOf(id)).organizationId).toBe(organization.id);
      expect((await farm.getRequest(id)).organization?.id).toBe(organization.id);
    });

    it.each(['ACME', 'acme'])(
      'uses the exact code when two differ in letter case: %s',
      async (code) => {
        const payers = {
          ACME: (await organizationCode('ACME')).organization.id,
          acme: (await organizationCode('acme')).organization.id,
        };

        const { id } = await billed({ billingCode: code });

        expect(await paymentOf(id)).toMatchObject({
          organizationId: payers[code as keyof typeof payers],
          total: PLATE_CENTS,
        });
        expect((await farm.getRequest(id)).organization?.id).toBe(
          payers[code as keyof typeof payers],
        );
      },
    );

    it('follows a new payer', async () => {
      const { billingCode, organization } = await organizationCode();
      const { id, jobs } = await billed();

      await payments.updatePrintRequestDiscount(id, { billingCode });

      expect(await paymentOf(id)).toMatchObject({
        organizationId: organization.id,
        quoteVersion: 2,
      });
      expect(await isHeld(jobs[0].id)).toBe(false);
    });
  });

  describe('the price', () => {
    it('has the materials, the build plates and the additional fee', async () => {
      const { id } = await billed({}, 2);

      await payments.setAdditionalFee({ requestId: id, cents: 500 });

      const payment = await paymentOf(id);
      expect(payment.total).toBe(2 * PLATE_CENTS + PLATE_PRICE_CENTS + 500);
      expect(payment.lineItems.at(-1)).toMatchObject({
        name: ADDITIONAL_FEES_LINE_ITEM,
        unitAmount: 500,
      });
    });

    it('loses a canceled plate, and a stopped plate that staff cancel', async () => {
      const { id, jobs } = await billed({ holdForPayment: false }, 3);

      await queue.cancelJob(jobs[2].id, STAFF);
      expect((await paymentOf(id)).total).toBe(2 * PLATE_CENTS + PLATE_PRICE_CENTS);

      await farm.start(jobs[1].id);
      await queue.stopJob({ jobId: jobs[1].id, choice: AFTER_STOP.CANCEL }, STAFF);
      await farm.end(jobs[1].id, { outcome: 'failed' });

      expect((await paymentOf(id)).total).toBe(PLATE_CENTS);
      expect((await farm.getJob(jobs[1].id)).outcome).toBe(JOB_OUTCOME.STOPPED);
    });

    it('has a canceled plate again after its reprint', async () => {
      const { id, jobs } = await billed({ holdForPayment: false }, 2);
      const { total } = await paymentOf(id);
      await farm.start(jobs[1].id);
      await queue.stopJob({ jobId: jobs[1].id, choice: AFTER_STOP.CANCEL }, STAFF);
      await farm.end(jobs[1].id, { outcome: 'cancelled', endedBy: 'command' });

      await queue.reprint(jobs[1].id);

      expect((await paymentOf(id)).total).toBe(total);
    });

    it('is paid at $0 when all plates are canceled, until a new plate', async () => {
      const { id, jobs } = await billed();
      await queue.cancelJob(jobs[0].id, STAFF);
      expect(await paymentOf(id)).toMatchObject({ total: 0, status: PAYMENT_STATUS.PAID });

      const { plates } = await farm.send({ request_id: id });

      expect(await paymentOf(id)).toMatchObject({
        total: PLATE_CENTS,
        status: PAYMENT_STATUS.PENDING,
        paymentDate: null,
      });
      expect(await isHeld(plates[0].jobs[0].id)).toBe(true);
    });

    it('does not change with a failed print or its new job', async () => {
      const { id, jobs } = await billed({ holdForPayment: false });

      await farm.print(jobs[0].id, { outcome: 'failed' });

      expect(await paymentOf(id)).toMatchObject({ total: PLATE_CENTS, quoteVersion: 1 });
    });

    it('does not change after the payment', async () => {
      const { id, jobs } = await billed({}, 2);
      const { total } = await payments.payPrintRequest({ id, quoteVersion: 1, sourceId: CARD });

      await queue.cancelJob(jobs[1].id, STAFF);

      expect(await paymentOf(id)).toMatchObject({ total, status: PAYMENT_STATUS.PAID });
    });

    it('cannot be charged while staff change the request', async () => {
      const { id } = await billed();
      const payment = await paymentOf(id);

      await farm.database.db.transaction(async (tx) => {
        await new PrintRequestRepository(tx).lock(id);
        const charge = farm.database.sql.begin(async (sql) => {
          await sql`set local lock_timeout = '50ms'`;
          await sql`update payment set status = 'processing' where id = ${payment.id}`;
        });
        await expect(charge).rejects.toMatchObject({ code: LOCK_TIMEOUT });
      });
    });

    it('gives later plates a price after a plate of a free material', async () => {
      const setPrice = (centsPerKg: number) =>
        farm.repositories.printProductRepository.addPrice({
          productId: farm.material.productId,
          kind: PRICE_KIND.SALE,
          centsPerKg,
          actorEmail: STAFF,
        });
      await setPrice(0);
      const { id } = await billed();
      expect(await paymentOf(id)).toMatchObject({ total: 0, status: PAYMENT_STATUS.PAID });

      await setPrice(4000);
      await farm.send({ request_id: id });

      expect(await paymentOf(id)).toMatchObject({
        total: PLATE_CENTS + PLATE_PRICE_CENTS,
        status: PAYMENT_STATUS.PENDING,
      });
    });

    async function requestWithInvoice() {
      const { id } = await farm.database.insert.payment({
        total: 100,
        squareInvoiceId: INVOICE,
        paymentUrl: 'https://squareup.test/pay-invoice/inv-1',
      });
      return await farm.addRequest({ paymentId: id });
    }
    const receiveCanceledInvoice = (invoiceId: string) =>
      farm.repositories.paymentRepository.updateInvoiceStatus(invoiceId, PAYMENT_STATUS.CANCELED);

    it('keeps a bill open when Orion stops after the end of its Square invoice', async () => {
      const { id } = await requestWithInvoice();
      farm.mocks.squareRepository.cancelInvoice.mockResolvedValue(undefined);
      vi.spyOn(PaymentRepository.prototype, 'clearInvoice').mockRejectedValueOnce(
        new Error('stop'),
      );
      await expect(farm.send({ request_id: id })).rejects.toThrow('stop');

      await receiveCanceledInvoice(INVOICE);
      await farm.send({ request_id: id });

      expect(await paymentOf(id)).toMatchObject({
        total: PLATE_CENTS,
        status: PAYMENT_STATUS.PENDING,
        squareInvoiceId: null,
      });
    });

    it('replaces the Square invoice of an old bill, also after its webhook', async () => {
      const { squareRepository } = farm.mocks;
      const { id } = await requestWithInvoice();
      squareRepository.cancelInvoice.mockImplementation(receiveCanceledInvoice);

      await farm.send({ request_id: id });

      expect(squareRepository.cancelInvoice).toHaveBeenCalledWith(INVOICE);
      expect(await paymentOf(id)).toMatchObject({
        total: PLATE_CENTS,
        status: PAYMENT_STATUS.PENDING,
        squareInvoiceId: null,
      });
    });

    it('does not accept a typed material cost', async () => {
      const { id } = await billed();

      await expect(
        payments.upsertPayment({ requestId: id, materialCost: 100, buildPlates: 1 }),
      ).rejects.toThrow('from the plates');
    });
  });

  it('counts the failed prints in the filament cost for staff', async () => {
    const { id, jobs } = await billed({ holdForPayment: false });
    await farm.print(jobs[0].id, { outcome: 'failed', milligrams: 20_000 });

    const { filamentCost } = await farm.service(RequestPlatesService).getPlates(id);

    // 20 g failed and 42.5 g planned, at $11 for each kg.
    expect(filamentCost.lines.map(({ group, cents }) => [group, cents])).toEqual([
      ['failed', 22],
      ['plates', 47],
    ]);
    expect(filamentCost.totalCents).toBe(69);
  });

  describe('Ready and Picked Up', () => {
    const setStatus = (id: string, status: 'done' | 'picked_up', confirmUnfinished = false) =>
      requests.updatePrintRequestStatus(id, { status, confirmUnfinished }, STAFF);

    it('asks for a confirmation while a plate is not done', async () => {
      const { id, jobs } = await billed({ holdForPayment: false });

      await expect(setStatus(id, 'done')).rejects.toThrow('Plates that are not done: 1 of 1');
      await farm.print(jobs[0].id);
      await setStatus(id, 'done');

      expect((await farm.getRequest(id)).status).toBe(PRINT_REQUEST_STATUS.DONE);
    });

    it('refuses the pickup before the payment', async () => {
      const { id } = await billed();
      await expect(setStatus(id, 'picked_up')).rejects.toThrow('must pay');

      await payments.payPrintRequest({ id, quoteVersion: 1, sourceId: CARD });
      await setStatus(id, 'picked_up');

      expect((await farm.getRequest(id)).status).toBe(PRINT_REQUEST_STATUS.PICKED_UP);
    });

    it('needs no payment for a quote of $0', async () => {
      const { id, jobs } = await billed({ isQuote: true });
      await queue.cancelJob(jobs[0].id, STAFF);

      await setStatus(id, 'picked_up');

      expect((await farm.getRequest(id)).status).toBe(PRINT_REQUEST_STATUS.PICKED_UP);
    });

    it('does not mark a bill paid while its payer changes', async () => {
      const { billingCode } = await organizationCode();
      const { id } = await billed({ billingCode });
      const { markPaid } = PaymentRepository.prototype;
      let change: Promise<unknown> | undefined;
      vi.spyOn(PaymentRepository.prototype, 'markPaid').mockImplementationOnce(async function (
        this: PaymentRepository,
        paymentId,
      ) {
        change = requests.updatePrintRequest(id, { billingCode: '' });
        await setTimeout(LOCK_WAIT_MS);
        return await markPaid.call(this, paymentId);
      });

      await setStatus(id, 'done', true);
      await change;

      expect(await paymentOf(id)).toMatchObject({
        organizationId: expect.any(String),
        status: PAYMENT_STATUS.PAID,
      });
    });

    it('refuses the pickup of plates with no bill', async () => {
      const { id } = await farm.addRequest();
      await farm.send({ request_id: id });

      await expect(setStatus(id, 'picked_up')).rejects.toThrow('Send the bill');
    });
  });

  describe('a cancel', () => {
    const cancel = (id: string) =>
      requests.updatePrintRequestStatus(id, { status: PRINT_REQUEST_STATUS.CANCELED }, STAFF);
    const endReleasesLater = () =>
      farm.service(PaymentService).endStoppedReleases(DateTime.now().plus({ minutes: 5 }));

    it('cancels the plates before the refund', async () => {
      const { id, jobs } = await billed();
      await payments.payPrintRequest({ id, quoteVersion: 1, sourceId: CARD });
      let outcome: string | null | undefined;
      farm.mocks.squareRepository.refundPayment.mockImplementation(async () => {
        ({ outcome } = await farm.getJob(jobs[0].id));
        return undefined;
      });

      await cancel(id);

      expect(outcome).toBe(JOB_OUTCOME.CANCELED);
      expect((await paymentOf(id)).status).toBe(PAYMENT_STATUS.REFUNDED);
    });

    it('stays when Square refuses the refund, and a later run finishes it one time', async () => {
      const { id } = await billed();
      await payments.payPrintRequest({ id, quoteVersion: 1, sourceId: CARD });
      const { refundPayment } = farm.mocks.squareRepository;
      refundPayment.mockRejectedValueOnce(new Error('refused')).mockResolvedValue(undefined);

      await cancel(id);

      expect(await farm.getRequest(id)).toMatchObject({
        status: PRINT_REQUEST_STATUS.CANCELED,
        payment: { status: PAYMENT_STATUS.PAID },
      });
      await farm.service(PaymentService).endStoppedReleases();
      expect(refundPayment).toHaveBeenCalledTimes(1);
      await endReleasesLater();
      await endReleasesLater();
      expect((await paymentOf(id)).status).toBe(PAYMENT_STATUS.REFUNDED);
      expect(refundPayment.mock.calls[1]).toEqual(refundPayment.mock.calls[0]);
      expect(refundPayment).toHaveBeenCalledTimes(2);
    });

    it('from before this version keeps its paid bill', async () => {
      const { id } = await billed();
      await payments.payPrintRequest({ id, quoteVersion: 1, sourceId: CARD });
      const { printRequestRepository } = farm.repositories;
      await printRequestRepository.update(id, { status: PRINT_REQUEST_STATUS.CANCELED });

      await endReleasesLater();

      expect((await paymentOf(id)).status).toBe(PAYMENT_STATUS.PAID);
    });

    it('refuses a card from its start, also when Orion stops before the bill is void', async () => {
      const { id } = await billed();
      const bill = await paymentOf(id);
      vi.spyOn(PaymentRepository.prototype, 'transition').mockRejectedValueOnce(new Error('stop'));
      await cancel(id);

      await expect(farm.repositories.paymentRepository.startCharge(bill)).rejects.toThrow(
        PaymentStateError,
      );

      await endReleasesLater();
      expect(await paymentOf(id)).toMatchObject({
        status: PAYMENT_STATUS.CANCELED,
        total: bill.total,
      });
    });

    it('lets nobody send or pay a bill after it', async () => {
      const { id } = await billed();
      const unpaid = await farm.addRequest();
      await farm.send({ request_id: unpaid.id });
      for (const requestId of [id, unpaid.id]) {
        await farm.repositories.printRequestRepository.update(requestId, {
          status: PRINT_REQUEST_STATUS.CANCELED,
        });
      }

      await expect(payments.sendBill(unpaid.id)).rejects.toThrow('closed');
      await expect(
        payments.payPrintRequest({ id, quoteVersion: 1, sourceId: CARD }),
      ).rejects.toThrow('canceled');
    });
  });

  it('cancels the plates that did not start when the request is canceled', async () => {
    const { id, jobs } = await billed({ holdForPayment: false }, 2);
    await farm.start(jobs[0].id);

    await requests.updatePrintRequestStatus(id, { status: PRINT_REQUEST_STATUS.CANCELED }, STAFF);

    expect((await farm.getJob(jobs[0].id)).outcome).toBeNull();
    expect((await farm.getJob(jobs[1].id)).outcome).toBe(JOB_OUTCOME.CANCELED);
  });

  describe('the budget of a staff member', () => {
    const PRINT_CENTS = 47;
    let budgets: PrintBudgetService;

    beforeEach(async () => {
      budgets = farm.service(PrintBudgetService);
      await farm.database.insert.user({ email: STAFF, name: 'Sam Staff' });
      await budgets.setLimit({ staffEmail: STAFF, limitCents: 1000, note: '' }, STAFF);
    });

    const budget = async () => (await budgets.getBudgets())[0];

    it('reserves open prints, uses the measured grams, and frees canceled prints', async () => {
      const { plates } = await farm.send({ copies: 3 });
      const [first, second] = plates[0].jobs;
      expect(await budget()).toMatchObject({
        reservedCents: 3 * PRINT_CENTS,
        remainderCents: 1000 - 3 * PRINT_CENTS,
      });

      await queue.cancelJob(second.id, STAFF);
      await farm.print(first.id, { milligrams: 30_000 });

      expect(await budget()).toMatchObject({
        usedCents: 33,
        reservedCents: PRINT_CENTS,
        remainderCents: 1000 - 33 - PRINT_CENTS,
      });
    });

    it('gives the amount back when staff mark the print failed', async () => {
      const job = await farm.sendJob();
      await farm.print(job.id, { outcome: 'cancelled', milligrams: 30_000 });
      expect((await budget()).usedCents).toBe(33);

      await queue.markFailed(job.id, STAFF);

      expect((await budget()).usedCents).toBe(0);
    });

    it('starts at zero after a reset, also when an earlier print is corrected', async () => {
      const job = await farm.sendJob();
      await farm.print(job.id, { milligrams: 30_000 });
      await budgets.reset({ staffEmail: STAFF, note: 'New semester' }, STAFF);

      await queue.correctGrams(
        { jobId: job.id, use: [{ filamentIndex: 0, milligrams: 1000 }], reason: 'Scale' },
        STAFF,
      );

      const { usedCents, limitCents, prints, earlierPrints } = await budget();
      expect({ usedCents, limitCents }).toEqual({ usedCents: 0, limitCents: 1000 });
      expect(prints).toEqual([]);
      expect(earlierPrints).toHaveLength(1);
    });
  });
});
