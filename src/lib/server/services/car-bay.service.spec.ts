import type { CarBayBooking, Payment } from '$lib/server/db/schema';
import type { CarBayBookingWithPayment } from '$lib/server/repositories/car-bay.repository';
import { PAYMENT_STATUS, PAYMENT_TYPE } from '$lib/utils/billing';
import {
  CAR_BAY_CUSTOMER_TYPE,
  CarBayRuleError,
  CarBaySlotTakenError,
  DEFAULT_CAR_BAY_POLICY,
  DEFAULT_CAR_BAY_RATES,
  type CarBayPolicy,
} from '$lib/utils/car-bay';
import { SPACE_ZONE } from '$lib/utils/space';
import { DEFAULT_SPACE_HOURS } from '$lib/utils/hours';
import { factory } from '$test/factory';
import { newTestService, stubSettings, type ServiceMocks } from '$test/utils';
import { DateTime } from 'luxon';
import {
  authorizePayment,
  capturePayment,
  PaymentDeclinedError,
  refundPayment,
  voidPayment,
} from '$lib/server/utils/payment';
import { sendTemplate } from '$lib/server/utils/email';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/utils/payment', { spy: true });
vi.mock('$lib/server/utils/email', { spy: true });
import { CarBayService } from './car-bay.service';

// 2026-10-12 is a Monday.
const MONDAY = '2026-10-12';
const NOW = DateTime.fromISO(`${MONDAY}T09:00`, { zone: SPACE_ZONE });
const STAFF_EMAIL = 'staff@starforgefoundry.com';
const STAFF = { name: 'Staff Member', email: STAFF_EMAIL };

const CUSTOMER = {
  customerName: 'Jane Doe',
  customerEmail: 'jane@example.com',
  customerPhone: '555-0100',
};

const CUSTOMER_MEMBER = factory.member({ name: 'Jane Doe', email: 'jane@example.com' });

const QUICK_JOB = { tier: 'quick_job', date: MONDAY, startHour: 16 } as const;

function at(iso: string) {
  return DateTime.fromISO(iso, { zone: SPACE_ZONE });
}

function storedPayment(overrides: Partial<Payment> = {}) {
  return factory.paidPayment({
    id: 'payment-1',
    type: PAYMENT_TYPE.CAR_BAY_BOOKING,
    total: 1200,
    squarePaymentId: 'pay-1',
    ...overrides,
  });
}

function bookingRow(overrides: Partial<CarBayBooking> = {}) {
  return factory.carBayBooking({
    id: 'booking-1',
    tier: 'quick_job',
    startAt: at(`${MONDAY}T16:00`),
    endAt: at(`${MONDAY}T17:30`),
    blockedUntil: at(`${MONDAY}T18:00`),
    ...CUSTOMER,
    paymentId: 'payment-1',
    bookingToken: 'token-1',
    createdDate: NOW.minus({ days: 2 }),
    ...overrides,
  });
}

function storedBooking(
  overrides: Partial<CarBayBookingWithPayment> = {},
): CarBayBookingWithPayment {
  return { ...bookingRow(), payment: storedPayment(), ...overrides };
}

