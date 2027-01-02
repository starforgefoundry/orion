import type {
  AdjustMaterialDto,
  CommandResult,
  HistoryDto,
  JobGramsDto,
  JobTargetDto,
  MoveJobDto,
  PlateQueue,
  PrintGramsDto,
  PrintHistory,
  StopJobDto,
  UnownedPrint,
} from '$lib/remotes/dtos/print-farm.dto';
import { ConflictError, NotFoundError } from '$lib/errors';
import type { FarmJob } from '$lib/server/db/farm-schema';
import type { FilamentLedgerRow, PrintMaterial } from '$lib/server/db/schema';
import { FarmOfflineError, type FarmPrint } from '$lib/server/repositories/farm.repository';
import { BaseService, type ServiceRepositories } from '$lib/server/services/base.service';
import { correctJobUse, moveToWaste, presentAmounts } from '$lib/server/utils/filament-ledger';
import { JobViews, livePrinters, toFarmMaterial, toLivePrints } from '$lib/server/utils/job-views';
import {
  awaitsChoice,
  holdReason,
  isClosed,
  isUnstarted,
  nextJobFor,
  type JobRecord,
  type PlateRecord,
} from '$lib/server/utils/print-jobs';
import {
  cancelJobs,
  changeJob,
  changePlate,
  findJob,
  QUEUE_PLACE,
  queueAgain,
  withFarmJobs,
  type LockedJob,
} from '$lib/server/utils/print-plates';
import { sendStop, storeStopChoice } from '$lib/server/utils/stop-choice';
import type { StopChoice } from '$lib/server/db/schema';
import {
  AFTER_STOP,
  JOB_OUTCOME,
  LEDGER_ACCOUNT,
  OUTCOME_SOURCE,
  PLATE_STATUS,
  RUN_STATE,
  STOP_REASON,
  type AfterStop,
} from '$lib/utils/print-farm';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { DateTime } from 'luxon';

const HISTORY_PAGE_SIZE = 50;
const ALREADY_STARTED = 'This plate already started';
const QUEUE_CHANGED = 'The queue changed. Try again.';
const FILE_DELETED = 'File deleted';

const UNOWNED_OUTCOME: Record<string, UnownedPrint['outcome']> = {
  finished: 'done',
  failed: 'failed',
  cancelled: 'stopped',
};

function byQueueOrder(a: JobRecord, b: JobRecord) {
  return (
    a.farm!.position - b.farm!.position ||
    a.farm!.createdAt.toMillis() - b.farm!.createdAt.toMillis() ||
    a.id.localeCompare(b.id)
  );
}

function byStart(a: JobRecord, b: JobRecord) {
  return (a.startedDate ?? a.createdDate).toMillis() - (b.startedDate ?? b.createdDate).toMillis();
}

/** The queue, the history and all actions on the plates. */
export class PrintQueueService extends BaseService {
  async getQueue(): Promise<PlateQueue> {
    const printers = (await livePrinters(this))?.printers ?? [];
    const { onBed } = toLivePrints(printers);
    const bedJobIds = printers.flatMap(({ last_print: print }) =>
      print?.job_id && onBed.has(print.id) ? [print.job_id] : [],
    );
    const [open, onBeds] = await Promise.all([
      this.printPlateRepository.getOpen(),
      this.printPlateRepository.getByJobs(bedJobIds),
    ]);
    const plates = new Map([...open, ...onBeds].map((plate) => [plate.plate.id, plate]));
    const records = await withFarmJobs(this, [...plates.values()]);
    const views = await JobViews.load(this, records, printers);

    const shown = records.flatMap((record) =>
      record.jobs
        .filter(
          (job) => job.outcome === null || awaitsChoice(job, record) || bedJobIds.includes(job.id),
        )
        .map((job) => ({ job, view: () => views.job(record, job), status: views.status(job) })),
    );
    const rows = (filter: (row: (typeof shown)[number]) => boolean, order: typeof byStart) =>
      shown
        .filter(filter)
        .toSorted((a, b) => order(a.job, b.job))
        .map((row) => row.view());
    return {
      active: rows(
        ({ status }) => status !== PLATE_STATUS.HELD && status !== PLATE_STATUS.QUEUED,
        byStart,
      ),
      queued: rows(({ status }) => status === PLATE_STATUS.QUEUED, byQueueOrder),
      held: rows(({ status }) => status === PLATE_STATUS.HELD, byQueueOrder),
    };
  }

