import { NotFoundError } from '$lib/errors';
import type { FarmJob, WantedFarmJob } from '$lib/server/db/farm-schema';
import type { Payment } from '$lib/server/db/schema';
import { isEditable, PaymentStateError } from '$lib/server/repositories/payment.repository';
import { plateFileName } from '$lib/server/repositories/print-plate-file.repository';
import type { NewJob } from '$lib/server/repositories/print-plate.repository';
import { inTransaction, type ServiceRepositories } from '$lib/server/services/base.service';
import { forEachSettled } from '$lib/server/utils/background';
import { chargePayment, replaceInvoice } from '$lib/server/utils/payment';
import {
  countedCopies,
  holdReason,
  isClosed,
  isUnstarted,
  type JobRecord,
  type PlateRecord,
  type PlateRequest,
} from '$lib/server/utils/print-jobs';
import { PAYMENT_STATUS, PAYMENT_TYPE, type Bill } from '$lib/utils/billing';
import { JOB_OUTCOME, OUTCOME_SOURCE } from '$lib/utils/print-farm';
import { materialLabel } from '$lib/utils/print-materials';
import { isBillOf, plateBill } from '$lib/utils/print-pricing';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { DateTime } from 'luxon';

type StoredPlates = Awaited<ReturnType<ServiceRepositories['printPlateRepository']['getByIds']>>;

/** Adds the rows of OrionFarm. With no jobs it does not read its schema. */
export async function withFarmJobs(
  repos: ServiceRepositories,
  plates: StoredPlates,
): Promise<PlateRecord[]> {
  const ids = plates.flatMap((plate) => plate.jobs.map((job) => job.id));
  const farmJobs = new Map(
    (await repos.farmJobRepository.getByIds(ids)).map((job) => [job.id, job]),
  );
  return plates.map((plate) => ({
    ...plate,
    jobs: plate.jobs.map((job) => ({ ...job, farm: farmJobs.get(job.id) })),
  }));
}

export async function getRequestPlates(repos: ServiceRepositories, requestId: string) {
  return await withFarmJobs(repos, await repos.printPlateRepository.getByRequests([requestId]));
}

export function findJob(record: PlateRecord, jobId: string): JobRecord {
  return record.jobs.find((job) => job.id === jobId)!;
}

/**
 * Runs a change of a request, its plates or its payment. It locks the request first, and corrects
 * the price and the holds last, so no change can leave them wrong. Call it in a transaction.
 */
export async function changeRequest<T>(
  repos: ServiceRepositories,
  requestId: string,
  change: () => Promise<T>,
) {
  await repos.printRequestRepository.lock(requestId);
  const result = await change();
  await refreshRequest(repos, requestId);
  return result;
}

/** The same for one plate. A personal print has no request, so it has no price. */
export async function changePlate<T>(
  repos: ServiceRepositories,
  plateId: string,
  change: (record: PlateRecord) => Promise<T>,
) {
  const [stored] = await repos.printPlateRepository.getByIds([plateId]);
  if (!stored) throw new NotFoundError('Plate not found');
  const changeRecord = async () => {
    const [record] = await withFarmJobs(
      repos,
      await repos.printPlateRepository.getByIds([plateId]),
    );
    return await change(record);
  };
  if (stored.request) return await changeRequest(repos, stored.request.id, changeRecord);
  await repos.printPlateRepository.lock(plateId);
  return await changeRecord();
}

export type LockedJob = { record: PlateRecord; job: JobRecord };

export async function changeJob<T>(
  repos: ServiceRepositories,
  jobId: string,
  change: (locked: LockedJob) => Promise<T>,
) {
  const found = await repos.printPlateRepository.getJob(jobId);
  if (!found) throw new NotFoundError('Plate not found');
  return await changePlate(repos, found.plateId, (record) =>
    change({ record, job: findJob(record, jobId) }),
  );
}

export type BilledRequest = Pick<
  PlateRequest,
  'email' | 'billingCode' | 'additionalFee' | 'organizationId'
>;

export async function printBillTerms(repos: ServiceRepositories, request: BilledRequest) {
  const [pricing, isMember] = await Promise.all([
    repos.settingsRepository.getSetting('printPricing'),
    repos.memberRepository.hasMembership(request.email, DateTime.now()),
  ]);
  return {
    pricing,
    isMember,
    billedToOrganization: request.organizationId !== null,
    additionalFee: request.additionalFee,
  };
}

export const isPriced = ({ plate }: Pick<PlateRecord, 'plate'>) => plate.quoteVersion !== null;

type BilledPlate = Pick<PlateRecord, 'plate' | 'filaments' | 'jobs'>;