describe(CarBayService.name, () => {
  let sut: CarBayService;
  let mocks: ServiceMocks;

  function stubCarBaySettings(policy: CarBayPolicy = DEFAULT_CAR_BAY_POLICY, isOpen = true) {
    stubSettings(mocks.settingsRepository, {
      carBayRates: DEFAULT_CAR_BAY_RATES,
      carBayPolicy: policy,
      carBayAvailability: { isOpen },
      spaceHours: DEFAULT_SPACE_HOURS,
    });
  }

  function stubOpenSlot() {
    mocks.carBayRepository.hasConfirmedForCustomer.mockResolvedValue(false);
    mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([]);
    mocks.carBayRepository.getClosuresInRange.mockResolvedValue([]);
  }

  function stubCreateBooking() {
    mocks.memberRepository.customerColumns.mockImplementation(async (customer) => ({
      memberId: CUSTOMER_MEMBER.id,
      customerName: customer.customerName,
      customerEmail: customer.customerEmail,
      customerPhone: customer.customerPhone,
    }));
    mocks.carBayRepository.create.mockImplementation(async (data) =>
      bookingRow(data as Partial<CarBayBooking>),
    );
    vi.mocked(sendTemplate).mockResolvedValue(undefined as never);
  }

  beforeEach(() => {
    ({ sut, mocks } = newTestService(CarBayService));
    stubCarBaySettings();
  });

  describe('book', () => {
    const dto = { request: QUICK_JOB, ...CUSTOMER, sourceId: 'cnon:card' };

    beforeEach(() => {
      stubOpenSlot();
      stubCreateBooking();
      mocks.memberRepository.hasMembership.mockResolvedValue(true);
      vi.mocked(authorizePayment).mockImplementation(async (_repos, payment) =>
        storedPayment({ status: PAYMENT_STATUS.PENDING, total: payment.bill.total }),
      );
      vi.mocked(capturePayment).mockImplementation(async (_repos, payment) => ({
        ...payment,
        status: PAYMENT_STATUS.PAID,
      }));
    });

    it('authorizes the card, holds the bay, then captures the payment', async () => {
      await sut.book(dto, NOW);

      expect(authorizePayment).toHaveBeenCalledWith(
        sut,
        expect.objectContaining({
          type: 'car_bay_booking',
          customer: { name: 'Jane Doe', email: 'jane@example.com' },
          bill: expect.objectContaining({ total: 1200 }),
        }),
        'cnon:card',
      );
      expect(mocks.carBayRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ paymentId: 'payment-1' }),
      );
      expect(capturePayment).toHaveBeenCalledWith(
        sut,
        expect.objectContaining({ id: 'payment-1' }),
      );
      expect(mocks.carBayRepository.create.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(capturePayment).mock.invocationCallOrder[0],
      );
    });

    it('refuses to book while staff have stopped taking bookings', async () => {
      stubCarBaySettings(DEFAULT_CAR_BAY_POLICY, false);

      await expect(sut.book(dto, NOW)).rejects.toThrow(CarBayRuleError);
      expect(authorizePayment).not.toHaveBeenCalled();
    });

    it('charges the non-member rate when the customer has no membership', async () => {
      mocks.memberRepository.hasMembership.mockResolvedValue(false);

      await sut.book(dto, NOW);

      expect(authorizePayment).toHaveBeenCalledWith(
        sut,
        expect.objectContaining({ bill: expect.objectContaining({ total: 1800 }) }),
        'cnon:card',
      );
    });

    it('ignores a member claim the customer sends themselves', async () => {
      mocks.memberRepository.hasMembership.mockResolvedValue(false);

      const booking = await sut.book(
        { ...dto, customerType: CAR_BAY_CUSTOMER_TYPE.MEMBER } as typeof dto,
        NOW,
      );

      expect(mocks.memberRepository.hasMembership).toHaveBeenCalledWith(
        'jane@example.com',
        expect.anything(),
      );
      expect(mocks.carBayRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ customerType: CAR_BAY_CUSTOMER_TYPE.NON_MEMBER }),
      );
      expect(booking.amountPaid).toBe(1800);
    });

    it('voids the authorization when another checkout took the slot first', async () => {
      mocks.carBayRepository.create.mockRejectedValue(new CarBaySlotTakenError());
      vi.mocked(voidPayment).mockResolvedValue(storedPayment());

      await expect(sut.book(dto, NOW)).rejects.toThrow(CarBaySlotTakenError);
      expect(voidPayment).toHaveBeenCalledWith(sut, expect.objectContaining({ id: 'payment-1' }));
      expect(capturePayment).not.toHaveBeenCalled();
    });

    it('releases the bay when the capture fails', async () => {
      vi.mocked(capturePayment).mockRejectedValue(new PaymentDeclinedError());
      mocks.carBayRepository.update.mockResolvedValue(bookingRow({ status: 'canceled' }));

      await expect(sut.book(dto, NOW)).rejects.toThrow(PaymentDeclinedError);
      expect(mocks.carBayRepository.update).toHaveBeenCalledWith('booking-1', {
        status: 'canceled',
      });
    });

    it('turns a declined card into a readable error', async () => {
      vi.mocked(authorizePayment).mockRejectedValue(new PaymentDeclinedError());

      await expect(sut.book(dto, NOW)).rejects.toThrow('Payment failed');
      await expect(sut.book(dto, NOW)).rejects.toThrow(PaymentDeclinedError);
      expect(mocks.carBayRepository.create).not.toHaveBeenCalled();
    });

    it('rejects a taken slot before touching the card', async () => {
      mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([storedBooking()]);

      await expect(sut.book(dto, NOW)).rejects.toThrow(CarBaySlotTakenError);
      expect(authorizePayment).not.toHaveBeenCalled();
    });

    it('checks the 30 minute buffer when looking for conflicts', async () => {
      await sut.book(dto, NOW);

      const [, to] = mocks.carBayRepository.getConfirmedInRange.mock.calls[0];
      expect(to.toFormat('HH:mm')).toBe('18:00');
    });

    it('allows one Quick Job per customer per day', async () => {
      mocks.carBayRepository.hasConfirmedForCustomer.mockResolvedValue(true);

      await expect(sut.book(dto, NOW)).rejects.toThrow('one Quick Job');
      expect(authorizePayment).not.toHaveBeenCalled();
    });

    it('rejects public bookings more than 7 days out', async () => {
      const request = { ...QUICK_JOB, date: '2026-10-20' };

      await expect(sut.book({ ...dto, request }, NOW)).rejects.toThrow('7 days');
    });

    it('uses the booking rules saved in settings', async () => {
      stubCarBaySettings({ ...DEFAULT_CAR_BAY_POLICY, quickJobMinutes: 60, bufferMinutes: 15 });

      await sut.book(dto, NOW);

      expect(mocks.carBayRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          endAt: at(`${MONDAY}T17:00`),
          blockedUntil: at(`${MONDAY}T17:15`),
        }),
      );
    });

    it('sends a confirmation email with the car bay pass', async () => {
      const booking = await sut.book(dto, NOW);

      await vi.waitFor(() =>
        expect(sendTemplate).toHaveBeenCalledWith(
          sut,
          'jane@example.com',
          expect.anything(),
          'car_bay_booking',
          expect.objectContaining({
            amountPaid: '12.00',
            passUrl: `https://orion.example.com/pass/${booking.passToken}`,
            passQrImageUrl: `https://orion.example.com/api/pass/${booking.passToken}/qr`,
          }),
        ),
      );
    });

    it('links the booking to the member so the kiosk can find their waiver', async () => {
      await sut.book(dto, NOW);

      expect(mocks.memberRepository.customerColumns).toHaveBeenCalledWith(
        expect.objectContaining({ customerName: 'Jane Doe', customerEmail: 'jane@example.com' }),
      );
      expect(mocks.carBayRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ memberId: CUSTOMER_MEMBER.id }),
      );
    });
  });

  describe('staffBook', () => {
    beforeEach(() => {
      stubOpenSlot();
      stubCreateBooking();
    });

    it('books staff in their own name for free', async () => {
      const booking = await sut.staffBook({ request: QUICK_JOB }, STAFF, NOW);

      expect(authorizePayment).not.toHaveBeenCalled();
      expect(mocks.paymentRepository.save).not.toHaveBeenCalled();
      expect(mocks.carBayRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          customerType: CAR_BAY_CUSTOMER_TYPE.STAFF,
          customerName: STAFF.name,
          customerEmail: STAFF_EMAIL,
          createdByEmail: STAFF_EMAIL,
        }),
      );
      expect(booking.amountPaid).toBe(0);
    });

    it('books while staff have stopped taking public bookings', async () => {
      stubCarBaySettings(DEFAULT_CAR_BAY_POLICY, false);

      await expect(sut.staffBook({ request: QUICK_JOB }, STAFF, NOW)).resolves.toBeDefined();
    });

    it('ignores the public booking horizon', async () => {
      const request = { ...QUICK_JOB, date: '2026-12-01' };

      await expect(sut.staffBook({ request }, STAFF, NOW)).resolves.toBeDefined();
    });

    it('rejects a booking while the bay is closed', async () => {
      mocks.carBayRepository.getClosuresInRange.mockResolvedValue([
        factory.carBayClosure({ startAt: at(`${MONDAY}T16:00`), endAt: at(`${MONDAY}T21:00`) }),
      ]);

      await expect(sut.staffBook({ request: QUICK_JOB }, STAFF, NOW)).rejects.toThrow('closed');
      expect(mocks.carBayRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('staffClose', () => {
    const CLOSURE = {
      startDate: MONDAY,
      startHour: 17,
      endDate: MONDAY,
      endHour: 19,
      reason: 'Lift inspection',
    };

    beforeEach(() => {
      mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([]);
      mocks.carBayRepository.createClosure.mockImplementation(async (data) =>
        factory.carBayClosure(data),
      );
    });

    it('closes the bay without touching bookings', async () => {
      await sut.staffClose(CLOSURE, STAFF_EMAIL);

      expect(mocks.carBayRepository.createClosure).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'Lift inspection' }),
      );
    });

    it('refuses to close over a confirmed booking', async () => {
      mocks.carBayRepository.getConfirmedInRange.mockResolvedValue([storedBooking()]);

      await expect(sut.staffClose(CLOSURE, STAFF_EMAIL)).rejects.toThrow('Cancel the bookings');
      expect(mocks.carBayRepository.createClosure).not.toHaveBeenCalled();
    });
  });

  describe('cancelByToken', () => {
    beforeEach(() => {
      mocks.carBayRepository.getByToken.mockResolvedValue(storedBooking());
      mocks.carBayRepository.update.mockResolvedValue(bookingRow({ status: 'canceled' }));
      vi.mocked(refundPayment).mockResolvedValue(true);
    });

    it('refunds in full 12 or more hours before the start', async () => {
      const result = await sut.cancelByToken('token-1', at(`${MONDAY}T04:00`));

      expect(refundPayment).toHaveBeenCalledWith(sut, expect.objectContaining({ id: 'payment-1' }));
      expect(mocks.carBayRepository.update).toHaveBeenCalledWith('booking-1', {
        status: 'canceled',
      });
      expect(result.refunded).toBe(true);
    });

    it('cancels without a refund inside 12 hours', async () => {
      const result = await sut.cancelByToken('token-1', at(`${MONDAY}T10:00`));

      expect(refundPayment).not.toHaveBeenCalled();
      expect(mocks.carBayRepository.update).toHaveBeenCalledWith('booking-1', {
        status: 'canceled',
      });
      expect(result.refunded).toBe(false);
    });

    it('rejects a booking that is already canceled', async () => {
      mocks.carBayRepository.getByToken.mockResolvedValue(storedBooking({ status: 'canceled' }));

      await expect(sut.cancelByToken('token-1', NOW)).rejects.toThrow('no longer active');
    });
  });

  describe('staffCancel', () => {
    beforeEach(() => {
      mocks.carBayRepository.getById.mockResolvedValue(storedBooking());
      mocks.carBayRepository.update.mockResolvedValue(bookingRow({ status: 'canceled' }));
      vi.mocked(refundPayment).mockResolvedValue(true);
    });

    it('refunds only when staff ask for it', async () => {
      await sut.staffCancel({ bookingId: 'booking-1', refund: false });
      expect(refundPayment).not.toHaveBeenCalled();

      await sut.staffCancel({ bookingId: 'booking-1', refund: true });
      expect(refundPayment).toHaveBeenCalledWith(sut, expect.objectContaining({ id: 'payment-1' }));
    });

    it('has nothing to refund on a free staff booking', async () => {
      mocks.carBayRepository.getById.mockResolvedValue(
        storedBooking({ paymentId: null, payment: null }),
      );

      const result = await sut.staffCancel({ bookingId: 'booking-1', refund: true });

      expect(refundPayment).not.toHaveBeenCalled();
      expect(result.refunded).toBe(false);
    });
  });

  describe('markNoShow', () => {
    it('releases the bay without a refund', async () => {
      mocks.carBayRepository.getById.mockResolvedValue(storedBooking());
      mocks.carBayRepository.update.mockResolvedValue(bookingRow({ status: 'no_show' }));

      await sut.markNoShow('booking-1');

      expect(mocks.carBayRepository.update).toHaveBeenCalledWith('booking-1', {
        status: 'no_show',
      });
      expect(refundPayment).not.toHaveBeenCalled();
    });
  });

  describe('sendOverrunInvoice', () => {
    beforeEach(() => {
      mocks.carBayRepository.getById.mockResolvedValue(storedBooking());
      mocks.paymentRepository.save.mockImplementation(async (payment, id) =>
        factory.savedPayment(payment, id ? { id } : {}),
      );
      mocks.carBayRepository.createOverrun.mockImplementation(async (bookingId, paymentId) =>
        factory.carBayOverrun({ bookingId, paymentId }),
      );
      vi.mocked(sendTemplate).mockResolvedValue(undefined as never);
    });

    it('asks the customer to pay at the booking membership rate', async () => {
      mocks.carBayRepository.getById.mockResolvedValue(
        storedBooking({ customerType: CAR_BAY_CUSTOMER_TYPE.NON_MEMBER }),
      );

      const payment = await sut.sendOverrunInvoice({
        bookingId: 'booking-1',
        overrun: { kind: 'hourly', hours: 2 },
      });

      expect(payment).toEqual(
        expect.objectContaining({
          type: 'car_bay_overrun',
          status: 'pending',
          total: 4000,
          lineItems: [expect.objectContaining({ quantity: 2 })],
        }),
      );
      expect(mocks.carBayRepository.createOverrun).toHaveBeenCalledWith('booking-1', payment.id);
      expect(sendTemplate).toHaveBeenCalledWith(
        sut,
        'jane@example.com',
        expect.anything(),
        'car_bay_overrun',
        expect.objectContaining({
          total: '40.00',
          paymentUrl: `https://orion.example.com/pay/${payment.id}`,
        }),
      );
    });

    it('refuses to bill a staff booking', async () => {
      mocks.carBayRepository.getById.mockResolvedValue(
        storedBooking({ customerType: CAR_BAY_CUSTOMER_TYPE.STAFF }),
      );

      await expect(
        sut.sendOverrunInvoice({ bookingId: 'booking-1', overrun: { kind: 'hourly', hours: 2 } }),
      ).rejects.toThrow(CarBayRuleError);
      expect(mocks.paymentRepository.save).not.toHaveBeenCalled();
    });

    it('bills overnight stays and the days after the booking', async () => {
      const payment = await sut.sendOverrunInvoice({
        bookingId: 'booking-1',
        overrun: { kind: 'overnight', nights: 1, extraDays: 1 },
      });

      expect(payment.total).toBe(3000 + 2500);
    });
  });

  describe('sendDueReminders', () => {
    beforeEach(() => {
      vi.mocked(sendTemplate).mockResolvedValue(undefined as never);
      mocks.carBayRepository.claimReminder.mockResolvedValue(true);
    });

    it('includes the car bay pass', async () => {
      const booking = storedBooking({ createdDate: NOW.minus({ days: 3 }) });
      mocks.carBayRepository.getReminderCandidates.mockResolvedValue([booking]);

      await sut.sendDueReminders(NOW);

      expect(sendTemplate).toHaveBeenCalledWith(
        sut,
        'jane@example.com',
        expect.anything(),
        'car_bay_reminder',
        expect.objectContaining({
          passUrl: `https://orion.example.com/pass/${booking.passToken}`,
          passQrImageUrl: `https://orion.example.com/api/pass/${booking.passToken}/qr`,
        }),
      );
    });

    it('reminds bookings made more than 24 hours ahead and marks them sent', async () => {
      mocks.carBayRepository.getReminderCandidates.mockResolvedValue([
        storedBooking({ id: 'early', createdDate: NOW.minus({ days: 3 }) }),
        storedBooking({ id: 'late', createdDate: NOW }),
      ]);

      await sut.sendDueReminders(NOW);

      expect(sendTemplate).toHaveBeenCalledTimes(1);
      expect(mocks.carBayRepository.claimReminder).toHaveBeenCalledExactlyOnceWith('early', NOW);
    });

    it('skips a reminder another sweep already sent', async () => {
      mocks.carBayRepository.getReminderCandidates.mockResolvedValue([
        storedBooking({ createdDate: NOW.minus({ days: 3 }) }),
      ]);
      mocks.carBayRepository.claimReminder.mockResolvedValue(false);

      await sut.sendDueReminders(NOW);

      expect(sendTemplate).not.toHaveBeenCalled();
    });

    it('looks 24 hours ahead', async () => {
      mocks.carBayRepository.getReminderCandidates.mockResolvedValue([]);

      await sut.sendDueReminders(NOW);

      expect(mocks.carBayRepository.getReminderCandidates).toHaveBeenCalledWith(
        NOW,
        NOW.plus({ hours: 24 }),
      );
    });
  });
});