  async getHistory({ before, printerId }: HistoryDto): Promise<PrintHistory> {
    const [jobs, prints] = await Promise.all([
      this.printPlateRepository.getEnded({ before, printerId, limit: HISTORY_PAGE_SIZE + 1 }),
      this.getUnownedPrints(before, printerId),
    ]);
    const records = await withFarmJobs(
      this,
      await this.printPlateRepository.getByJobs(jobs.map((job) => job.id)),
    );
    const views = await JobViews.load(this, records);
    const recordOf = new Map(records.map((record) => [record.plate.id, record]));
    const jobRows = jobs.map(({ id, plateId }) => {
      const record = recordOf.get(plateId)!;
      return { kind: 'job' as const, job: views.job(record, findJob(record, id)) };
    });
    const endOf = (row: PrintHistory['rows'][number]) =>
      row.kind === 'job' ? row.job.endedDate! : row.print.endedDate;
    const rows = [
      ...jobRows,
      ...prints.map((print) => ({ kind: 'print' as const, print })),
    ].toSorted((a, b) => endOf(b).toMillis() - endOf(a).toMillis());
    return { rows: rows.slice(0, HISTORY_PAGE_SIZE), hasMore: rows.length > HISTORY_PAGE_SIZE };
  }

  /** The prints from the printer screen. The history shows only its jobs while the farm is offline. */
  private async getUnownedPrints(before?: DateTime, printerId?: string): Promise<UnownedPrint[]> {
    const live = await livePrinters(this);
    if (!live) return [];
    const prints: FarmPrint[] = await this.farmRepository
      .listPrints({
        has_job: false,
        printer_id: printerId,
        to: before?.toUTC().toISO() ?? undefined,
      })
      .catch((error: unknown) => {
        if (error instanceof FarmOfflineError) return [];
        throw error;
      });
    const ended = prints.filter(
      (print): print is FarmPrint & { ended_at: string } =>
        !!print.ended_at && (!before || DateTime.fromISO(print.ended_at) < before),
    );
    const [ledger, materials] = await Promise.all([
      this.filamentLedgerRepository.getByPrints(ended.map((print) => print.id)),
      this.printMaterialsRepository.getAll(),
    ]);
    const rowsOf = Map.groupBy(ledger, (row) => row.printId);
    const names = new Map(live.printers.map((printer) => [printer.id, printer.name]));
    return ended.map((print) => ({
      printId: print.id,
      name: print.name,
      printer: { id: print.printer_id, name: names.get(print.printer_id) ?? print.printer_id },
      outcome: UNOWNED_OUTCOME[print.state],
      startedDate: DateTime.fromISO(print.started_at, { zone: 'utc' }),
      endedDate: DateTime.fromISO(print.ended_at, { zone: 'utc' }),
      used: usedFilament(rowsOf.get(print.id) ?? [], materials),
    }));
  }

  private async withJob<T>(
    jobId: string,
    change: (repositories: ServiceRepositories, locked: LockedJob) => Promise<T>,
  ) {
    return await this.inTransaction((repositories) =>
      changeJob(repositories, jobId, (locked) => change(repositories, locked)),
    );
  }

  async setHold(jobId: string, manualHold: boolean) {
    await this.withJob(jobId, async (repositories, { record, job }) => {
      if (!isUnstarted(job)) throw new ConflictError(ALREADY_STARTED);
      await repositories.printPlateRepository.updateJob(jobId, { manualHold });
      const hold = holdReason({ manualHold }, record.request) !== null;
      const changed = await repositories.farmJobRepository.setHold([jobId], hold);
      if (changed.length === 0) throw new ConflictError(ALREADY_STARTED);
    });
  }

  async cancelJob(jobId: string, actor: string) {
    await this.withJob(jobId, (repositories, { job }) =>
      this.requireCancel(repositories, [job], actor),
    );
  }

  private async requireCancel(repositories: ServiceRepositories, jobs: JobRecord[], actor: string) {
    const canceled = await cancelJobs(repositories, jobs, actor);
    if (canceled.length === 0) throw new ConflictError(ALREADY_STARTED);
  }

  /** Cancels each copy that has no print. A copy that prints needs a stop. */
  async cancelPlate(plateId: string, actor: string) {
    await this.inTransaction((repositories) =>
      changePlate(repositories, plateId, ({ jobs }) =>
        this.requireCancel(repositories, jobs, actor),
      ),
    );
  }

  async moveJob({ jobId, afterJobId }: MoveJobDto) {
    await this.inTransaction(async ({ farmJobRepository }) => {
      await farmJobRepository.lockQueue();
      const ids = (await farmJobRepository.getWaiting()).map((job) => job.id);
      const others = ids.filter((id) => id !== jobId);
      const isKnown = afterJobId === null || others.includes(afterJobId);
      if (others.length === ids.length || !isKnown) throw new ConflictError(QUEUE_CHANGED);
      const place = afterJobId === null ? 0 : others.indexOf(afterJobId) + 1;
      await farmJobRepository.renumber(others.toSpliced(place, 0, jobId));
    });
  }

