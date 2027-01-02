import type { components } from '$lib/server/farm/plugin-api';
import { ProblemError, type Problem } from './problem';

type Schemas = components['schemas'];

/** The version of the bridge that these pages need. README.md tells when to increase it. */
export const BRIDGE_VERSION = 1;

export interface Identity {
  email: string;
  name: string;
}

export interface Session {
  /** The version of the bridge that the plugin has. */
  version: number;
  /** Absent when signed out, as `identity`. */
  token?: string;
  identity?: Identity;
}

export interface LocalPlate {
  plate_index: number;
  name: string;
  /** A data URL. */
  picture?: string;
}

export interface SelectedPreset {
  kind: Schemas['PresetKind'];
  name: string;
  /** The JSON file of OrcaSlicer. Absent for a system preset, a hosted preset and a preset with unsaved changes. */
  content?: Record<string, unknown>;
}

export interface Selection {
  /** Absent when the farm does not have the selected printer. */
  printer_model?: string;
  presets: SelectedPreset[];
}

export type JobFile = 'sliced' | 'project';

/** The calls that the plugin answers. */
export interface Calls {
  session(): Session;
  /** Continues until the staff member approves. Sends the event `sign-in-code`. */
  signIn(): Session;
  /** Revokes the token and removes it from the computer. */
  signOut(): void;
  /** Opens an address of Orion in the browser of the computer. */
  openBrowser(args: { url: string }): void;
  /** Writes the hosted presets to OrcaSlicer. `reload_error` tells why OrcaSlicer did not load them. */
  syncBundle(): { reload_error?: string };

  /** The account window only. */
  selection(): Selection;

  /** The send window only, as all calls below. `job_id` is a new UUID for each print job. */
  plates(): { job_id: string; project_name: string; plates: LocalPlate[] };
  /** Writes the project file, for the next `upload` of `project`. */
  exportProject(): void;
  /** Sends a file to a path below `/api/farm/v1/` and gives the JSON reply. Sends the event `upload-progress`. */
  upload(args: { file: JobFile; path: string; query: Record<string, string> }): unknown;
  /** Ends the print job with success, closes the window and shows a toast with a link to Orion. */
  finish(args: { text: string; link_text: string; link_url: string }): void;
}

export interface Events {
  'sign-in-code': { user_code: string; expires_in: number };
  'upload-progress': { file: JobFile; percent: number };
}

/** OrcaSlicer adds this object to each page of a plugin window. */
interface OrcaWindow {
  postMessage(data: unknown): void;
  onMessage(handler: (data: unknown) => void): void;
  close(): void;
}

declare global {
  interface Window {
    orca?: OrcaWindow;
  }
}

type Message =
  | { type: 'reply'; id: string; result?: unknown; error?: Problem }
  | { [Name in keyof Events]: { type: Name } & Events[Name] }[keyof Events];

interface Reply {
  resolve: (result: never) => void;
  reject: (error: ProblemError) => void;
}

const KEY_ITEM = 'orca-bridge-key';

export class Bridge {
  private readonly waiting = new Map<string, Reply>();
  private readonly listeners = new Map<string, (event: never) => void>();

  constructor(
    private readonly orca: OrcaWindow,
    private readonly key: string,
  ) {
    orca.onMessage((data) => this.receive(data as Message));
  }

  call = <Name extends keyof Calls>(name: Name, ...args: Parameters<Calls[Name]>) =>
    new Promise<ReturnType<Calls[Name]>>((resolve, reject) => {
      const id = String(Math.random());
      this.waiting.set(id, { resolve, reject });
      this.orca.postMessage({ id, key: this.key, call: name, args: args[0] ?? {} });
    });

  listen = <Name extends keyof Events>(name: Name, handler: (event: Events[Name]) => void) => {
    this.listeners.set(name, handler);
  };

  close = () => this.orca.close();

  private receive(message: Message) {
    if (message.type !== 'reply') {
      this.listeners.get(message.type)?.(message as never);
      return;
    }
    const reply = this.waiting.get(message.id);
    this.waiting.delete(message.id);
    if (message.error) reply?.reject(new ProblemError(message.error));
    else reply?.resolve(message.result as never);
  }
}

/** The plugin puts the key of the window in the fragment. A reload of the page does not have it. */
export function openBridge(): Bridge | undefined {
  const key = location.hash.slice(1) || sessionStorage.getItem(KEY_ITEM);
  if (!window.orca || !key) return;
  sessionStorage.setItem(KEY_ITEM, key);
  return new Bridge(window.orca, key);
}
