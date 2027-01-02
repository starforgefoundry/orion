import type {
  PlateSelectionDto,
  PricePreviewDto,
  ProjectFileDto,
  SubmissionDto,
} from '$lib/remotes/dtos/plugin.dto';
import type { PrintPlateFile, PrintProjectFile } from '$lib/server/db/schema';
import type { components } from '$lib/server/farm/plugin-api';
import { isEditable } from '$lib/server/repositories/payment.repository';
import type { ProductPrices } from '$lib/server/repositories/print-product.repository';
import { BaseService, type ServiceRepositories } from '$lib/server/services/base.service';
import { runInBackground } from '$lib/server/utils/background';
import { livePrinters, staffNames } from '$lib/server/utils/job-views';
import { PluginError, type PluginErrorItem } from '$lib/server/utils/plugin-error';
import { emailPrintBill } from '$lib/server/utils/print-bill-email';
import { getBudget, estimateCents, type BudgetState } from '$lib/server/utils/print-budget';
import {
  holdReason,
  isClosed,
  NO_LIVE_PRINTS,
  plateStatus,
  type PlateFilament,
  type PlateRecord,
  type PlateRequest,
} from '$lib/server/utils/print-jobs';
import {
  billPlates,
  changeRequest,
  createPlateBill,
  getRequestPlates,
  isPriced,
  printName,
  replaceRequestInvoice,
  toFarmJob,
  withFarmJobs,
} from '$lib/server/utils/print-plates';
import {
  filamentProfiles,
  matchFilament,
  toPluginMaterial,
  type FilamentProfile,
} from '$lib/server/utils/print-profiles';
import { InvalidSlicedFileError, readSlicedFile } from '$lib/server/utils/sliced-file';
import { FileTooLargeError, storagePath, type ReceivedFile } from '$lib/server/utils/storage';
import { lineItemsTotal, PAYMENT_STATUS, type Bill } from '$lib/utils/billing';
import { HOLD_REASON, PLATE_STATUS, type SlicedPlate } from '$lib/utils/print-farm';
import { BYTES_PER_MB } from '$lib/utils/print-request';
import { DateTime } from 'luxon';

type Schemas = components['schemas'];
type PlannedPlate = Omit<PlateRecord, 'jobs'> & { jobs: { id: string; copyNumber: number }[] };
type PlanOwner = { request: PlateRequest } | { ownerEmail: string };

const MAX_LISTED_REQUESTS = 20;
const DEFAULT_OPTIONS = {
  bedLeveling: true,
  flowCalibration: false,
  vibrationCalibration: false,
  timelapse: false,
};

type Catalog = { profiles: FilamentProfile[]; prices: Map<string, ProductPrices> };

/** The send dialog of the OrcaSlicer plugin. */
export class PrintSubmissionService extends BaseService {
  async listRequests(query: string): Promise<Schemas['RequestList']> {
    const requests = await this.printRequestRepository.getOpen(query, MAX_LISTED_REQUESTS);
    return { requests: await toPluginRequests(this, requests) };
  }

  private async receive(body: ReadableStream<Uint8Array>) {
    const { maxUploadMB } = await this.settingsRepository.getSetting('printRequest');
    try {
      return await this.printPlateFileRepository.receive(body, maxUploadMB * BYTES_PER_MB);
    } catch (error) {
      if (error instanceof FileTooLargeError) {
        throw new PluginError('file_too_large', `The limit is ${maxUploadMB} MB.`);
      }
      throw error;
    }
  }

  /** Deletes the temporary file when `store` does not take it. */
  private async withUpload<T>(
    body: ReadableStream<Uint8Array>,
    store: (received: ReceivedFile) => Promise<T>,
  ) {
    const received = await this.receive(body);
    try {
      return await store(received);
    } finally {
      await this.printPlateFileRepository.discard(received);
    }
  }

