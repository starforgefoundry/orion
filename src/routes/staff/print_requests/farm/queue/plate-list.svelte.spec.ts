import type { FarmJobView, PlateQueue } from '$lib/remotes/dtos/print-farm.dto';
import { getPrintHistory } from '$lib/remotes/endpoints/print-queue.remote';
import { DateTime } from 'luxon';
import { factory } from '../../../../../test/factory';
import { describe, expect, it, vi } from 'vitest';
import type { Farm } from '../farm.svelte';
import { moveInQueue, PlateList, PLATE_FILTER } from './plate-list.svelte';

vi.mock('$lib/frontend/poll-query.svelte', () => ({ pollQuery: vi.fn() }));
vi.mock('$lib/remotes/endpoints/print-queue.remote', () => ({
  getPlateQueue: vi.fn(),
  getPrintHistory: vi.fn(),
  moveJob: vi.fn(),
}));

const PRINTERS = [
  factory.farmPrinter(),
  factory.farmPrinter({ id: 'p1s-2', name: 'P1S 2' }),
  factory.farmPrinter({ id: 'h2s-1', name: 'H2S 1', model: 'H2S' }),
];

function listWith(
  queue: Partial<PlateQueue>,
  printerFilter: string | null | (() => string | null) = null,
) {
  const current = { active: [], queued: [], held: [], ...queue };
  const farm = {
    printers: PRINTERS,
    queued: current.queued,
    queueQuery: { current },
    printer: (id: string) => PRINTERS.find((printer) => printer.id === id),
  } as unknown as Farm;
  return new PlateList(
    farm,
    typeof printerFilter === 'function' ? printerFilter : () => printerFilter,
  );
}

const names = (list: PlateList) =>
  list.groups.map(({ title, jobs }) => [title, ...jobs.map(({ plateName }) => plateName)]);
const plate = (plateName: string, overrides: Partial<FarmJobView> = {}) =>
  factory.farmJob({ plateName, ...overrides });

describe(PlateList.name, () => {
  it('shows only the groups of the filter that have a plate', () => {
    const list = listWith({ queued: [plate('Lid')], held: [plate('Base')] });
    expect(names(list)).toEqual([
      ['Queued', 'Lid'],
      ['Held', 'Base'],
    ]);

    list.filter = PLATE_FILTER.HELD;
    expect(names(list)).toEqual([['Held', 'Base']]);
  });

  it('shows a printer the plates that can print on it', () => {
    const queued = [
      plate('Any'),
      plate('Other model', { printerModel: 'H2S' }),
      plate('Here', { target: { id: 'p1s-1', name: 'P1S 1' } }),
      plate('There', { target: { id: 'p1s-2', name: 'P1S 2' } }),
    ];

    expect(names(listWith({ queued }, 'p1s-1'))).toEqual([['Queued', 'Any', 'Here']]);
    expect(names(listWith({ queued }, 'Any P1S'))).toEqual([['Queued', 'Any']]);
  });

  it('finds a plate by its customer and its filament', () => {
    const filaments = [factory.farmFilament(factory.farmMaterial({ colorName: 'Teal' }))];
    vi.mocked(getPrintHistory).mockReturnValue({
      current: { rows: [], hasMore: false },
    } as never);
    const list = listWith({ queued: [plate('Lid'), plate('Base', { filaments })] });

    list.search = 'teal';
    expect(names(list)).toEqual([['Queued', 'Base']]);

    list.search = 'jordan';
    expect(names(list)).toEqual([['Queued', 'Lid', 'Base']]);
  });

  it('loads the next history page from the end of the last row', () => {
    const endedDate = DateTime.fromISO('2026-12-26T12:00:00Z');
    vi.mocked(getPrintHistory).mockImplementation((({ before }: { before?: DateTime }) => ({
      current: {
        rows: [{ kind: 'job', job: plate(before ? 'Second' : 'First', { endedDate }) }],
        hasMore: !before,
      },
    })) as never);
    let printerId = $state<string | null>(null);
    const list = listWith({}, () => printerId);
    list.filter = PLATE_FILTER.HISTORY;
    expect(list.hasMore).toBe(true);

    list.loadMore();

    expect(list.history).toHaveLength(2);
    expect(getPrintHistory).toHaveBeenLastCalledWith({ before: endedDate, printerId: undefined });
    expect(list.hasMore).toBe(false);

    printerId = PRINTERS[0].id;
    expect(list.hasMore).toBe(true);
  });
});

describe(moveInQueue.name, () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => factory.farmJob({ id }));
  const queue: PlateQueue = { active: [], queued: [a, b, c], held: [] };

  it.each([
    ['c', null, ['c', 'a', 'b']],
    ['a', 'b', ['b', 'a', 'c']],
  ])('puts %s after %s', (jobId, afterJobId, expected) => {
    expect(moveInQueue(queue, jobId, afterJobId).queued.map(({ id }) => id)).toEqual(expected);
  });
});
