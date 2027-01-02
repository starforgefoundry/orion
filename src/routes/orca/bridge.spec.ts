import { expect, it, vi } from 'vitest';
import { Bridge, openBridge } from './bridge';

interface Posted {
  id: string;
  key: string;
  call: string;
  args: object;
}

function fakeWindow() {
  const posted: Posted[] = [];
  const handlers: ((data: unknown) => void)[] = [];
  const orca = {
    postMessage: (data: unknown) => posted.push(data as Posted),
    onMessage: (handler: (data: unknown) => void) => handlers.push(handler),
    close: () => {},
  };
  return { orca, posted, receive: (data: unknown) => handlers.forEach((handler) => handler(data)) };
}

it('sends the key, and gives each reply to its call', async () => {
  const { orca, posted, receive } = fakeWindow();
  const bridge = new Bridge(orca, 'secret');
  const session = bridge.call('session');
  const browser = bridge.call('openBrowser', { url: 'https://orion.example.com/' });
  expect(posted).toMatchObject([
    { key: 'secret', call: 'session', args: {} },
    { key: 'secret', call: 'openBrowser', args: { url: 'https://orion.example.com/' } },
  ]);
  receive({ type: 'reply', id: posted[1].id, error: { type: 'failed', title: 'Blocked' } });
  receive({ type: 'reply', id: posted[0].id, result: { version: 1 } });
  await expect(session).resolves.toEqual({ version: 1 });
  await expect(browser).rejects.toMatchObject({ problem: { type: 'failed' } });
});

it('keeps the key of the fragment for a reload', () => {
  const stored = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  });
  vi.stubGlobal('window', { orca: fakeWindow().orca });
  vi.stubGlobal('location', { hash: '' });
  expect(openBridge()).toBeUndefined();
  vi.stubGlobal('location', { hash: '#secret' });
  expect(openBridge()).toBeDefined();
  vi.stubGlobal('location', { hash: '' });
  expect(openBridge()).toBeDefined();
});
