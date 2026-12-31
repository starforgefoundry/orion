import { factory } from '../../../../test/factory';
import { DateTime } from 'luxon';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDuration, formatMoment, printerNote, reasonText } from './farm-display';

const NOW = '2026-12-27T12:00:00-06:00';

beforeEach(() => vi.useFakeTimers({ now: new Date(NOW) }));
afterEach(() => vi.useRealTimers());

it('rounds a duration up to a minute', () => {
  expect(formatDuration(61)).toBe('2m');
  expect(formatDuration(3900)).toBe('1h 05m');
});

it('shows the date of a moment only on a different day', () => {
  const now = DateTime.fromISO(NOW, { zone: 'America/Chicago' });

  expect(formatMoment(now)).toBe('12:00 PM');
  expect(formatMoment(now.minus({ days: 1 }))).toBe('Dec 26, 12:00 PM');
});

describe(reasonText.name, () => {
  const [red, blue] = [factory.farmMaterial(), factory.farmMaterial({ colorName: 'Blue' })];

  it('names the filament that a printer needs', () => {
    const waiting = (missing: (typeof red)[]) =>
      reasonText(factory.farmJob({ waiting: { reason: 'needs_material', missing } }));

    expect(waiting([red])).toBe('Load PLA · Red');
    expect(waiting([red, blue])).toBe('Load Red +1');
  });

  it('gives the hold before the other reasons', () => {
    const waiting = { reason: 'bed_not_clear' as const, missing: [] };

    expect(reasonText(factory.farmJob({ hold: 'payment', waiting }))).toBe('Await payment');
  });
});

it('gives the end time of a print in the zone of the makerspace', () => {
  const print = factory.farmPrint({ remainingSeconds: 1800 });

  expect(printerNote(factory.farmPrinter({ status: 'printing', print }))).toBe(
    '30m left · 12:30 PM',
  );
});