function billContents(plates: BilledPlate[], additionalFee: number) {
  const priced = plates
    .filter(isPriced)
    .map((plate) => ({ ...plate, copies: countedCopies(plate.jobs) }))
    .filter(({ copies }) => copies > 0);
  return {
    additionalFee,
    buildPlates: priced.reduce((total, { copies }) => total + copies, 0),
    filaments: priced.flatMap(({ filaments, copies }) =>
      filaments.map((filament) => ({
        materialId: filament.materialId,
        label: materialLabel(filament.material),
        milligrams: filament.milligrams * copies,
        centsPerKg: filament.saleCentsPerKg,
      })),
    ),
  };
}

/** The price of all plates of a request that have a price. */
export async function billPlates(
  repos: ServiceRepositories,
  request: BilledRequest,
  plates: BilledPlate[],
): Promise<Bill> {
  const { pricing, ...terms } = await printBillTerms(repos, request);
  return plateBill({ ...terms, ...billContents(plates, request.additionalFee) }, pricing);
}

/**
 * A change of the plates, the fee or the payer makes a bill old. A change of the settings or of a
 * membership does not, because the customer has the quote already.
 */
function isPriceOld(plates: PlateRecord[]) {
  const request = plates[0]?.request;
  const payment = request?.payment;
  if (!payment || isClosed(request) || !isEditable(payment) || !plates.some(isPriced)) return false;
  return (
    payment.organizationId !== request.organizationId ||
    !isBillOf(payment.lineItems, billContents(plates, request.additionalFee))
  );
}

/** The jobs that did not start and that must change to `hold`. */
function jobsToSet(plates: PlateRecord[], hold: boolean) {
  return plates.flatMap(({ request, jobs }) =>
    jobs
      .filter((job) => isUnstarted(job) && job.farm?.hold !== hold)
      .filter((job) => (holdReason(job, request) !== null) === hold)
      .map((job) => job.id),
  );
}

/**
 * Writes a new price only over an old one, then the holds. Hold the lock of the request. The price of
 * a bill with a Square invoice waits for `refreshRequests`, which can call Square.
 */
async function refreshRequest(repos: ServiceRepositories, requestId: string) {
  let plates = await getRequestPlates(repos, requestId);
  const payment = plates[0]?.request?.payment;
  if (isPriceOld(plates) && !payment?.squareInvoiceId) {
    const request = plates[0].request!;
    await repos.paymentRepository.reprice(request.payment!, {
      status: request.isQuote ? PAYMENT_STATUS.QUOTE : PAYMENT_STATUS.PENDING,
      bill: await billPlates(repos, request, plates),
      organizationId: request.organizationId,
    });
    plates = await getRequestPlates(repos, requestId);
  }
  for (const hold of [true, false]) {
    const ids = jobsToSet(plates, hold);
    if (ids.length > 0) await repos.farmJobRepository.setHold(ids, hold);
  }
}

/** Corrects the requests that a failure, or a job that came back from a check, left wrong. */
export async function refreshOpenRequests(repos: ServiceRepositories) {
  const plates = await withFarmJobs(repos, await repos.printPlateRepository.getOfOpenRequests());
  const wrong = [...Map.groupBy(plates, ({ plate }) => plate.printRequestId!)].filter(
    ([, own]) => isPriceOld(own) || jobsToSet(own, true).length + jobsToSet(own, false).length > 0,
  );
  await refreshRequests(
    repos,
    wrong.map(([requestId]) => requestId),
  );
}

/** The plates change the price, so an old Square invoice must end first. Not in a transaction. */
export async function replaceRequestInvoice(repos: ServiceRepositories, requestId: string) {
  const request = await repos.printRequestRepository.getById(requestId);
  await replaceInvoice(repos, request?.payment ?? null);
}

async function refreshRequests(repos: ServiceRepositories, requestIds: string[]) {
  await forEachSettled(
    requestIds,
    async (id) => {
      await replaceRequestInvoice(repos, id);
      await inTransaction(repos, (bound) => changeRequest(bound, id, async () => {}));
    },
    (id) => `refresh the price and the holds of request ${id}`,
  );
}

/**
 * Charges the card, then releases the plates. An error in the second step is only logged, because
 * the money moved. `refreshOpenRequests` does that step again.
 */
export async function chargePrintRequest(
  repos: ServiceRepositories,
  requestId: string,
  payment: Payment,
  sourceId: string,
) {
  const request = await repos.printRequestRepository.getById(requestId);
  if (request?.status === PRINT_REQUEST_STATUS.CANCELED) {
    throw new PaymentStateError('This print request is canceled');
  }
  try {
    return await chargePayment(repos, payment, sourceId);
  } finally {
    await refreshRequests(repos, [requestId]);
  }
}

