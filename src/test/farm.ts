import type { SubmissionDto } from '$lib/remotes/dtos/plugin.dto';
import { schema, type PrintMaterial, type PrintRequest } from '$lib/server/db/schema';
import { DiscordRepository } from '$lib/server/repositories/discord.repository';
import { FarmRepository, type FarmPrinter } from '$lib/server/repositories/farm.repository';
import { ResendRepository } from '$lib/server/repositories/resend.repository';
import { SquareRepository } from '$lib/server/repositories/square.repository';
import type { BaseService, ServiceRepositories } from '$lib/server/services/base.service';
import { FarmOutboxService } from '$lib/server/services/farm-outbox.service';
import { PrintSubmissionService } from '$lib/server/services/print-submission.service';
import { withFarmJobs } from '$lib/server/utils/print-plates';
import { presetName } from '$lib/server/utils/print-profiles';
import { FARM_EVENT, PRESET_KIND, PRICE_KIND, type RunState } from '$lib/utils/print-farm';
import { useFarmDatabase } from '$test/db';
import { automock, databaseRepositories } from '$test/utils';
import { DateTime } from 'luxon';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';

export const STAFF = 'staff@example.com';
export const PRINTER = { id: 'p1s-1', name: 'P1S 1', model: 'P1S' };
const CHANGED_AT = '2026-12-26T10:00:00Z';
export const SALE_CENTS = 4000;
export const PURCHASE_CENTS = 1100;
export const PLATE_PRICE_CENTS = 300;

type Database = ReturnType<typeof useFarmDatabase>;
type SlicedFixture = `${'p1s' | 'h2s'}-${'one-filament' | 'two-filaments' | 'three-plates'}`;
type SendOptions = Partial<Omit<SubmissionDto, 'plates' | 'upload_id'>> & {
  file?: SlicedFixture;
  copies?: number;
};
type EndOptions = {
  outcome?: 'finished' | 'failed' | 'cancelled';
  endedBy?: 'printer' | 'command' | 'answer';
  milligrams?: number;
  mode?: 'control' | 'observe';
  endedAt?: DateTime;
};

export function farmPrinter(overrides: Partial<FarmPrinter> = {}): FarmPrinter {
  return {
    ...PRINTER,
    mode: 'control',
    mode_actor: STAFF,
    mode_changed_at: CHANGED_AT,
    connection: 'live',
    report_age_ms: 0,
    state: 'idle',
    checks: [],
    bed: { state: 'clear', rev: 1, changed_at: CHANGED_AT, actor: STAFF },
    slots: [],
    errors: [],
    ...overrides,
  };
}

export async function readFixture(name: SlicedFixture) {
  return await readFile(new URL(`./sliced-files/${name}.gcode.3mf`, import.meta.url));
}

export function toStream(contents: Uint8Array) {
  return new Blob([new Uint8Array(contents)]).stream();
}

/** Orion on a test database, with a test that plays the part of OrionFarm. */
export class TestFarm {
  readonly mocks = {
    farmRepository: automock(FarmRepository),
    discordRepository: automock(DiscordRepository),
    resendRepository: automock(ResendRepository, { strict: false }),
    squareRepository: automock(SquareRepository),
  };
  readonly repositories: ServiceRepositories;
  readonly submissions: PrintSubmissionService;
  readonly outbox: FarmOutboxService;
  material!: PrintMaterial;

  constructor(readonly database: Database) {
    this.repositories = databaseRepositories(database.db, this.mocks);
    this.submissions = this.service(PrintSubmissionService);
    this.outbox = this.service(FarmOutboxService);
  }

  service<T extends BaseService>(Service: new (repositories: ServiceRepositories) => T) {
    return new Service(this.repositories);
  }

  async setUp() {
    this.mocks.discordRepository.notify.mockResolvedValue(undefined as never);
    this.mocks.farmRepository.command.mockResolvedValue({
      result: 'acknowledged',
      printer: farmPrinter(),
    });
    this.showPrinters(farmPrinter());
    await this.database.db.insert(schema.settings).values([
      { key: 'farm', value: { enabled: true } },
      {
        key: 'printPricing',
        value: { additionalBuildPlatePrice: PLATE_PRICE_CENTS, memberDiscountPercent: 10 },
      },
    ]);
    await this.database.sql`insert into farm.printer (id) values (${PRINTER.id})`;
    this.material = await this.addMaterial({ colorName: 'Red', colorHex: '#FF0000' });
    return this;
  }

  showPrinters(...printers: FarmPrinter[]) {
    this.mocks.farmRepository.listPrinters.mockResolvedValue({
      dispatch: { on: true, reason: 'staff', actor: STAFF, changed_at: CHANGED_AT },
      printers,
    });
  }

  /** A material with prices and a hosted preset for the P1S. */
  async addMaterial(overrides: Partial<PrintMaterial> = {}, baseType = 'PLA') {
    const product = await this.database.insert.printFilamentProduct({ baseType });
    const material = await this.database.insert.printMaterial({
      productId: product.id,
      vendor: product.vendor,
      materialType: product.materialType,
      ...overrides,
    });
    const { printProductRepository, printProfileRepository } = this.repositories;
    await printProductRepository.addPrice({
      productId: product.id,
      kind: PRICE_KIND.SALE,
      centsPerKg: SALE_CENTS,
      actorEmail: STAFF,
    });
    await printProductRepository.addPrice({
      productId: product.id,
      kind: PRICE_KIND.PURCHASE,
      centsPerKg: PURCHASE_CENTS,
      actorEmail: STAFF,
    });
    await printProfileRepository.save({
      kind: PRESET_KIND.FILAMENT,
      name: presetName(material, PRINTER.model),
      printerModel: PRINTER.model,
      materialId: material.id,
      parentName: 'Generic PLA @BBL P1P',
      settings: { filament_type: [baseType] },
      actorEmail: STAFF,
      updatedDate: DateTime.now(),
    });
    return material;
  }

