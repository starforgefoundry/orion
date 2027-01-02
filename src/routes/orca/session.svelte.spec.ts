import { FakeOrca } from '$test/orca';
import { beforeEach, expect, it, vi } from 'vitest';
import { BRIDGE_VERSION } from './bridge';

let orca: FakeOrca;

beforeEach(() => {
  vi.stubGlobal('location', { origin: 'https://orion.example.com' });
  orca = new FakeOrca();
});

it('gives the token of the plugin to the API', async () => {
  const session = await orca.open();
  expect([session.api.token, session.outdated]).toEqual(['token', false]);
});

it('knows a plugin that is too old', async () => {
  orca.session = { version: BRIDGE_VERSION - 1 };
  expect((await orca.open()).outdated).toBe(true);
});

it('shows the code while it waits, and starts again after a refusal', async () => {
  orca.session = { version: BRIDGE_VERSION };
  orca.problems.signIn = ['access_denied'];
  const session = await orca.open();
  session.onSignedIn = vi.fn();
  const waiting = session.signIn();
  orca.emit('sign-in-code', { user_code: 'WDJB-MJHT', expires_in: 600 });
  expect([session.code, session.remainingMs]).toEqual(['WDJB-MJHT', 600_000]);
  expect(orca.of('openBrowser')).toEqual([{ url: 'https://orion.example.com/staff/device' }]);
  await waiting;
  expect(session.problem?.type).toBe('access_denied');
  expect(session.onSignedIn).not.toHaveBeenCalled();
  await session.signIn();
  expect([session.code, session.problem, session.api.token]).toEqual([
    undefined,
    undefined,
    'token',
  ]);
  expect(session.onSignedIn).toHaveBeenCalledOnce();
});
