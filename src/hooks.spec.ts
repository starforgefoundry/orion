import { DateTime } from 'luxon';
import { expect, it } from 'vitest';
import { transport } from './hooks';

it('keeps the instant of a DateTime and shows it in the zone of the space', () => {
  const { encode, decode } = transport.DateTime;
  const sent = DateTime.fromISO('2026-07-01T17:30:00.123Z', { zone: 'utc' });
  expect(decode(encode(sent)).toISO()).toBe('2026-07-01T12:30:00.123-05:00');
});