  async upload(
    body: ReadableStream<Uint8Array>,
    fileName: string,
    actor: string,
  ): Promise<Schemas['Upload']> {
    const { file, printRequestId } = await this.withUpload(body, async (received) => {
      const sliced = await readSlicedFile(storagePath(received.key)).catch((error: unknown) => {
        if (error instanceof InvalidSlicedFileError) {
          throw new PluginError('invalid_file', error.message);
        }
        throw error;
      });
      const file = await this.inTransaction((repositories) =>
        repositories.printPlateFileRepository.store(received, sliced, fileName, actor),
      );
      return { file, printRequestId: sliced.printRequestId };
    });

    const catalog = await getCatalog(this);
    const request = printRequestId
      ? await this.printRequestRepository.getOpenById(printRequestId)
      : undefined;
    const [pluginRequest] = request ? await toPluginRequests(this, [request]) : [];
    return {
      upload_id: file.id,
      sha256: file.sha256,
      size_bytes: file.sizeBytes,
      printer_model: file.printerModel,
      nozzle: file.nozzle,
      plates: file.plates.map((plate) => toManifest(plate, file.printerModel, catalog)),
      request: pluginRequest,
    };
  }

  async uploadProjectFile(
    requestId: string,
    dto: ProjectFileDto,
    body: ReadableStream<Uint8Array>,
    actor: string,
  ): Promise<Schemas['ProjectFile']> {
    return await this.withUpload(body, async (received) =>
      this.inTransaction(async (repositories) => {
        await lockOpenRequest(repositories, requestId);
        return toProjectFile(
          await repositories.printPlateFileRepository.addProjectFile(received, {
            printRequestId: requestId,
            printerModel: dto.printer_model,
            name: dto.name,
            actorEmail: actor,
          }),
        );
      }),
    );
  }

  /** Calculates the same price as `submit`, and writes nothing. */
  async previewPrice(dto: PricePreviewDto, actor: string): Promise<Schemas['PricePreview']> {
    const file = await this.printPlateFileRepository.getById(dto.upload_id);
    if (!dto.request_id) {
      const plan = await planPlates(this, { ownerEmail: actor }, file, dto.plates, actor);
      const cost = plan.reduce(
        (total, plate) => total + plate.jobs.length * estimateCents(plate.filaments),
        0,
      );
      const budget = await getBudget(this, actor);
      return {
        priced: true,
        personal: {
          cost_cents: cost,
          over_budget: budget.remainderCents !== null && cost > budget.remainderCents,
          budget: toPluginBudget(budget),
        },
      };
    }

    const request = await getOpenRequest(this, dto.request_id);
    const present = await getRequestPlates(this, request.id);
    const plan = await planPlates(this, { request }, file, dto.plates, actor);
    const { payment } = request;
    if (!hasOpenPrice(request)) {
      return {
        quote_version: payment!.quoteVersion,
        priced: false,
        send_cents: 0,
        bill: toPluginBill({
          ...payment!,
          subtotal: lineItemsTotal(payment!.lineItems.filter((item) => !item.fee)),
        }),
      };
    }

    const before = present.some(isPriced) ? (await billPlates(this, request, present)).total : 0;
    const planned = plan.map((plate) => ({ ...plate, jobs: plate.jobs.map(toCountedJob) }));
    const bill = await billPlates(this, request, [...present, ...planned]);
    return {
      quote_version: payment?.quoteVersion ?? 0,
      priced: true,
      send_cents: bill.total - before,
      bill: toPluginBill(bill),
    };
  }

  /**
   * Makes the plates, their jobs and the price. A repeat of a saved submission makes nothing and
   * is never refused, because the plugin repeats a send that got no answer.
   */
  async submit(dto: SubmissionDto, actor: string): Promise<Schemas['SubmissionResult']> {
    const { request_id: requestId } = dto;
    const isNew = !(await isSaved(this, dto)) && (await this.saveSubmission(dto, actor));

    const request = requestId ? await this.printRequestRepository.getById(requestId) : undefined;
    if (isNew && dto.send_quote && request?.payment) {
      runInBackground(emailPrintBill(this, request, request.payment), 'send quote of a submission');
    }
    const plates = await withFarmJobs(
      this,
      await this.printPlateRepository.getBySubmission(dto.submission_id),
    );
    return {
      quote_version: request ? (request.payment?.quoteVersion ?? 0) : undefined,
      plates: plates.map(toPluginPlate),
    };
  }

