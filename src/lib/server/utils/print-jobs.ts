import type { FarmJob } from '$lib/server/db/farm-schema';
import type {
  Payment,
  PrintJob,
  PrintJobUse,
  PrintMaterial,
  PrintPlate,
  PrintPlateFile,
  PrintPlateFilament,
  PrintRequest,
  StopChoice,
} from '$lib/server/db/schema';
import { PAYMENT_STATUS, quoteRequiresCard } from '$lib/utils/billing';
import {
  AFTER_STOP,
  HOLD_REASON,
  JOB_OUTCOME,
  OUTCOME_SOURCE,
  PLATE_STATUS,
  RUN_STATE,
  type AfterStop,
  type HoldReason,
  type JobOutcome,
  type OutcomeSource,
  type PlateStatus,
  type RunState,
  type StopReason,
} from '$lib/utils/print-farm';
import { CLOSED_STATUSES } from '$lib/utils/print-request';

export type PlateFilament = PrintPlateFilament & { material: PrintMaterial };
/** The last choice of staff, or null for a job that nobody stopped. */
type LastChoice = { [Field in keyof StopChoice]: StopChoice[Field] | null };
type StoppableJob = PrintJob & LastChoice;
export type JobRecord = StoppableJob & { use: PrintJobUse[]; farm: FarmJob | undefined };
export type PlateRequest = PrintRequest & {
  payment: Payment | null;
  organizationId: string | null;
};
export type PlateRecord = {
  plate: PrintPlate;
  file: PrintPlateFile;
  request: PlateRequest | null;
  filaments: PlateFilament[];
  /** The oldest first. */
  jobs: JobRecord[];
};

const MAX_AUTOMATIC_REPRINTS = 2;

const UNSTARTED_STATES: RunState[] = [RUN_STATE.WAITING, RUN_STATE.TRANSFERRING];

const STATUS_ORDER: PlateStatus[] = [
  PLATE_STATUS.HELD,
  PLATE_STATUS.CHECK,
  PLATE_STATUS.BLOCKED,
  PLATE_STATUS.FAILED,
  PLATE_STATUS.STOPPED,
  PLATE_STATUS.PREPARING,
  PLATE_STATUS.PRINTING,
  PLATE_STATUS.PAUSED,
  PLATE_STATUS.QUEUED,
  PLATE_STATUS.ON_BED,
  PLATE_STATUS.DONE,
];

const FINISHED_PLATE_STATUSES: PlateStatus[] = [
  PLATE_STATUS.ON_BED,
  PLATE_STATUS.DONE,
  PLATE_STATUS.CANCELED,
];

export function isClosed(request: Pick<PrintRequest, 'status'> | null) {
  return request !== null && CLOSED_STATUSES.includes(request.status);
}

type JobState = Pick<StoppableJob, 'id' | 'outcome' | 'afterStop'>;
type JobLink = JobState & Pick<PrintJob, 'reprintOfJobId'>;

export function hasNextJob(job: Pick<PrintJob, 'id'>, jobs: Pick<PrintJob, 'reprintOfJobId'>[]) {
  return jobs.some((other) => other.reprintOfJobId === job.id);
}

export function endedWithoutResult(job: Pick<PrintJob, 'outcome'>) {
  return job.outcome === JOB_OUTCOME.FAILED || job.outcome === JOB_OUTCOME.STOPPED;
}

/** "Cancel plate" after a stop cancels the copy only when the print did not finish. */
export function isCanceled(job: JobState) {
  return (
    job.outcome === JOB_OUTCOME.CANCELED ||
    (endedWithoutResult(job) && job.afterStop === AFTER_STOP.CANCEL)
  );
}

/** The jobs that decide the status and the price of a plate. */
export function countingJobs<Job extends JobLink>(jobs: Job[]) {
  return jobs.filter(
    (job) => !isCanceled(job) && !(endedWithoutResult(job) && hasNextJob(job, jobs)),
  );
}

export function countedCopies(jobs: (JobLink & Pick<PrintJob, 'copyNumber'>)[]) {
  return new Set(countingJobs(jobs).map((job) => job.copyNumber)).size;
}

export function isUnstarted(job: Pick<JobRecord, 'outcome' | 'farm'>) {
  return (
    job.outcome === null &&
    job.farm !== undefined &&
    !job.farm.cancelled &&
    UNSTARTED_STATES.includes(job.farm.runState)
  );
}

type HoldRequest = Pick<PlateRequest, 'isQuote' | 'holdForPayment' | 'payment' | 'organizationId'>;

/** An answer that still needs a card, or a card that is being charged, is not an approval. */
function isQuoteApproved(payment: Payment | null) {
  if (payment?.status === PAYMENT_STATUS.PAID) return true;
  return payment?.status === PAYMENT_STATUS.PENDING && !quoteRequiresCard(payment);
}

function awaitsPayment({ holdForPayment, payment, organizationId }: HoldRequest) {
  const organizationPays = organizationId !== null || !!payment?.organizationId;
  return holdForPayment && payment?.status !== PAYMENT_STATUS.PAID && !organizationPays;
}

