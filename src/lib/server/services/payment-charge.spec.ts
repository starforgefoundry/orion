import type { Payment } from '$lib/server/db/schema';
import { PaymentRepository, PaymentStateError } from '$lib/server/repositories/payment.repository';
import { SettingsRepository } from '$lib/server/repositories/settings.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import {
  authorizePayment,
  capturePayment,
  chargePayment,
  PaymentDeclinedError,
  PaymentUnknownError,
  refundPayment,
} from '$lib/server/utils/payment';
import { PAYMENT_STATUS, PAYMENT_TYPE } from '$lib/utils/billing';
import { describeWithDatabase, useTestDatabase } from '$test/db';
import { FAULT, FakeSquare } from '$test/fake-square';
import { automock, stubSettings } from '$test/utils';
import { DateTime } from 'luxon';
import { beforeEach, expect, it, vi } from 'vitest';
import { PaymentService } from './payment.service';

const CENTS = 1080;
const BILL = {
  lineItems: [{ name: '3D Print', quantity: 1, unitAmount: CENTS }],
  discounts: [],
  total: CENTS,
};

describeWithDatabase('a charge that stops halfway', () => {
  const database = useTestDatabase('payment_charge');
  let square: FakeSquare;
  let repos: Pick<
    ServiceRepositories,
    'paymentRepository' | 'squareRepository' | 'settingsRepository'
  >;
  let bill: Payment;

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    square = new FakeSquare();
    const settingsRepository = automock(SettingsRepository);
    stubSettings(settingsRepository, { printRequestSquare: { locationId: 'location-1' } });
    repos = {
      paymentRepository: new PaymentRepository(database.db),
      squareRepository: square,
      settingsRepository: settingsRepository as unknown as SettingsRepository,
    };
    bill = await database.insert.payment(BILL);
  });

  const charge = (card = 'card-1') => chargePayment(repos, bill, card);
  const read = () => repos.paymentRepository.getById(bill.id);

  async function runJobLater() {
    square.works();
    await new PaymentService(repos).endStoppedCharges(DateTime.now().plus({ minutes: 5 }));
  }

  it('takes the money one time and stores the Square IDs', async () => {
    const paid = await charge();

    expect(paid.status).toBe(PAYMENT_STATUS.PAID);
    expect(paid.squarePaymentId).toBe(square.payments[0].id);
    expect(square.takenCents).toBe(CENTS);
  });

  it.each([FAULT.REFUSED, FAULT.ANSWER_LOST, FAULT.NOT_RECEIVED, FAULT.LATE])(
    'lets the customer pay again after a hold with the fault "%s"',
    async (fault) => {
      square.fails('createPayment', fault);
      await expect(charge()).rejects.toThrow(PaymentDeclinedError);
      square.works();

      expect((await charge('card-2')).status).toBe(PAYMENT_STATUS.PAID);
      square.receiveLateCalls();

      expect(square.takenCents).toBe(CENTS);
    },
  );

  it('releases a hold whose answer was lost', async () => {
    square.fails('createPayment', FAULT.ANSWER_LOST);

    await expect(charge()).rejects.toThrow(PaymentDeclinedError);

    expect(square.heldCards).toBe(0);
  });

  it('accepts the charge when only the answer of the capture was lost', async () => {
    square.fails('completePayment', FAULT.ANSWER_LOST);

    expect((await charge()).status).toBe(PAYMENT_STATUS.PAID);
    expect(square.takenCents).toBe(CENTS);
  });

  it('opens the bill again when Square refuses the capture', async () => {
    square.fails('completePayment', FAULT.REFUSED);

    await expect(charge()).rejects.toThrow(PaymentDeclinedError);

    expect(await read()).toMatchObject({
      status: PAYMENT_STATUS.PENDING,
      squarePaymentId: null,
      chargeKey: null,
      chargeStartedAt: null,
    });
    expect(square.heldCards).toBe(0);
  });

  it.each([FAULT.ANSWER_LOST, FAULT.LATE, FAULT.NOT_RECEIVED])(
    'finds the result later when Square is off after a capture: %s',
    async (fault) => {
      square.fails('completePayment', fault);
      square.fails('getPayment', FAULT.NOT_RECEIVED);
      await expect(charge()).rejects.toThrow(PaymentUnknownError);
      await expect(charge('card-2')).rejects.toThrow(PaymentStateError);
      square.receiveLateCalls();

      await runJobLater();

      expect((await read()).status).toBe(PAYMENT_STATUS.PAID);
      expect(square.takenCents).toBe(CENTS);
    },
  );

  it('stores a charge whose last write failed', async () => {
    const { updateCharge } = PaymentRepository.prototype;
    vi.spyOn(repos.paymentRepository, 'updateCharge')
      .mockImplementationOnce((...args) => updateCharge.apply(repos.paymentRepository, args))
      .mockRejectedValueOnce(new Error('connection lost'));
    await expect(charge()).rejects.toThrow(PaymentUnknownError);

    await runJobLater();

    expect((await read()).status).toBe(PAYMENT_STATUS.PAID);
    expect(square.takenCents).toBe(CENTS);
  });

  it('opens a bill again when Orion stopped before it had the payment ID', async () => {
    vi.spyOn(repos.paymentRepository, 'updateCharge').mockRejectedValueOnce(new Error('stopped'));
    await expect(charge()).rejects.toThrow('stopped');

    await runJobLater();

    expect((await read()).status).toBe(PAYMENT_STATUS.PENDING);
    expect(square.heldCards).toBe(0);
  });

  it.each([false, true])(
    'opens a bill again when its hold ended before the job ran, Square accepts the cancel: %s',
    async (acceptsCancelOfEnded) => {
      square.acceptsCancelOfEnded = acceptsCancelOfEnded;
      vi.spyOn(repos.paymentRepository, 'updateCharge').mockRejectedValueOnce(new Error('stopped'));
      await expect(charge()).rejects.toThrow('stopped');
      square.endHolds();

      await runJobLater();

      expect((await read()).status).toBe(PAYMENT_STATUS.PENDING);
    },
  );

  it('keeps a slow charge that got its hold after the job read the bill', async () => {
    const started = await repos.paymentRepository.startCharge(bill);
    vi.spyOn(repos.paymentRepository, 'startCharge').mockResolvedValueOnce(started);
    vi.spyOn(repos.paymentRepository, 'getStoppedCharges').mockResolvedValueOnce([started]);
    vi.spyOn(square, 'cancelPaymentByKey').mockResolvedValueOnce(undefined);
    const completePayment = square.completePayment.bind(square);
    vi.spyOn(square, 'completePayment').mockImplementationOnce(async (id) => {
      await runJobLater();
      return await completePayment(id);
    });

    expect((await charge()).status).toBe(PAYMENT_STATUS.PAID);
    expect(square.takenCents).toBe(CENTS);
  });

  it('does not touch a charge that started a moment ago', async () => {
    await repos.paymentRepository.startCharge(bill);

    await new PaymentService(repos).endStoppedCharges();

    expect((await read()).status).toBe(PAYMENT_STATUS.PROCESSING);
  });

  it('does not capture a hold after the job opened the bill again', async () => {
    const createPayment = square.createPayment.bind(square);
    vi.spyOn(square, 'createPayment').mockImplementationOnce(async (request) => {
      await runJobLater();
      await repos.paymentRepository.startCharge(await read());
      return await createPayment(request);
    });

    await expect(charge()).rejects.toThrow(PaymentDeclinedError);

    expect(await read()).toMatchObject({
      status: PAYMENT_STATUS.PROCESSING,
      squarePaymentId: null,
    });
    expect(square.takenCents + square.heldCards).toBe(0);
  });

  it('keeps a booking whose capture has no answer yet, and refuses its refund', async () => {
    const booking = {
      type: PAYMENT_TYPE.CLASS_BOOKING,
      status: PAYMENT_STATUS.PENDING,
      customer: { name: 'Jane Doe', email: 'jane@example.com' },
      bill: BILL,
    };
    const held = await authorizePayment(repos, booking, 'card-1');
    square.fails('completePayment', FAULT.ANSWER_LOST);
    square.fails('getPayment', FAULT.NOT_RECEIVED);

    const captured = await capturePayment(repos, held);

    expect(captured.status).toBe(PAYMENT_STATUS.PROCESSING);
    await expect(refundPayment(repos, captured)).rejects.toThrow(PaymentStateError);
    await runJobLater();
    expect((await repos.paymentRepository.getById(held.id)).status).toBe(PAYMENT_STATUS.PAID);
  });
});