  private async saveSubmission(dto: SubmissionDto, actor: string) {
    if (dto.target_printer_id) await this.requireTarget(dto.target_printer_id, dto.upload_id);
    if (dto.request_id) {
      await this.requireValidPlates(dto, dto.request_id, actor);
      await replaceRequestInvoice(this, dto.request_id);
    }
    return await this.inTransaction((repositories) => {
      const save = () => this.savePlates(repositories, dto, actor);
      return dto.request_id ? changeRequest(repositories, dto.request_id, save) : save();
    });
  }

  /** A refused submission must not end a Square invoice, which is not part of the transaction. */
  private async requireValidPlates(dto: SubmissionDto, requestId: string, actor: string) {
    const request = await getOpenRequest(this, requestId);
    if (!request.payment?.squareInvoiceId) return;
    requireCurrentVersion(request, dto.quote_version);
    const file = await this.printPlateFileRepository.getById(dto.upload_id);
    await planPlates(this, { request }, file, dto.plates, actor, dto);
  }

  /** Returns false when the same submission was saved while this one waited for the locks. */
  private async savePlates(repositories: ServiceRepositories, dto: SubmissionDto, actor: string) {
    const file = await repositories.printPlateFileRepository.lock(dto.upload_id);
    if (await isSaved(repositories, dto)) return false;
    const request = dto.request_id ? await getOpenRequest(repositories, dto.request_id) : undefined;
    if (request) requireCurrentVersion(request, dto.quote_version);
    if (request && !request.payment && dto.hold_for_payment !== undefined) {
      request.holdForPayment = dto.hold_for_payment;
      await repositories.printRequestRepository.update(request.id, {
        holdForPayment: dto.hold_for_payment,
      });
    }

    const owner = request ? { request } : { ownerEmail: actor };
    const plan = await planPlates(repositories, owner, file, dto.plates, actor, dto);
    await savePlan(repositories, plan, dto.target_printer_id ?? null);
    if (request && dto.send_quote && hasOpenPrice(request)) {
      await createPlateBill(repositories, request.id);
    }
    return true;
  }

  private async requireTarget(printerId: string, uploadId: string) {
    const [file, live] = await Promise.all([
      this.printPlateFileRepository.getById(uploadId),
      livePrinters(this),
    ]);
    if (!live) throw new PluginError('wrong_target', 'The farm is offline. Send with no target.');
    const printer = live.printers.find((candidate) => candidate.id === printerId);
    if (!printer || printer.model !== file?.printerModel) {
      throw new PluginError('wrong_target', 'The target printer is not correct for this file.');
    }
  }

  /** The printers with the materials in their slots. Empty while the farm is offline. */
  async listPrinters(): Promise<Schemas['PrinterList']> {
    const [live, materials] = await Promise.all([
      livePrinters(this),
      this.printMaterialsRepository.getAll(),
    ]);
    const prices = await this.printProductRepository.getPrices([
      ...new Set(materials.map((material) => material.productId)),
    ]);
    const toMaterial = (id: string | undefined) => {
      const material = materials.find((candidate) => candidate.id === id);
      return material && toPluginMaterial(material, prices.get(material.productId));
    };
    return {
      printers: (live?.printers ?? []).map(({ id, name, model, slots }) => ({
        id,
        name,
        model,
        slots: slots.map(({ slot, state, material_ref }) => ({
          slot,
          material: state === 'assigned' ? toMaterial(material_ref) : undefined,
        })),
      })),
    };
  }

