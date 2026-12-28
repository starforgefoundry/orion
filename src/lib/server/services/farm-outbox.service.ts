import type { FailedResult } from '$lib/remotes/dtos/print-farm.dto';
import { NotFoundError } from '$lib/errors';
import type { FarmOutboxRow } from '$lib/server/db/farm-schema';
import { MAX_APPLY_TRIES } from '$lib/server/repositories/farm-outbox.repository';
import { BaseService, type ServiceRepositories } from '$lib/server/services/base.service';
import { runInBackground } from '$lib/server/utils/background';
import { parseFarmEvent, type FarmEvent, type FarmEventOf } from '$lib/server/utils/farm-events';
import {
  eventMessage,
  farmOfflineMessage,
  resultFailedMessage,
  sendFarmMessage,
} from '$lib/server/utils/farm-messages';
import { accountFor, jobLedgerRow } from '$lib/server/utils/filament-ledger';
import {
  isClosed,
  nextJobFor,
  outcomeOf,
  type JobRecord,
  type PlateRecord,
} from '$lib/server/utils/print-jobs';
import {
  cancelJobs,
  changeJob,
  QUEUE_PLACE,
  queueAgain,
  refreshOpenRequests,
  type LockedJob,
} from '$lib/server/utils/print-plates';
import { FARM_EVENT, JOB_OUTCOME, type JobOutcome } from '$lib/utils/print-farm';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { DateTime, Duration } from 'luxon';

const SYSTEM = 'system';
const MESSAGE_MAX_AGE = Duration.fromObject({ minutes: 30 });
const OFFLINE_MESSAGE_AFTER = Duration.fromObject({ minutes: 5 });

type PrintStarted = FarmEventOf<typeof FARM_EVENT.PRINT_STARTED>;
type PrintEnded = FarmEventOf<typeof FARM_EVENT.PRINT_ENDED>;
type JobBlocked = FarmEventOf<typeof FARM_EVENT.JOB_BLOCKED>;

const isObserved = (event: FarmEvent) =>
  'printer_mode' in event && event.printer_mode === 'observe';

/** Applies the results that OrionFarm writes for Orion. */
export class FarmOutboxService extends BaseService {
  private failingSince: DateTime | null = null;
  private wasHealthy = false;

  /** Applies each row that is ready, one pod at a time, then corrects the prices and the holds. */
  async applyReady() {
    if (!(await this.isFarmOn())) return;
    while (await this.applyNext());
    await refreshOpenRequests(this);
  }

  private async isFarmOn() {
    return (await this.settingsRepository.getSetting('farm')).enabled;
  }

  private async applyNext(): Promise<boolean> {
    let row: FarmOutboxRow | undefined;
    try {
      const applied = await this.inTransaction(async (repositories) => {
        if (!(await repositories.farmOutboxRepository.tryLock())) return null;
        row = await repositories.farmOutboxRepository.getNextReady();
        if (!row) return null;
        const event = parseFarmEvent(row);
        const result = await apply(repositories, event, row.id);
        await repositories.farmOutboxRepository.markDone(row.id);
        return { event, result, createdDate: row.createdAt };
      });
      if (!applied) return false;

      this.report(applied);
      return true;
    } catch (error) {
      if (!row) throw error;
      await this.recordFailure(row, error);
      return true;
    }
  }

  private report({ event, result, createdDate }: AppliedEvent) {
    if (isObserved(event) || createdDate < DateTime.now().minus(MESSAGE_MAX_AGE)) return;
    const message = eventMessage(event, result);
    if (message) runInBackground(sendFarmMessage(this, message), `send ${event.type} message`);
  }

  private async recordFailure(row: FarmOutboxRow, error: unknown) {
    console.error(`Failed to apply farm event ${row.id} (${row.type}):`, error);
    const text = error instanceof Error ? error.message : String(error);
    const failed = await this.farmOutboxRepository.addFailure(row.id, row.failures.length, text);
    if (failed?.failures.length === MAX_APPLY_TRIES) {
      const message = resultFailedMessage(String(row.payload.name ?? row.type), text);
      runInBackground(sendFarmMessage(this, message), 'send failed result message');
    }
  }

  async getFailed(): Promise<FailedResult[]> {
    const rows = await this.farmOutboxRepository.getFailed();
    const jobIds = rows.flatMap((row) => row.jobId ?? []);
    const jobs = new Map(
      (await this.farmJobRepository.getByIds(jobIds)).map((job) => [job.id, job.name]),
    );
    return rows.map(({ id, type, jobId, payload, lastError, createdAt }) => ({
      outboxId: id,
      type,
      printerName: String(payload.printer_name ?? ''),
      jobName: (jobId && jobs.get(jobId)) || String(payload.name ?? ''),
      error: lastError,
      createdDate: createdAt,
    }));
  }

  async applyAgain(outboxId: number) {
    if (!(await this.farmOutboxRepository.clearFailures(outboxId))) {
      throw new NotFoundError('This result is applied already');
    }
    await this.applyReady();
  }

