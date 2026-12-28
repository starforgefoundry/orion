import { expect, it, vi } from 'vitest';
import { SquareRepository } from './square.repository';

it('makes no call to Square with no token', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('SQUARE_TOKEN', '');

  await expect(new SquareRepository().getLocations()).rejects.toThrow('SQUARE_TOKEN');

  expect(fetch).not.toHaveBeenCalled();
});