  async getMe(email: string): Promise<Schemas['Me']> {
    const [staff, budget] = await Promise.all([staffNames(this), getBudget(this, email)]);
    return { ...staff(email), budget: toPluginBudget(budget) };
  }
}

async function isSaved(repos: ServiceRepositories, { submission_id }: SubmissionDto) {
  return (await repos.printPlateRepository.getBySubmission(submission_id)).length > 0;
}

type OpenRequest = Awaited<
  ReturnType<ServiceRepositories['printRequestRepository']['getOpen']>
>[number];

async function toPluginRequests(
  repos: ServiceRepositories,
  requests: OpenRequest[],
): Promise<Schemas['Request'][]> {
  const ids = requests.map((request) => request.id);
  const [plates, files] = await Promise.all([
    repos.printPlateRepository.getByRequests(ids).then((stored) => withFarmJobs(repos, stored)),
    repos.printPlateFileRepository.getProjectFiles(ids),
  ]);
  return requests.map((request) => ({
    id: request.id,
    project_name: request.projectName,
    customer_name: request.customerName,
    status: request.status as Schemas['RequestStatus'],
    is_quote: request.isQuote,
    quote_version: request.payment?.quoteVersion ?? 0,
    payment_status: request.payment?.status,
    payer: request.organization ? 'organization' : 'customer',
    organization_name: request.organization?.name,
    hold_for_payment: request.holdForPayment,
    plates: plates.filter(({ plate }) => plate.printRequestId === request.id).map(toPluginPlate),
    project_files: newestOfEachModel(files.filter((file) => file.printRequestId === request.id)),
  }));
}

async function getCatalog(repos: ServiceRepositories): Promise<Catalog> {
  const profiles = filamentProfiles(await repos.printProfileRepository.getAll());
  const productIds = [...new Set(profiles.map((profile) => profile.product.id))];
  return { profiles, prices: await repos.printProductRepository.getPrices(productIds) };
}

async function getOpenRequest(repos: ServiceRepositories, id: string): Promise<PlateRequest> {
  const request = await repos.printRequestRepository.getById(id);
  if (!request) throw new PluginError('request_not_found', 'The request does not exist.');
  if (isClosed(request)) {
    throw new PluginError('request_closed', 'The request is closed.');
  }
  return {
    ...request,
    material: request.material.id,
  };
}

async function lockOpenRequest(repos: ServiceRepositories, id: string) {
  await repos.printRequestRepository.lock(id);
  return await getOpenRequest(repos, id);
}

/** After the payment, a new plate has no price. */
function hasOpenPrice({ payment }: Pick<PlateRequest, 'payment'>) {
  return !payment || isEditable(payment);
}

function requireCurrentVersion({ payment }: PlateRequest, quoteVersion: number | undefined) {
  if (payment?.status === PAYMENT_STATUS.PROCESSING) {
    throw new PluginError('quote_version_changed', 'The customer pays now. Try again in a moment.');
  }
  const current = payment?.quoteVersion ?? 0;
  if (current !== quoteVersion) {
    throw new PluginError('quote_version_changed', `The request has the quote version ${current}.`);
  }
}