  async addRequest(overrides: Partial<PrintRequest> = {}) {
    return await this.database.insert.printRequest({ material: this.material.id, ...overrides });
  }

  async getRequest(id: string) {
    return (await this.repositories.printRequestRepository.getById(id))!;
  }

  async upload(file: SlicedFixture = 'p1s-one-filament') {
    return await this.submissions.upload(toStream(await readFixture(file)), `${file}.3mf`, STAFF);
  }

  /** Sends every plate of a sliced file. Each filament gets the material of the test. */
  async send({ file, copies = 1, ...dto }: SendOptions = {}) {
    const upload = await this.upload(file);
    const request = dto.request_id ? await this.getRequest(dto.request_id) : undefined;
    const submission: SubmissionDto = {
      submission_id: crypto.randomUUID(),
      upload_id: upload.upload_id,
      quote_version: request?.payment?.quoteVersion ?? 0,
      send_quote: false,
      options: {
        bed_leveling: true,
        flow_calibration: false,
        vibration_calibration: false,
        timelapse: false,
      },
      plates: upload.plates.map((plate) => ({
        plate_index: plate.plate_index,
        copies,
        materials: plate.filaments.map(({ filament_index }) => ({
          filament_index,
          material_id: this.material.id,
        })),
      })),
      ...dto,
    };
    const result = await this.submissions.submit(submission, STAFF);
    return { submission, result, plates: await this.getPlates(submission.submission_id) };
  }

  /** Sends one plate and returns its first job. */
  async sendJob(options: SendOptions = {}) {
    const { plates } = await this.send(options);
    return plates[0].jobs[0];
  }

  async getPlates(submissionId: string) {
    const stored = await this.repositories.printPlateRepository.getBySubmission(submissionId);
    return await withFarmJobs(this.repositories, stored);
  }

  /** The plate of a job, with all its jobs. */
  async getPlate(jobId: string) {
    const stored = await this.repositories.printPlateRepository.getByJobs([jobId]);
    return (await withFarmJobs(this.repositories, stored))[0];
  }

  async getJob(jobId: string) {
    return (await this.getPlate(jobId)).jobs.find((job) => job.id === jobId)!;
  }

  async getLedger(jobId: string) {
    return await this.repositories.filamentLedgerRepository.getByJobs([jobId]);
  }

  async setRunState(jobId: string, state: RunState) {
    await this.database.sql`
      update farm.job set run_state = ${state}, printer_id = ${PRINTER.id},
        blocked_reason = ${state === 'blocked' ? 'refused' : null}
      where id = ${jobId}`;
  }

  async emit(type: string, jobId: string | null, payload: Record<string, unknown>) {
    const { sql } = this.database;
    const event = {
      printer_id: PRINTER.id,
      printer_name: PRINTER.name,
      printer_mode: 'control',
      ...(jobId && { job_id: jobId }),
      ...payload,
    };
    const [{ id }] = await sql<{ id: string }[]>`
      insert into farm.outbox (type, job_id, payload)
      values (${type}, ${jobId}, ${JSON.stringify(event)}::jsonb) returning id`;
    return Number(id);
  }

  async start(jobId: string) {
    await this.setRunState(jobId, 'printing');
    await this.emit(FARM_EVENT.PRINT_STARTED, jobId, {
      print_id: crypto.randomUUID(),
      name: 'Test print',
      started_at: DateTime.utc().toISO(),
    });
    await this.outbox.applyReady();
  }

  async end(jobId: string, options: EndOptions = {}) {
    await this.emitEnd(jobId, options);
    await this.outbox.applyReady();
  }

  async emitEnd(
    jobId: string,
    {
      outcome = 'finished',
      endedBy = 'printer',
      milligrams = 10_000,
      mode = 'control',
      endedAt = DateTime.utc(),
    }: EndOptions = {},
  ) {
    const { printId } = await this.getJob(jobId);
    await this.setRunState(jobId, 'ended');
    return await this.emit(FARM_EVENT.PRINT_ENDED, jobId, {
      printer_mode: mode,
      print_id: printId ?? crypto.randomUUID(),
      name: 'Test print',
      outcome,
      ended_by: endedBy,
      started_at: endedAt.minus({ hours: 1 }).toISO(),
      ended_at: endedAt.toISO(),
      percent: outcome === 'finished' ? 100 : 40,
      use: [{ filament_index: 0, material_ref: this.material.id, milligrams, source: 'percent' }],
    });
  }

  async print(jobId: string, options: EndOptions = {}) {
    await this.start(jobId);
    await this.end(jobId, options);
  }
}

/** A new `TestFarm` with an empty database and an empty storage folder for each test. */
export function useFarm(name: string) {
  const database = useFarmDatabase(name);
  const current = {} as { farm: TestFarm };
  let storage: string;

  beforeEach(async () => {
    storage = await mkdtemp(join(tmpdir(), `orion-${name}-`));
    vi.stubEnv('STORAGE_DIR', storage);
    current.farm = await new TestFarm(database).setUp();
  });

  afterEach(async () => {
    await rm(storage, { recursive: true, force: true });
  });

  return current;
}