  async setTarget({ jobId, printerId }: JobTargetDto) {
    if (printerId !== null) {
      const [[job], { printers }] = await Promise.all([
        this.farmJobRepository.getByIds([jobId]),
        this.farmRepository.listPrinters(),
      ]);
      const printer = printers.find((candidate) => candidate.id === printerId);
      if (!job || !printer) throw new NotFoundError('Printer not found');
      if (printer.model !== job.printerModel) {
        throw new ConflictError(`This plate needs a ${job.printerModel}`);
      }
    }
    if (!(await this.farmJobRepository.setTarget(jobId, printerId))) {
      throw new ConflictError(ALREADY_STARTED);
    }
  }

  /** A blocked job keeps its place: a new job replaces it. */
  async retryJob(jobId: string, actor: string) {
    await this.withJob(jobId, async (repositories, { record, job }) => {
      if (job.outcome !== null || job.farm?.runState !== RUN_STATE.BLOCKED) {
        throw new ConflictError('This plate is not blocked');
      }
      await this.requireCancel(repositories, [job], actor);
      await queueAgain(
        repositories,
        record,
        { ...job, farm: job.farm },
        { place: job.farm.position, manualHold: job.manualHold, isNextJob: true },
      );
    });
  }

  private async stop(jobId: string, choice: StopChoice, actor: string): Promise<CommandResult> {
    const { job, stopId } = await this.withJob(jobId, (repositories, { job }) =>
      storeStopChoice(repositories, job, choice),
    );
    return await sendStop(this, stopId, async () => {
      const { result, detail } = await this.farmRepository.command(job.printerId!, {
        type: 'stop',
        actor,
        print_id: job.printId!,
      });
      return { result, detail: detail ?? '' };
    });
  }

  async stopJob({ jobId, choice }: StopJobDto, actor: string) {
    return await this.stop(jobId, { stopReason: STOP_REASON.STOPPED, afterStop: choice }, actor);
  }

  /** Stops a print that runs, or changes the result of a print that ended. */
  async markFailed(jobId: string, actor: string): Promise<CommandResult | null> {
    const job = await this.printPlateRepository.getJob(jobId);
    if (!job) throw new NotFoundError('Plate not found');
    if (job.outcome === null) {
      return await this.stop(
        jobId,
        { stopReason: STOP_REASON.FAILED, afterStop: AFTER_STOP.AGAIN },
        actor,
      );
    }
    await this.withJob(jobId, (repositories, locked) =>
      this.failEndedJob(repositories, locked, actor),
    );
    return null;
  }

  private async failEndedJob(
    repositories: ServiceRepositories,
    { record, job }: LockedJob,
    actor: string,
  ) {
    const { request } = record;
    if (request?.status === PRINT_REQUEST_STATUS.PICKED_UP) {
      throw new ConflictError('The customer has this print already');
    }
    // A stop that came too late has no effect, so only a stopped print keeps its choice.
    const earlier = job.outcome === JOB_OUTCOME.STOPPED ? job.afterStop : null;
    const choice = { stopReason: STOP_REASON.FAILED, afterStop: earlier ?? AFTER_STOP.AGAIN };
    const failed = await repositories.printPlateRepository.moveOutcome(
      job.id,
      [JOB_OUTCOME.DONE, JOB_OUTCOME.STOPPED],
      {
        outcome: JOB_OUTCOME.FAILED,
        outcomeSource: OUTCOME_SOURCE.STAFF,
        outcomeActor: actor,
      },
    );
    if (!failed) throw new ConflictError('This plate already failed');
    await repositories.printPlateRepository.addStop(job.id, choice);

    await moveToWaste(repositories, job.id, 'Marked failed', actor);
    const next = nextJobFor({ ...failed, ...choice }, record.jobs, request);
    if (next && job.farm && (await this.hasFile(repositories, record))) {
      await this.printAgain(repositories, record, job, next.manualHold);
    }
    if (request?.status === PRINT_REQUEST_STATUS.DONE) {
      await repositories.printRequestRepository.update(request.id, {
        status: PRINT_REQUEST_STATUS.PRINTING,
        completionDate: null,
      });
    }
  }

  private async hasFile({ printPlateFileRepository }: ServiceRepositories, { file }: PlateRecord) {
    const locked = await printPlateFileRepository.lock(file.id);
    return locked?.deletedDate === null;
  }

  private async printAgain(
    repositories: ServiceRepositories,
    record: PlateRecord,
    job: JobRecord,
    manualHold: boolean,
  ) {
    await queueAgain(repositories, record, withFarm(job), {
      place: QUEUE_PLACE.FRONT,
      manualHold,
      isNextJob: true,
    });
  }

  /** Decides what happens to a print that failed or stopped with no choice. */
  async chooseAfterStop({ jobId, choice }: StopJobDto) {
    await this.withJob(jobId, (repositories, locked) =>
      this.applyChoice(repositories, locked, choice),
    );
  }

