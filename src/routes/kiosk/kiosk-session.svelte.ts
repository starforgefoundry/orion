import { KIOSK_CHECK_IN_STATUS, type KioskCheckInResult } from '$lib/remotes/dtos/kiosk.dto';
import { checkInKiosk } from '$lib/remotes/endpoints/kiosk.remote';
import { isHttpError } from '@sveltejs/kit';

const RESULT_DISPLAY_MS = 6_000;
const GUEST_OFFER_DISPLAY_MS = 10_000;
const EMAIL_SENT_DISPLAY_MS = 5_000;
const FORM_IDLE_TIMEOUT_MS = 3 * 60_000;
// The camera reports a held pass on every frame; it must leave view this long to scan again.
const REPEAT_SCAN_COOLDOWN_MS = 8_000;
const UNAUTHORIZED = 401;

export const KIOSK_SCREEN = {
  SCANNING: 'scanning',
  CHECKING: 'checking',
  RESULT: 'result',
  WAIVER: 'waiver',
  PASS_EMAIL: 'pass_email',
  GUEST_PASS: 'guest_pass',
  EMAIL_SENT: 'email_sent',
  UNPAIRED: 'unpaired',
} as const;

export const KIOSK_ERROR = 'error';

type NeedsWaiver = Extract<
  KioskCheckInResult,
  { status: typeof KIOSK_CHECK_IN_STATUS.NEEDS_WAIVER }
>;
type KioskError = { status: typeof KIOSK_ERROR };
export type KioskDisplayResult = Exclude<KioskCheckInResult, NeedsWaiver> | KioskError;

/** The screen on the kiosk, with only the data that screen needs. */
type KioskView =
  | {
      screen:
        | typeof KIOSK_SCREEN.SCANNING
        | typeof KIOSK_SCREEN.CHECKING
        | typeof KIOSK_SCREEN.UNPAIRED;
    }
  | { screen: typeof KIOSK_SCREEN.RESULT; result: KioskDisplayResult }
  | { screen: typeof KIOSK_SCREEN.WAIVER; waiver: NeedsWaiver }
  /** `requestId` keys a fresh form so the last person's address never carries over. */
  | { screen: typeof KIOSK_SCREEN.PASS_EMAIL; requestId: string }
  | { screen: typeof KIOSK_SCREEN.GUEST_PASS; hostPassToken: string }
  | { screen: typeof KIOSK_SCREEN.EMAIL_SENT; title: string; detail: string };

export class KioskSession {
  view = $state.raw<KioskView>({ screen: KIOSK_SCREEN.SCANNING });

  #lastScan: { value: string; at: number } | null = null;
  #returnTimer: ReturnType<typeof setTimeout> | undefined;

  async scan(value: string) {
    if (this.#isRepeat(value)) {
      this.#lastScan = { value, at: Date.now() };
      return;
    }
    if (this.view.screen !== KIOSK_SCREEN.SCANNING) return;

    this.#lastScan = { value, at: Date.now() };
    this.view = { screen: KIOSK_SCREEN.CHECKING };

    try {
      this.show(await checkInKiosk(value));
    } catch (error) {
      this.fail(error);
    }
  }

  show(result: KioskCheckInResult | KioskError) {
    if (result.status === KIOSK_CHECK_IN_STATUS.NEEDS_WAIVER) {
      this.#open({ screen: KIOSK_SCREEN.WAIVER, waiver: result }, FORM_IDLE_TIMEOUT_MS);
      return;
    }

    const displayMs = 'hostPassToken' in result ? GUEST_OFFER_DISPLAY_MS : RESULT_DISPLAY_MS;
    this.#open({ screen: KIOSK_SCREEN.RESULT, result }, displayMs);
  }

  requestPassEmail() {
    if (this.view.screen !== KIOSK_SCREEN.SCANNING) return;

    const requestId = crypto.randomUUID();
    this.#open({ screen: KIOSK_SCREEN.PASS_EMAIL, requestId }, FORM_IDLE_TIMEOUT_MS);
  }

  inviteGuest(hostPassToken: string) {
    this.#open({ screen: KIOSK_SCREEN.GUEST_PASS, hostPassToken }, FORM_IDLE_TIMEOUT_MS);
  }

  emailSent(title: string, detail: string) {
    this.#open({ screen: KIOSK_SCREEN.EMAIL_SENT, title, detail }, EMAIL_SENT_DISPLAY_MS);
  }

  /** Form screens call this while someone is still filling them in. */
  keepFormOpen() {
    this.#returnAfter(FORM_IDLE_TIMEOUT_MS);
  }

  reset() {
    clearTimeout(this.#returnTimer);
    if (this.view.screen === KIOSK_SCREEN.UNPAIRED) return;

    if (this.#lastScan) this.#lastScan.at = Date.now();
    this.view = { screen: KIOSK_SCREEN.SCANNING };
  }

  destroy() {
    clearTimeout(this.#returnTimer);
  }

  fail(error: unknown) {
    if (isHttpError(error, UNAUTHORIZED)) {
      clearTimeout(this.#returnTimer);
      this.view = { screen: KIOSK_SCREEN.UNPAIRED };
      return;
    }
    this.show({ status: KIOSK_ERROR });
  }

  #isRepeat(value: string) {
    return (
      this.#lastScan?.value === value && Date.now() - this.#lastScan.at < REPEAT_SCAN_COOLDOWN_MS
    );
  }

  #open(view: KioskView, returnAfterMs: number) {
    this.view = view;
    this.#returnAfter(returnAfterMs);
  }

  #returnAfter(delayMs: number) {
    clearTimeout(this.#returnTimer);
    this.#returnTimer = setTimeout(() => this.reset(), delayMs);
  }
}
