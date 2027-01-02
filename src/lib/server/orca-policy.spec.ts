import { expect, it } from 'vitest';
import { limitOrcaPolicy } from './orca-policy';

const PAGE = "script-src 'self' 'nonce-abc'";
const FILE = 'sandbox';

it.each([
  ['/orca/send', PAGE, PAGE],
  ['/print_request', PAGE, null],
  [null, PAGE, null],
  ['/files/[...key]', FILE, FILE],
])('%s with the policy %s has %s', async (id, given, kept) => {
  const response = new Response('', { headers: { 'Content-Security-Policy': given } });
  const result = await limitOrcaPolicy({
    event: { route: { id } } as never,
    resolve: () => response,
  });
  expect(result.headers.get('Content-Security-Policy')).toBe(kept);
});