  private async applyChoice(
    repositories: ServiceRepositories,
    { record, job }: LockedJob,
    choice: AfterStop,
  ) {
    if (!awaitsChoice(job, record)) throw new ConflictError('This plate has a choice already');
    const isFailed = job.outcome === JOB_OUTCOME.FAILED;
    const stopReason = isFailed ? STOP_REASON.FAILED : STOP_REASON.STOPPED;
    await repositories.printPlateRepository.addStop(job.id, { stopReason, afterStop: choice });
    if (choice === AFTER_STOP.CANCEL) return;
    if (!(await this.hasFile(repositories, record))) throw new ConflictError(FILE_DELETED);
    await this.printAgain(repositories, record, job, choice === AFTER_STOP.HOLD);
  }

  /** Prints a plate from the history one more time. */
  async reprint(jobId: string) {
    await this.withJob(jobId, async (repositories, locked) => {
      const { record, job } = locked;
      if (awaitsChoice(job, record)) {
        return await this.applyChoice(repositories, locked, AFTER_STOP.AGAIN);
      }
      if (job.outcome === null || job.outcome === JOB_OUTCOME.CANCELED) {
        throw new ConflictError('This plate did not print');
      }
      if (isClosed(record.request)) throw new ConflictError('This request is closed');
      if (!(await this.hasFile(repositories, record))) throw new ConflictError(FILE_DELETED);
      await queueAgain(repositories, record, withFarm(job), {
        place: QUEUE_PLACE.BACK,
        manualHold: false,
        isNextJob: false,
      });
    });
  }

  async correctGrams({ jobId, use, reason }: JobGramsDto, actor: string) {
    await this.withJob(jobId, async (repositories, { record, job }) => {
      if (job.outcome === null) throw new ConflictError('This print did not end');
      for (const { filamentIndex, milligrams } of use) {
        const measured = job.use.findLast((line) => line.filamentIndex === filamentIndex);
        if (!measured) throw new NotFoundError('This print did not use that filament');
        await correctJobUse(repositories, record, measured, milligrams, { reason, actor });
      }
    });
  }

  /** The grams of a print that has no job. The space pays for them. */
  async setPrintGrams({ printId, materialId, milligrams }: PrintGramsDto, actor: string) {
    const purchaseCentsPerKg = await this.purchasePrice(materialId);
    await this.inTransaction(async ({ filamentLedgerRepository, printPlateRepository }) => {
      await filamentLedgerRepository.lockPrint(printId);
      const rows = await filamentLedgerRepository.getByPrints([printId]);
      const job = await printPlateRepository.getJobByPrint(printId);
      if (job || rows.some((row) => row.jobId)) throw new ConflictError('This print has a plate');
      const entry = { reason: 'Print with no plate', actor };
      const reversed = presentAmounts(rows).map((row) => ({
        account: row.account,
        materialId: row.materialId,
        purchaseCentsPerKg: row.purchaseCentsPerKg,
        printId,
        milligrams: -row.milligrams,
        ...entry,
      }));
      await filamentLedgerRepository.add([
        ...reversed,
        {
          account: LEDGER_ACCOUNT.WASTE,
          materialId,
          purchaseCentsPerKg,
          printId,
          milligrams,
          ...entry,
        },
      ]);
    });
  }

  async adjustMaterial({ materialId, milligrams, reason }: AdjustMaterialDto, actor: string) {
    await this.filamentLedgerRepository.add([
      {
        account: LEDGER_ACCOUNT.ADJUSTMENT,
        materialId,
        milligrams,
        reason,
        actor,
        purchaseCentsPerKg: await this.purchasePrice(materialId),
      },
    ]);
  }

  private async purchasePrice(materialId: string) {
    const material = (await this.printMaterialsRepository.getAll()).find(
      (candidate) => candidate.id === materialId,
    );
    if (!material) throw new NotFoundError('Material not found');
    const prices = await this.printProductRepository.getPrices([material.productId]);
    const purchase = prices.get(material.productId)?.purchase ?? null;
    if (purchase === null) throw new ConflictError('This material has no purchase cost');
    return purchase;
  }
}

function withFarm(job: JobRecord): JobRecord & { farm: FarmJob } {
  if (!job.farm) throw new ConflictError('OrionFarm does not have this plate any more');
  return { ...job, farm: job.farm };
}

function usedFilament(rows: FilamentLedgerRow[], materials: PrintMaterial[]) {
  return presentAmounts(rows).flatMap(({ materialId, milligrams }) => {
    const material = materials.find((candidate) => candidate.id === materialId);
    return material ? [{ material: toFarmMaterial(material), milligrams }] : [];
  });
}

export const printQueueService = new PrintQueueService();
