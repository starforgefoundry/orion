import { request } from '$test/orca';
import { expect, it } from 'vitest';
import { requestStatus } from './request-status';

it.each([
  [{}, 'No payment'],
  [{ is_quote: true }, 'Quote request'],
  [{ is_quote: true, payment_status: 'quote' }, 'Quote Sent'],
  [{ payer: 'organization', organization_name: 'Robotics Club' }, 'Robotics Club pays'],
  [{ payment_status: 'paid' }, 'Paid'],
] as const)('%o is %s', (changes, label) => {
  expect(requestStatus(request('Rover arm', 'Priya Nolan', changes)).label).toBe(label);
});
