const pending = new Map<string, Promise<unknown>>();

/** Runs `task` once at a time for each key. Callers that come while it runs get the same result. */
export function singleFlight<T>(key: string, task: () => Promise<T>): Promise<T> {
  const running = pending.get(key);
  if (running) return running as Promise<T>;

  const started = task().finally(() => pending.delete(key));
  pending.set(key, started);
  return started;
}
