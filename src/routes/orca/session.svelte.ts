import { createContext } from 'svelte';
import { BRIDGE_VERSION, type Bridge, type Identity, type Session } from './bridge';
import type { OrionApi } from './orion-api';
import { ProblemError, type Problem } from './problem';

const TICK_MS = 1000;
const DEVICE_PAGE = '/staff/device';

export const [getSession, setSession] = createContext<SessionManager>();

/** The plugin, the API of Orion, and the staff member who uses them. */
export class SessionManager {
  identity = $state.raw<Identity>();
  outdated = $state(false);
  code = $state<string>();
  problem = $state.raw<Problem>();
  onSignedIn: () => void = () => {};
  private expiresAt = $state(0);
  private now = $state(0);

  readonly remainingMs = $derived(this.expiresAt - this.now);

  constructor(
    readonly bridge: Pick<Bridge, keyof Bridge>,
    readonly api: Pick<OrionApi, keyof OrionApi>,
  ) {
    bridge.listen('sign-in-code', ({ user_code, expires_in }) => {
      this.code = user_code;
      this.now = Date.now();
      this.expiresAt = this.now + expires_in * TICK_MS;
      void this.openBrowser();
    });
  }

  open = async () => {
    const session = await this.bridge.call('session');
    this.outdated = session.version < BRIDGE_VERSION;
    this.accept(session);
  };

  signIn = async () => {
    this.identity = undefined;
    this.code = undefined;
    this.problem = undefined;
    const clock = setInterval(() => (this.now = Date.now()), TICK_MS);
    try {
      this.accept(await this.bridge.call('signIn'));
      this.onSignedIn();
    } catch (error) {
      this.problem = (error as ProblemError).problem;
    } finally {
      clearInterval(clock);
    }
  };

  signOut = async () => {
    await this.bridge.call('signOut');
    void this.signIn();
  };

  /** OrcaSlicer can block the browser, and the code stays on the page. */
  openBrowser = () =>
    this.bridge.call('openBrowser', { url: `${location.origin}${DEVICE_PAGE}` }).catch(() => {});

  private accept({ token, identity }: Session) {
    this.api.token = token;
    this.identity = identity;
  }
}
