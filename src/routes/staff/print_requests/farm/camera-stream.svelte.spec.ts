import type { CameraTicket } from '$lib/remotes/dtos/print-farm.dto';
import { createCameraTicket } from '$lib/remotes/endpoints/farm.remote';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraStream } from './camera-stream.svelte';

vi.mock('$lib/remotes/endpoints/farm.remote', () => ({ createCameraTicket: vi.fn() }));

const MINUTE_MS = 60_000;
const ticket = (url: string) => ({ kind: 'mjpeg', url }) as unknown as CameraTicket;
/** A ticket call that ends when the test says so. */
type TicketCall = ReturnType<typeof createCameraTicket>;

describe(CameraStream.name, () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('gets a new ticket before OrionFarm closes the stream', async () => {
    vi.mocked(createCameraTicket).mockResolvedValueOnce(ticket('/1'));
    vi.mocked(createCameraTicket).mockResolvedValueOnce(ticket('/2'));
    const stream = new CameraStream('p1s-1');

    await stream.open();
    expect(stream.ticket?.url).toBe('/1');

    await vi.advanceTimersByTimeAsync(9 * MINUTE_MS);
    expect(stream.ticket?.url).toBe('/2');
    stream.stop();
  });

  it('tries again after a failure', async () => {
    vi.mocked(createCameraTicket).mockRejectedValueOnce(new Error('offline'));
    vi.mocked(createCameraTicket).mockResolvedValueOnce(ticket('/1'));
    const stream = new CameraStream('p1s-1');

    await stream.open();
    expect(stream.failed).toBe(true);

    await vi.advanceTimersByTimeAsync(5000);
    expect(stream.failed).toBe(false);
    expect(stream.ticket?.url).toBe('/1');
    stream.stop();
  });

  it('ignores a ticket that arrives after the camera closed', async () => {
    let reply!: (ticket: CameraTicket) => void;
    const pending = new Promise<CameraTicket>((resolve) => (reply = resolve));
    vi.mocked(createCameraTicket).mockReturnValueOnce(pending as TicketCall);
    const stream = new CameraStream('p1s-1');

    const opened = stream.open();
    stream.stop();
    reply(ticket('/1'));
    await opened;

    expect(stream.ticket).toBeNull();
  });
});
