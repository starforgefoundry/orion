import { env } from '$env/dynamic/private';
import { ConflictError, UserError } from '$lib/errors';
import { HTTP_STATUS } from '$lib/http';
import type { components, paths } from '$lib/server/farm/farm-api';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { singleFlight } from '$lib/server/utils/single-flight';
import createClient from 'openapi-fetch';

type Schemas = components['schemas'];
export type FarmPrinter = Schemas['Printer'];
export type FarmPrinterList = Schemas['PrinterList'];
export type FarmPrint = Schemas['Print'];
export type FarmCommand = Schemas['Command'];
export type SlotSetting = Schemas['SlotSetting'];

const READ_TIMEOUT_MS = 5000;
// OrionFarm waits 15 s for the printer.
const COMMAND_TIMEOUT_MS = 20_000;
const PRINTERS_TTL_MS = 2000;
const PRINTERS_KEY = 'farm printers';

export class FarmOfflineError extends UserError {
  override readonly status = HTTP_STATUS.SERVICE_UNAVAILABLE;

  constructor(options?: ErrorOptions) {
    super('The farm is offline.', options);
  }
}

/** A guard of OrionFarm refused the call, and nothing went to the printer. */
export class FarmRefusedError extends ConflictError {
  readonly code: Schemas['ErrorCode'];

  constructor({ type, detail, title }: Schemas['Error']) {
    super(detail || title);
    this.code = type;
  }
}

type Reply<T> = { data?: T; error?: Schemas['Error']; response: Response };

/** Live state and commands of the printers. Jobs go through `FarmJobRepository`. */
export class FarmRepository extends BaseRepository {
  private printers?: { list: FarmPrinterList; readAt: number };

  private client(timeoutMs = READ_TIMEOUT_MS) {
    return createClient<paths>({
      baseUrl: env.FARM_URL,
      headers: { Authorization: `Bearer ${env.FARM_TOKEN}` },
      fetch: (request) => fetch(request, { signal: AbortSignal.timeout(timeoutMs) }),
    });
  }

  private async send<T>(call: () => Promise<Reply<T>>): Promise<T> {
    if (!env.FARM_URL) throw new FarmOfflineError();
    const reply = await call().catch((cause: unknown) => {
      throw new FarmOfflineError({ cause });
    });
    if (reply.response.ok) return reply.data as T;
    if (reply.response.status >= HTTP_STATUS.INTERNAL_SERVER_ERROR || !reply.error?.type) {
      throw new FarmOfflineError({ cause: reply.error });
    }
    throw new FarmRefusedError(reply.error);
  }

  /** A farm that answers but cannot write to Postgres is not healthy. */
  async isHealthy() {
    if (!env.FARM_URL) return false;
    const { response } = await this.client()
      .GET('/healthz')
      .catch(() => ({ response: undefined }));
    return response?.ok ?? false;
  }

  /** Keeps the list for a short time, because each open page asks for it. */
  async listPrinters() {
    if (this.printers && Date.now() - this.printers.readAt < PRINTERS_TTL_MS) {
      return this.printers.list;
    }
    return await singleFlight(PRINTERS_KEY, async () => {
      const list = await this.send(() => this.client().GET('/v1/printers'));
      this.printers = { list, readAt: Date.now() };
      return list;
    });
  }

  private changed<T>(result: T) {
    this.printers = undefined;
    return result;
  }

  async addPrinter(body: Schemas['PrinterCreate']) {
    return this.changed(
      await this.send(() => this.client(COMMAND_TIMEOUT_MS).POST('/v1/printers', { body })),
    );
  }

  async getConnection(printerId: string) {
    return await this.send(() =>
      this.client().GET('/v1/printers/{printer_id}/connection', {
        params: { path: { printer_id: printerId } },
      }),
    );
  }

  async setConnection(printerId: string, body: Schemas['PrinterConnectionChange']) {
    return this.changed(
      await this.send(() =>
        this.client(COMMAND_TIMEOUT_MS).PUT('/v1/printers/{printer_id}/connection', {
          params: { path: { printer_id: printerId } },
          body,
        }),
      ),
    );
  }

  async removePrinter(printerId: string) {
    this.changed(
      await this.send(() =>
        this.client().DELETE('/v1/printers/{printer_id}', {
          params: { path: { printer_id: printerId } },
        }),
      ),
    );
  }

  async command(printerId: string, body: FarmCommand) {
    return this.changed(
      await this.send(() =>
        this.client(COMMAND_TIMEOUT_MS).POST('/v1/printers/{printer_id}/commands', {
          params: { path: { printer_id: printerId } },
          body,
        }),
      ),
    );
  }

  async setSlot(printerId: string, slot: number, body: Schemas['SlotAssignment']) {
    return this.changed(
      await this.send(() =>
        this.client().PUT('/v1/printers/{printer_id}/slots/{slot}', {
          params: { path: { printer_id: printerId, slot } },
          body,
        }),
      ),
    );
  }

  async setMode(printerId: string, body: Schemas['ModeChange']) {
    return this.changed(
      await this.send(() =>
        this.client().PUT('/v1/printers/{printer_id}/mode', {
          params: { path: { printer_id: printerId } },
          body,
        }),
      ),
    );
  }

  async setDispatch(on: boolean, actor: string) {
    return this.changed(
      await this.send(() => this.client().PUT('/v1/dispatch', { body: { on, actor } })),
    );
  }

  async createStreamTicket(printerId: string) {
    return await this.send(() =>
      this.client().POST('/v1/printers/{printer_id}/stream-ticket', {
        params: { path: { printer_id: printerId } },
      }),
    );
  }

  async listPrints(query: { printer_id?: string; from?: string; to?: string; has_job?: boolean }) {
    const { prints } = await this.send(() =>
      this.client().GET('/v1/prints', { params: { query } }),
    );
    return prints;
  }

  async listButtons() {
    return (await this.send(() => this.client().GET('/v1/buttons'))).buttons;
  }

  async createButton() {
    return await this.send(() => this.client().POST('/v1/buttons'));
  }

  async createButtonToken(id: string) {
    return await this.send(() =>
      this.client().POST('/v1/buttons/{button_id}/token', { params: { path: { button_id: id } } }),
    );
  }

  async bindButton(id: string, printerId: string | null) {
    return await this.send(() =>
      this.client().PUT('/v1/buttons/{button_id}', {
        params: { path: { button_id: id } },
        body: printerId ? { printer_id: printerId } : {},
      }),
    );
  }

  async deleteButton(id: string) {
    await this.send(() =>
      this.client().DELETE('/v1/buttons/{button_id}', { params: { path: { button_id: id } } }),
    );
  }

  async identifyButton(id: string) {
    await this.send(() =>
      this.client().POST('/v1/buttons/{button_id}/identify', {
        params: { path: { button_id: id } },
      }),
    );
  }
}
