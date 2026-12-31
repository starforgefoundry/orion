import type { ProjectFileView } from '$lib/remotes/dtos/print-farm.dto';
import { factory } from '../../../../test/factory';
import { expect, it, vi } from 'vitest';
import { plateCopies, projectFileVersions } from './request-plates.svelte';

vi.mock('$lib/remotes/endpoints/farm-settings.remote', () => ({}));
vi.mock('$lib/remotes/endpoints/print-queue.remote', () => ({}));
vi.mock('$lib/remotes/endpoints/print-payment.remote', () => ({}));
vi.mock('../farm/farm.svelte', () => ({ FARM_POLL_MS: 0 }));

it('shows the newest print of each copy, with its failures', () => {
  const second = factory.farmJob({ copyNumber: 2 });
  const reprint = factory.farmJob({ copyNumber: 1, isReprint: true });
  const stopped = factory.farmJob({ copyNumber: 1, outcome: 'stopped' });
  const failed = factory.farmJob({ copyNumber: 1, outcome: 'failed' });

  const copies = plateCopies(factory.plateView({ jobs: [second, reprint, stopped, failed] }));

  expect(copies).toEqual([
    { copyNumber: 1, job: reprint, failures: [failed] },
    { copyNumber: 2, job: second, failures: [] },
  ]);
});

it('puts the older versions behind the newest file of each printer model', () => {
  const file = (id: string, printerModel: string) => ({ id, printerModel }) as ProjectFileView;
  const [h2s, newP1s, oldP1s] = [file('3', 'H2S'), file('2', 'P1S'), file('1', 'P1S')];

  expect(projectFileVersions([h2s, newP1s, oldP1s])).toEqual([
    { newest: h2s, earlier: [] },
    { newest: newP1s, earlier: [oldP1s] },
  ]);
});