/** Makes the first quote or bill of the plates. Call it in `changeRequest`. */
export async function createPlateBill(repos: ServiceRepositories, requestId: string) {
  const plates = await getRequestPlates(repos, requestId);
  const request = plates[0]?.request;
  if (!request) throw new PaymentStateError('This request has no plates');
  if (isClosed(request)) throw new PaymentStateError('This request is closed');
  if (request.payment) {
    if (isEditable(request.payment)) return;
    throw new PaymentStateError('This payment can no longer be changed');
  }

  const payment = await repos.paymentRepository.save({
    type: PAYMENT_TYPE.PRINT_REQUEST,
    status: request.isQuote ? PAYMENT_STATUS.QUOTE : PAYMENT_STATUS.PENDING,
    customer: { name: request.customerName, email: request.email },
    bill: await billPlates(repos, request, plates),
    organizationId: request.organizationId,
  });
  await repos.printRequestRepository.update(requestId, { paymentId: payment.id });
}

/** Cancels the jobs that have no print. It skips a job that OrionFarm started already. */
export async function cancelJobs(repos: ServiceRepositories, jobs: JobRecord[], actor: string) {
  const open = jobs.filter((job) => job.outcome === null).map((job) => job.id);
  if (open.length === 0) return [];
  const canceled = await repos.farmJobRepository.cancel(open);
  for (const id of canceled) {
    await repos.printPlateRepository.moveOutcome(id, [null], {
      outcome: JOB_OUTCOME.CANCELED,
      outcomeSource: OUTCOME_SOURCE.STAFF,
      outcomeActor: actor,
      endedDate: DateTime.now(),
    });
  }
  return canceled;
}

/** A closed request prints nothing more. A print that runs continues until staff stop it. */
export async function cancelRequestJobs(
  repos: ServiceRepositories,
  requestId: string,
  actor: string,
) {
  const plates = await getRequestPlates(repos, requestId);
  await cancelJobs(
    repos,
    plates.flatMap((plate) => plate.jobs),
    actor,
  );
}

/** The name on the printer and on the button, e.g. "2/5 Rover arm". */
export function printName(
  plate: Pick<PlateRecord['plate'], 'id' | 'name'>,
  projectName: string | null,
  plateIds: string[],
) {
  if (projectName === null) return plate.name;
  if (plateIds.length === 1) return projectName;
  return `${plateIds.indexOf(plate.id) + 1}/${plateIds.length} ${projectName}`;
}

export type NewQueueJob = {
  record: Omit<PlateRecord, 'jobs'>;
  job: Pick<NewJob, 'manualHold'> & { id: string };
  name: string;
  target: string | null;
  position: number;
};

/** The wanted row of OrionFarm for a new job. */
export function toFarmJob({ record, job, name, target, position }: NewQueueJob): WantedFarmJob {
  const { plate, file, filaments, request } = record;
  return {
    id: job.id,
    filePath: plateFileName(file),
    fileSha256: file.sha256,
    plateIndex: plate.plateIndex,
    name,
    printerModel: file.printerModel,
    targetPrinterId: target,
    materials: filaments.map((filament) => ({
      filament_index: filament.filamentIndex,
      material_ref: filament.materialId,
      milligrams: filament.milligrams,
    })),
    plannedSeconds: plate.plannedSeconds,
    ...plate.options,
    position,
    hold: holdReason({ manualHold: job.manualHold ?? false }, request) !== null,
    cancelled: false,
  };
}

export const QUEUE_PLACE = { FRONT: 'front', BACK: 'back' } as const;
type QueuePlace = (typeof QUEUE_PLACE)[keyof typeof QUEUE_PLACE] | number;

async function positionFor(repos: ServiceRepositories, place: QueuePlace) {
  await repos.farmJobRepository.lockQueue();
  if (typeof place === 'number') return place;
  const { first, last } = await repos.farmJobRepository.getEdges();
  return place === QUEUE_PLACE.FRONT ? first - 1 : last + 1;
}

/** Prints the copy of `previous` again. The new job has its name, target and print options. */
export async function queueAgain(
  repos: ServiceRepositories,
  record: PlateRecord,
  previous: JobRecord & { farm: FarmJob },
  options: { place: QueuePlace; manualHold: boolean; isNextJob: boolean },
) {
  const created = await repos.printPlateRepository.createNextJob({
    plateId: record.plate.id,
    copyNumber: previous.copyNumber,
    reprintOfJobId: options.isNextJob ? previous.id : null,
    manualHold: options.manualHold,
  });
  if (!created) return;

  await repos.farmJobRepository.insert([
    toFarmJob({
      record,
      job: created,
      name: previous.farm.name,
      target: previous.farm.targetPrinterId,
      position: await positionFor(repos, options.place),
    }),
  ]);
  return created;
}