/** Builds the rows of a send. The preview uses the same rows, so the two prices are equal. */
async function planPlates(
  repos: ServiceRepositories,
  owner: PlanOwner,
  file: PrintPlateFile | undefined,
  selections: PlateSelectionDto[],
  actor: string,
  submission?: SubmissionDto,
): Promise<PlannedPlate[]> {
  if (!file || file.deletedDate) {
    throw new PluginError('upload_not_found', 'The upload does not exist.');
  }
  const catalog = await getCatalog(repos);
  const request = 'request' in owner ? owner.request : null;
  const priced = request !== null && hasOpenPrice(request);
  const missing: PluginErrorItem[] = [];
  const invalid: PluginErrorItem[] = [];

  const plan = selections.map((selection, position) => {
    const sliced = file.plates.find((plate) => plate.plateIndex === selection.plate_index);
    if (!sliced) {
      throw new PluginError('invalid_request', `The file has no plate ${selection.plate_index}.`);
    }
    const id = crypto.randomUUID();
    const use = { plateId: id, printerModel: file.printerModel, actor };
    const filaments = selectMaterials(sliced, selection, use, catalog, (error) => {
      const item = { name: `plates[${position}].filaments[${error.index}]`, reason: error.reason };
      (error.missing ? missing : invalid).push(item);
    });
    return {
      file,
      request,
      plate: {
        id,
        plateFileId: file.id,
        plateIndex: sliced.plateIndex,
        name: sliced.name,
        printRequestId: request?.id ?? null,
        ownerEmail: 'ownerEmail' in owner ? owner.ownerEmail : null,
        copies: selection.copies,
        plannedSeconds: sliced.seconds,
        options: submission ? toOptions(submission.options) : DEFAULT_OPTIONS,
        quoteVersion: priced ? (request.payment?.quoteVersion ?? 0) + 1 : null,
        submissionId: submission?.submission_id ?? '',
        actorEmail: actor,
        createdDate: DateTime.now(),
      },
      filaments,
      jobs: Array.from({ length: selection.copies }, (_, copy) => ({
        id: crypto.randomUUID(),
        copyNumber: copy + 1,
      })),
    };
  });

  if (missing.length > 0) {
    throw new PluginError('no_match', 'Select a material for each filament.', missing);
  }
  if (invalid.length > 0) {
    throw new PluginError('invalid_material', 'A selected material is not correct.', invalid);
  }
  return plan;
}

type SelectionProblem = { index: number; reason: string; missing: boolean };

/** Uses exactly the material of the file, or exactly the one that the staff member selected. */
function selectMaterials(
  plate: SlicedPlate,
  selection: PlateSelectionDto,
  { plateId, printerModel, actor }: { plateId: string; printerModel: string; actor: string },
  { profiles, prices }: Catalog,
  report: (problem: SelectionProblem) => void,
): PlateFilament[] {
  const unused = new Map(
    selection.materials.map((item) => [item.filament_index, item.material_id]),
  );
  const filaments = plate.filaments.flatMap((filament) => {
    const { filamentIndex: index, presetName } = filament;
    const { exact, choices } = matchFilament(filament, printerModel, profiles);
    const selectedId = unused.get(index);
    unused.delete(index);
    if (exact && selectedId !== undefined) {
      report({ index, reason: `${presetName} already has a material.`, missing: false });
      return [];
    }
    if (!exact && selectedId === undefined) {
      report({ index, reason: `${presetName} has no material.`, missing: true });
      return [];
    }
    const material = exact ?? choices.find((choice) => choice.id === selectedId);
    const price = material && prices.get(material.productId);
    if (!material || price?.sale == null || price.purchase == null) {
      report({ index, reason: `${presetName} cannot use this material.`, missing: false });
      return [];
    }
    return [
      {
        plateId,
        filamentIndex: index,
        materialId: material.id,
        material,
        selectedByEmail: exact ? null : actor,
        milligrams: filament.milligrams,
        saleCentsPerKg: price.sale,
        purchaseCentsPerKg: price.purchase,
      },
    ];
  });
  for (const index of unused.keys()) {
    report({ index, reason: 'The plate does not use this filament.', missing: false });
  }
  return filaments;
}

async function savePlan(repos: ServiceRepositories, plan: PlannedPlate[], target: string | null) {
  const [{ request }] = plan;
  await repos.printPlateRepository.create(
    plan.map(({ plate }) => plate),
    plan.flatMap(({ filaments }) => filaments.map(({ material, ...filament }) => filament)),
    plan.flatMap(({ plate, jobs }) => jobs.map((job) => ({ ...job, plateId: plate.id }))),
  );
  const plateIds = request
    ? (await repos.printPlateRepository.getByRequests([request.id])).map(({ plate }) => plate.id)
    : [];
  await repos.farmJobRepository.lockQueue();
  const { last } = await repos.farmJobRepository.getEdges();
  const jobs = plan.flatMap((record) => record.jobs.map((job) => ({ record, job })));
  await repos.farmJobRepository.insert(
    jobs.map(({ record, job }, index) =>
      toFarmJob({
        record,
        job,
        name: printName(record.plate, request?.projectName ?? null, plateIds),
        target,
        position: last + 1 + index,
      }),
    ),
  );
}

