import type { PrinterView } from '$lib/remotes/dtos/print-farm.dto';
import { factory } from '../../../../test/factory';
import { describe, expect, it, vi } from 'vitest';
import type { Farm } from './farm.svelte';
import { PrinterCardState } from './printer-card.svelte';

vi.mock('$lib/remotes/endpoints/farm.remote', () => ({}));
vi.mock('$lib/remotes/endpoints/print-queue.remote', () => ({}));

const { bed } = factory.farmPrinter();
const card = (printer: Partial<PrinterView>) =>
  new PrinterCardState({} as Farm, () => factory.farmPrinter(printer));

describe(PrinterCardState.name, () => {
  it('pauses a print and resumes a paused print', () => {
    const print = factory.farmPrint();

    expect(card({ status: 'printing', print }).pauseAction?.type).toBe('pause');
    expect(card({ status: 'paused', print }).pauseAction?.type).toBe('resume');
    expect(card({ status: 'idle' }).pauseAction).toBeUndefined();
  });

  it('clears the bed only when no print runs', () => {
    const occupied = { ...bed, state: 'needs_clear' as const };

    expect(card({ status: 'on_bed', bed: occupied }).canClearBed).toBe(true);
    expect(card({ bed: occupied, print: factory.farmPrint() }).canClearBed).toBe(false);
    expect(card({ bed: occupied, status: 'maintenance' }).canClearBed).toBe(false);
  });

  it('stops a print with its own button, not with the button of the error', () => {
    const error = {
      id: '1',
      code: '0300',
      level: 'error',
      state: 'open',
      text: 'The filament ran out.',
      actions: [
        { id: 'resume', label: 'Continue' },
        { id: 'stop', label: 'Stop' },
      ],
    } as unknown as PrinterView['errors'][number];

    const ids = (printer: Partial<PrinterView>) =>
      card({ status: 'error', errors: [error], ...printer }).errorActions.map(({ id }) => id);

    expect(ids({ print: factory.farmPrint() })).toEqual(['resume']);
    expect(ids({})).toEqual(['resume', 'stop']);
  });

  it('stops a print from the screen and a canceled plate without a choice', () => {
    const stops = (print: PrinterView['print']) => card({ print }).stopsWithoutChoice;

    expect(stops(factory.farmPrint())).toBe(true);
    expect(stops(factory.farmPrint({ job: factory.farmJob({ status: 'canceled' }) }))).toBe(true);
    expect(stops(factory.farmPrint({ job: factory.farmJob({ status: 'printing' }) }))).toBe(false);
  });

  it('keeps maintenance mode during a print from the screen', () => {
    const print = factory.farmPrint();

    expect(card({ mode: 'maintenance', print }).printsFromScreen).toBe(true);
    expect(card({ mode: 'maintenance' }).printsFromScreen).toBe(false);
  });

  it('sends no command to a printer that Orion only observes', () => {
    expect(card({ mode: 'observe' }).off).toBe(true);
    expect(card({}).off).toBe(false);
  });

  it('asks nothing about a printer that Orion only observes', () => {
    const raisedDate = factory.farmPrinter().modeDate;
    const checks: PrinterView['checks'] = [
      { reason: 'print_unknown', raisedDate, job: null, answers: ['failed'], use: [] },
    ];

    expect(card({ checks, mode: 'observe' }).check).toBeUndefined();
    expect(card({ checks }).check).toBe(checks[0]);
  });
});
