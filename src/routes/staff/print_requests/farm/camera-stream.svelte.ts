import type { CameraTicket } from '$lib/remotes/dtos/print-farm.dto';
import { createCameraTicket } from '$lib/remotes/endpoints/farm.remote';

// OrionFarm closes each stream after 10 minutes.
const RENEW_MS = 9 * 60 * 1000;
const RETRY_MS = 5000;

/** Keeps one camera open while the page is visible. */
export class CameraStream {
  ticket = $state.raw<CameraTicket | null>(null);
  failed = $state(false);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;

  constructor(private readonly printerId: string) {}

  async open() {
    const attempt = this.stop();
    try {
      const ticket = await createCameraTicket(this.printerId);
      if (attempt !== this.attempt) return;
      this.ticket = ticket;
      this.failed = false;
      this.timer = setTimeout(() => void this.open(), RENEW_MS);
    } catch {
      if (attempt === this.attempt) this.fail();
    }
  }

  /** The stream closed or did not open, so ask for a new ticket after a pause. */
  fail() {
    this.stop();
    this.failed = true;
    this.timer = setTimeout(() => void this.open(), RETRY_MS);
  }

  stop() {
    clearTimeout(this.timer);
    this.ticket = null;
    this.attempt += 1;
    return this.attempt;
  }

  /** Call in an effect. */
  watch() {
    const follow = () => {
      if (document.visibilityState === 'visible') void this.open();
      else this.stop();
    };
    follow();
    document.addEventListener('visibilitychange', follow);
    return () => {
      document.removeEventListener('visibilitychange', follow);
      this.stop();
    };
  }
}
