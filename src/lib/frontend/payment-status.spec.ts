import { PAYMENT_STATUS } from '$lib/utils/billing';
import { DateTime } from 'luxon';
import { expect, it } from 'vitest';
import { PAYMENT_STATUS_DISPLAY, paymentStatusDisplay } from './payment-status';

it('tells staff that the refund of a canceled request is not finished', () => {
  const releaseStartedAt = DateTime.now();

  const { label } = paymentStatusDisplay({ status: PAYMENT_STATUS.PAID, releaseStartedAt });

  expect(label).toBe('Refund Not Finished');
  expect(paymentStatusDisplay({ status: PAYMENT_STATUS.REFUNDED, releaseStartedAt })).toBe(
    PAYMENT_STATUS_DISPLAY.refunded,
  );
});
