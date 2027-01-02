import { SquareClient } from 'square';
import { describe, expect, it, vi } from 'vitest';
import { SquareRepository } from './square.repository';

describe('SquareRepository.updateLocationHours', () => {
  it('clears the hours when no day is open', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({}));
    const repository = new SquareRepository(undefined, new SquareClient({ token: 'token', fetch }));

    await repository.updateLocationHours('location', []);

    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({
      location: { business_hours: null },
    });
  });
});

it('makes no call to Square with no token', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  vi.stubEnv('SQUARE_TOKEN', '');

  await expect(new SquareRepository().getLocations()).rejects.toThrow('SQUARE_TOKEN');

  expect(fetch).not.toHaveBeenCalled();
});