/** A planned copy as a job that has no end, for the price calculation. */
function toCountedJob({ id, copyNumber }: { id: string; copyNumber: number }) {
  return {
    id,
    copyNumber,
    outcome: null,
    afterStop: null,
    reprintOfJobId: null,
  } as PlateRecord['jobs'][number];
}

function toOptions(options: SubmissionDto['options']) {
  return {
    bedLeveling: options.bed_leveling,
    flowCalibration: options.flow_calibration,
    vibrationCalibration: options.vibration_calibration,
    timelapse: options.timelapse,
  };
}

function toManifest(
  plate: SlicedPlate,
  printerModel: string,
  { profiles, prices }: Catalog,
): Schemas['PlateManifest'] {
  return {
    plate_index: plate.plateIndex,
    name: plate.name,
    seconds: plate.seconds,
    milligrams: plate.filaments.reduce((total, filament) => total + filament.milligrams, 0),
    filaments: plate.filaments.map((filament) => {
      const { exact, choices } = matchFilament(filament, printerModel, profiles);
      return {
        filament_index: filament.filamentIndex,
        preset_name: filament.presetName,
        filament_type: filament.filamentType,
        color_hex: filament.colorHex,
        milligrams: filament.milligrams,
        match: exact ? 'exact' : 'none',
        material: exact ? toPluginMaterial(exact, prices.get(exact.productId)) : undefined,
        choices: choices.map((choice) => toPluginMaterial(choice, prices.get(choice.productId))),
      };
    }),
  };
}

function toPluginPlate({ plate, file, request, jobs }: PlateRecord): Schemas['Plate'] {
  const status = plateStatus(jobs, NO_LIVE_PRINTS);
  return {
    id: plate.id,
    plate_index: plate.plateIndex,
    name: plate.name,
    printer_model: file.printerModel,
    copies: plate.copies,
    status,
    hold:
      status === PLATE_STATUS.HELD
        ? (holdReason({ manualHold: false }, request) ?? HOLD_REASON.MANUAL)
        : undefined,
  };
}

function toPluginBudget(budget: BudgetState): Schemas['Budget'] {
  return {
    limit_cents: budget.limitCents ?? undefined,
    used_cents: budget.usedCents,
    reserved_cents: budget.reservedCents,
    remainder_cents: budget.remainderCents ?? undefined,
  };
}

function toPluginBill({ lineItems, discounts, subtotal, total }: Bill): Schemas['Bill'] {
  return {
    lines: lineItems
      .filter((item) => !item.fee)
      .map(({ name, description, quantity, unitAmount }) => ({
        name,
        description,
        quantity,
        unit_cents: unitAmount,
      })),
    discounts: discounts.map(({ name, amount }) => ({ name, cents: amount })),
    additional_fee_cents: lineItemsTotal(lineItems.filter((item) => item.fee)),
    subtotal_cents: subtotal,
    total_cents: total,
  };
}

function toProjectFile(file: PrintProjectFile): Schemas['ProjectFile'] {
  return {
    id: file.id,
    request_id: file.printRequestId,
    printer_model: file.printerModel,
    name: file.name,
    version: file.version,
    uploaded_at: file.createdDate.toUTC().toISO()!,
  };
}

/** `files` has the newest first. */
function newestOfEachModel(files: PrintProjectFile[]) {
  return [...Map.groupBy(files, (file) => file.printerModel).values()].map(([newest]) =>
    toProjectFile(newest),
  );
}

export const printSubmissionService = new PrintSubmissionService();
