import { SquareRepository } from '$lib/server/repositories/square.repository';
import { SQUARE_PAYMENT_STATUS } from '$lib/server/utils/square';
import type { CreateOrderRequest, CreatePaymentRequest } from 'square';

export const FAULT = {
  REFUSED: 'refused',
  ANSWER_LOST: 'answer lost',
  NOT_RECEIVED: 'not received',
  LATE: 'late',
} as const;
type Fault = (typeof FAULT)[keyof typeof FAULT];

type Call = 'createPayment' | 'completePayment' | 'cancelPaymentByKey' | 'getPayment';
type FakePayment = { id: string; key: string; card: string; status: string; cents: number };

/** Obeys the documented rules of the Payments API. A rule that is not documented is an error. */
export class FakeSquare extends SquareRepository {
  readonly payments: FakePayment[] = [];
  /** Not documented: the answer to a cancel by key when the payment with this key already ended. */
  acceptsCancelOfEnded = false;
  private readonly faults = new Map<Call, Fault>();
  private readonly late: (() => void)[] = [];

  /** The next calls of `call` have this fault, until `works`. */
  fails(call: Call, fault: Fault) {
    this.faults.set(call, fault);
  }

  works() {
    this.faults.clear();
  }

  /** Square now does the work of the calls that it received late. */
  receiveLateCalls() {
    this.late.splice(0).forEach((work) => work());
  }

  /** Square ends each hold after its `delayDuration`. */
  endHolds() {
    for (const payment of this.payments) {
      if (payment.status === SQUARE_PAYMENT_STATUS.APPROVED) {
        payment.status = SQUARE_PAYMENT_STATUS.CANCELED;
      }
    }
  }

  get takenCents() {
    return this.payments
      .filter(({ status }) => status === SQUARE_PAYMENT_STATUS.COMPLETED)
      .reduce((total, { cents }) => total + cents, 0);
  }

  get heldCards() {
    return this.payments.filter(({ status }) => status === SQUARE_PAYMENT_STATUS.APPROVED).length;
  }

  private answer<T>(call: Call, work: () => T): T {
    const fault = this.faults.get(call);
    if (fault === FAULT.REFUSED) throw new Error('GENERIC_DECLINE');
    if (fault === FAULT.LATE) this.late.push(work);
    if (fault === FAULT.ANSWER_LOST) work();
    if (fault) throw new Error('timeout');
    return work();
  }

  private change(id: string, status: string) {
    const payment = this.payments.find((candidate) => candidate.id === id);
    if (payment?.status !== SQUARE_PAYMENT_STATUS.APPROVED) throw new Error('BAD_REQUEST');
    payment.status = status;
    return { ...payment };
  }

  override async upsertCustomer() {
    return { id: 'customer-1' };
  }

  override async createOrder({ order }: CreateOrderRequest) {
    return { id: crypto.randomUUID(), locationId: order!.locationId };
  }

  override async createPayment(request: CreatePaymentRequest) {
    const { idempotencyKey: key, sourceId: card, autocomplete, amountMoney } = request;
    const payment = {
      id: crypto.randomUUID(),
      key,
      card,
      status: autocomplete ? SQUARE_PAYMENT_STATUS.COMPLETED : SQUARE_PAYMENT_STATUS.APPROVED,
      cents: Number(amountMoney!.amount),
    };
    if (this.faults.get('createPayment') === FAULT.REFUSED) {
      this.payments.push({ ...payment, status: SQUARE_PAYMENT_STATUS.FAILED });
    }
    return this.answer('createPayment', () => {
      const first = this.payments.find((candidate) => candidate.key === key);
      if (first && first.card !== card) throw new Error('IDEMPOTENCY_KEY_REUSED');
      if (!first) this.payments.push(payment);
      return { ...(first ?? payment) };
    });
  }

  override async cancelPaymentByKey(key: string) {
    this.answer('cancelPaymentByKey', () => {
      const payment = this.payments.find((candidate) => candidate.key === key);
      if (!payment) return;
      if (this.acceptsCancelOfEnded && payment.status !== SQUARE_PAYMENT_STATUS.APPROVED) return;
      this.change(payment.id, SQUARE_PAYMENT_STATUS.CANCELED);
    });
  }

  override async completePayment(id: string) {
    return this.answer('completePayment', () => this.change(id, SQUARE_PAYMENT_STATUS.COMPLETED));
  }

  override async cancelPayment(id: string) {
    return this.change(id, SQUARE_PAYMENT_STATUS.CANCELED);
  }

  override async getPayment(id: string) {
    return this.answer('getPayment', () => this.payments.find((payment) => payment.id === id));
  }
}
