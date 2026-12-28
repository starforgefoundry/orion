import { getFarm } from '$lib/remotes/endpoints/farm.remote';
import { getPlateQueue } from '$lib/remotes/endpoints/print-queue.remote';
import type { FarmJobView } from '$lib/remotes/dtos/print-farm.dto';
import { factory } from '../../../../test/factory';
import { describe, expect, it, vi } from 'vitest';
import { Farm } from './farm.svelte';

vi.mock('$lib/remotes/endpoints/farm.remote', () => ({ getFarm: vi.fn() }));
vi.mock('$lib/remotes/endpoints/print-queue.remote', () => ({ getPlateQueue: vi.fn() }));
vi.mock('$lib/frontend/poll-query.svelte', () => ({ pollQuery: vi.fn() }));

const RED = factory.farmMaterial();
const loaded = factory.farmSlot({ state: 'assigned', material: RED });
const redPlate = (overrides: Partial<FarmJobView> = {}) =>
  factory.farmJob({ filaments: [factory.farmFilament(RED)], ...overrides });

describe(Farm.name, () => {
  function farmWith(queued: FarmJobView[]) {
    vi.mocked(getPlateQueue).mockReturnValue({
      current: { active: [], queued, held: [] },
    } as unknown as ReturnType<typeof getPlateQueue>);
    vi.mocked(getFarm).mockReturnValue({
      current: { enabled: true, online: true, dispatch: null, printers: [] },
    } as unknown as ReturnType<typeof getFarm>);
    return new Farm();
  }

  it('gives a printer the first plate of its model that it has the filament for', () => {
    const otherModel = redPlate({ printerModel: 'H2S' });
    const otherPrinter = redPlate({ target: { id: 'p1s-2', name: 'P1S 2' } });
    const blue = redPlate({ filaments: [factory.farmFilament(factory.farmMaterial())] });
    const red = redPlate();
    const farm = farmWith([otherModel, otherPrinter, blue, red]);

    expect(farm.next(factory.farmPrinter({ slots: [loaded] }))).toEqual(red);
  });

  it.each([{ mode: 'maintenance' as const }, { status: 'offline' as const }])(
    'gives no plate to a printer with %o',
    (state) => {
      const farm = farmWith([redPlate()]);

      expect(farm.next(factory.farmPrinter({ slots: [loaded], ...state }))).toBeUndefined();
    },
  );

  it('names the plate that waits for a filament on one printer', () => {
    const target = { id: 'p1s-1', name: 'P1S 1' };
    const farm = farmWith([redPlate(), redPlate({ id: 'targeted', target })]);

    expect(farm.blocked(factory.farmPrinter())?.id).toBe('targeted');
  });
});
