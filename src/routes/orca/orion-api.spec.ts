import { beforeEach, expect, it, vi } from 'vitest';
import { OrionApi } from './orion-api';

const problem = (type: string, status: number) =>
  Response.json(
    { type, title: type, status },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );

beforeEach(() => {
  vi.stubGlobal('location', { origin: 'https://orion.example.com' });
});

it('sends the token', async () => {
  const fetch = vi.fn(async (_request: Request) => Response.json({ requests: [] }));
  vi.stubGlobal('fetch', fetch);
  const api = new OrionApi();
  api.token = 'token';

  await expect(api.requests('rover & arm')).resolves.toEqual({ requests: [] });
  const [[request]] = fetch.mock.calls;
  expect(request.url).toBe(
    'https://orion.example.com/api/farm/v1/requests?query=rover%20%26%20arm',
  );
  expect(request.headers.get('Authorization')).toBe('Bearer token');
});

it.each<[string, () => Promise<Response>]>([
  ['not_staff', async () => problem('not_staff', 403)],
  ['unavailable', async () => problem('not_staff', 500)],
  ['unavailable', async () => new Response('Bad gateway', { status: 404 })],
  ['unavailable', async () => Promise.reject(new TypeError('Failed to fetch'))],
])('gives the problem %s', async (type, reply) => {
  vi.stubGlobal('fetch', reply);
  await expect(new OrionApi().me()).rejects.toMatchObject({ problem: { type } });
});