export function holdReason(
  job: Pick<PrintJob, 'manualHold'>,
  request: HoldRequest | null,
): HoldReason | null {
  if (request?.isQuote && !isQuoteApproved(request.payment)) return HOLD_REASON.QUOTE;
  if (request && awaitsPayment(request)) return HOLD_REASON.PAYMENT;
  return job.manualHold ? HOLD_REASON.MANUAL : null;
}

/** What the live state of OrionFarm adds to the stored state. */
export type LivePrints = {
  paused: ReadonlySet<string>;
  unknown: ReadonlySet<string>;
  onBed: ReadonlySet<string>;
};

export const NO_LIVE_PRINTS: LivePrints = {
  paused: new Set(),
  unknown: new Set(),
  onBed: new Set(),
};

const ENDED_STATUS: Record<JobOutcome, PlateStatus> = {
  done: PLATE_STATUS.DONE,
  failed: PLATE_STATUS.FAILED,
  stopped: PLATE_STATUS.STOPPED,
  canceled: PLATE_STATUS.CANCELED,
};

const RUN_STATUS: Record<RunState, PlateStatus> = {
  waiting: PLATE_STATUS.QUEUED,
  transferring: PLATE_STATUS.PREPARING,
  starting: PLATE_STATUS.PREPARING,
  printing: PLATE_STATUS.PRINTING,
  review: PLATE_STATUS.CHECK,
  blocked: PLATE_STATUS.BLOCKED,
  // OrionFarm closed the print, and Orion did not apply the result yet.
  ended: PLATE_STATUS.PRINTING,
};

type StatusJob = Pick<JobRecord, 'id' | 'outcome' | 'afterStop' | 'printId' | 'farm'>;

export function jobStatus(job: StatusJob, live: LivePrints): PlateStatus {
  const isLive = (prints: ReadonlySet<string>) => job.printId !== null && prints.has(job.printId);

  if (isCanceled(job)) return PLATE_STATUS.CANCELED;
  if (job.outcome === JOB_OUTCOME.DONE && isLive(live.onBed)) return PLATE_STATUS.ON_BED;
  if (job.outcome) return ENDED_STATUS[job.outcome];
  if (!job.farm) return PLATE_STATUS.QUEUED;
  if (job.farm.hold && isUnstarted(job)) return PLATE_STATUS.HELD;
  if (isLive(live.unknown)) return PLATE_STATUS.CHECK;
  if (isLive(live.paused)) return PLATE_STATUS.PAUSED;
  return RUN_STATUS[job.farm.runState];
}

export function plateStatus(jobs: (StatusJob & JobLink)[], live: LivePrints): PlateStatus {
  const statuses = new Set(countingJobs(jobs).map((job) => jobStatus(job, live)));
  return STATUS_ORDER.find((status) => statuses.has(status)) ?? PLATE_STATUS.CANCELED;
}

export function isPlateFinished(jobs: (StatusJob & JobLink)[]) {
  return FINISHED_PLATE_STATUSES.includes(plateStatus(jobs, NO_LIVE_PRINTS));
}

export type PrintEnd = {
  outcome: 'finished' | 'failed' | 'cancelled';
  endedBy: Exclude<OutcomeSource, typeof OUTCOME_SOURCE.STAFF>;
};

/** A stored stop explains a failed print, because a stopped printer can report a failure. */
export function outcomeOf(end: PrintEnd, stopReason: StopReason | null): JobOutcome {
  if (end.outcome === 'finished') return JOB_OUTCOME.DONE;
  const reported = end.outcome === 'failed' ? JOB_OUTCOME.FAILED : JOB_OUTCOME.STOPPED;
  if (end.endedBy === OUTCOME_SOURCE.ANSWER) return reported;
  return stopReason ?? reported;
}

/** A failure that made its next job with no staff member. */
function isAutomaticReprint(job: StoppableJob, jobs: StoppableJob[]) {
  return job.outcome === JOB_OUTCOME.FAILED && !job.stopReason && hasNextJob(job, jobs);
}

/** Nobody decided yet what happens to a print that failed or stopped. */
export function awaitsChoice(
  job: JobLink,
  { jobs, request }: Pick<PlateRecord, 'jobs' | 'request'>,
) {
  return (
    endedWithoutResult(job) && !isCanceled(job) && !hasNextJob(job, jobs) && !isClosed(request)
  );
}

export type NextJob = { manualHold: boolean } | null;

/** The next job of a print that ended, or null when a person decides or nothing follows. */
export function nextJobFor(
  job: StoppableJob,
  jobs: StoppableJob[],
  request: Pick<PrintRequest, 'status'> | null,
): NextJob {
  if (!endedWithoutResult(job) || isClosed(request)) return null;
  if (job.afterStop) return NEXT_JOB[job.afterStop];
  if (job.outcome === JOB_OUTCOME.STOPPED) return null;

  const automatic = jobs.filter(
    (other) => other.copyNumber === job.copyNumber && isAutomaticReprint(other, jobs),
  );
  return automatic.length < MAX_AUTOMATIC_REPRINTS ? { manualHold: false } : null;
}

const NEXT_JOB: Record<AfterStop, NextJob> = {
  again: { manualHold: false },
  hold: { manualHold: true },
  cancel: null,
};
