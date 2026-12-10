import { describe, expect, it, vi } from 'vitest';
import { singleFlight } from './single-flight';

describe('singleFlight', () => {
  it('runs a task once for callers that come while it runs', async () => {
    let finish: (value: string) => void = () => undefined;
    const task = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));

    const first = singleFlight('calendar', task);
    const second = singleFlight('calendar', task);
    finish('calendar-1');

    expect(await first).toBe('calendar-1');
    expect(await second).toBe('calendar-1');
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('runs the task again after the first run ends', async () => {
    const task = vi.fn(async () => 'calendar-1');

    await singleFlight('hours', task);
    await singleFlight('hours', task);

    expect(task).toHaveBeenCalledTimes(2);
  });
});