  /** Every pod checks the farm. The pod that changes the stored state sends the one message. */
  async checkHealth(now: DateTime = DateTime.now()) {
    if (!(await this.isFarmOn())) return;
    if (await this.farmRepository.isHealthy()) {
      // Another pod can have no way to the farm, so a healthy pod does not reset its report.
      if (this.failingSince || !this.wasHealthy) {
        await this.settingsRepository.setFarmOutage(false);
      }
      this.failingSince = null;
      this.wasHealthy = true;
      return;
    }

    this.failingSince ??= now;
    if (now < this.failingSince.plus(OFFLINE_MESSAGE_AFTER)) return;
    if (await this.settingsRepository.setFarmOutage(true)) {
      await sendFarmMessage(this, farmOfflineMessage());
    }
  }
}

type AppliedEvent = { event: FarmEvent; result: JobOutcome | null; createdDate: DateTime };

/** Returns the outcome of a print that ended, for its message. */
async function apply(repos: ServiceRepositories, event: FarmEvent, outboxId: number) {
  switch (event.type) {
    case FARM_EVENT.PRINT_STARTED:
      if (event.job_id) {
        await changeJob(repos, event.job_id, (locked) => applyStart(repos, event, locked));
      }
      return null;
    case FARM_EVENT.PRINT_ENDED:
      if (!event.job_id) return outcomeOf(printEnd(event), null);
      return await changeJob(repos, event.job_id, (locked) =>
        applyEnd(repos, event, locked, outboxId),
      );
    case FARM_EVENT.JOB_BLOCKED:
      await changeJob(repos, event.job_id, (locked) => applyBlock(repos, event, locked));
      return null;
    default:
      return null;
  }
}

function printFields(event: PrintStarted | PrintEnded) {
  return {
    printId: event.print_id,
    printerId: event.printer_id,
    printerName: event.printer_name,
    startedDate: event.started_at,
  };
}

async function applyStart(
  repos: ServiceRepositories,
  event: PrintStarted,
  { record, job }: LockedJob,
) {
  if (job.outcome === null || job.outcome === JOB_OUTCOME.CANCELED) {
    await repos.printPlateRepository.updateJob(job.id, {
      ...printFields(event),
      outcomeText: null,
    });
  }
  if (record.request?.status === PRINT_REQUEST_STATUS.IN_QUEUE) {
    await repos.printRequestRepository.update(record.request.id, {
      status: PRINT_REQUEST_STATUS.PRINTING,
    });
  }
}

const printEnd = (event: PrintEnded) => ({ outcome: event.outcome, endedBy: event.ended_by });

async function applyEnd(
  repos: ServiceRepositories,
  event: PrintEnded,
  { record, job }: LockedJob,
  outboxId: number,
) {
  const result = outcomeOf(printEnd(event), job.stopReason);
  if (job.outcome !== null && job.outcome !== JOB_OUTCOME.CANCELED) return null;
  if (job.use.some((use) => use.printId === event.print_id)) return null;

  await writeUse(repos, record, job, event, result, outboxId);
  if (job.outcome === JOB_OUTCOME.CANCELED) {
    await repos.printPlateRepository.updateJob(job.id, printFields(event));
    return result;
  }

  const ended = await repos.printPlateRepository.moveOutcome(job.id, [null], {
    ...printFields(event),
    outcome: result,
    outcomeSource: event.ended_by,
    outcomeActor: event.ended_actor ?? null,
    outcomeText: event.error_text || event.error_code || null,
    endedDate: event.ended_at,
    percent: event.percent,
  });
  await followEnd(repos, record, { ...job, ...ended });
  return result;
}

/** Makes the next job of a print. */
async function followEnd(repos: ServiceRepositories, record: PlateRecord, ended: JobRecord) {
  const jobs = record.jobs.map((job) => (job.id === ended.id ? ended : job));
  const next = nextJobFor(ended, jobs, record.request);
  if (next && ended.farm) {
    await queueAgain(
      repos,
      record,
      { ...ended, farm: ended.farm },
      { place: QUEUE_PLACE.FRONT, manualHold: next.manualHold, isNextJob: true },
    );
  }
}

async function writeUse(
  repos: ServiceRepositories,
  record: PlateRecord,
  job: JobRecord,
  event: PrintEnded,
  result: JobOutcome,
  outboxId: number,
) {
  const lines = event.use.map((line) => ({
    jobId: job.id,
    printId: event.print_id,
    filamentIndex: line.filament_index,
    materialId: line.material_ref,
    milligrams: line.milligrams,
    source: line.source,
    observed: isObserved(event),
  }));
  await repos.printPlateRepository.addUse(lines);
  if (isObserved(event)) return;

  const account = accountFor(record.plate, result);
  await repos.filamentLedgerRepository.add(
    lines
      .filter((line) => line.milligrams > 0)
      .map(({ jobId, printId, materialId, milligrams }) =>
        jobLedgerRow(record, account, {
          jobId,
          printId,
          materialId,
          milligrams,
          outboxId,
          reason: `Print ${result}`,
          actor: event.ended_actor ?? SYSTEM,
        }),
      ),
  );
}

async function applyBlock(
  repos: ServiceRepositories,
  event: JobBlocked,
  { record, job }: LockedJob,
) {
  if (job.outcome !== null) return;
  await repos.printPlateRepository.updateJob(job.id, { outcomeText: event.detail || null });
  if (isClosed(record.request)) await cancelJobs(repos, [job], SYSTEM);
}

export const farmOutboxService = new FarmOutboxService();
