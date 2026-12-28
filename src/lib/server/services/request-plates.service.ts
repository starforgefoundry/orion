import type {
  FilamentCost,
  FilamentCostGroup,
  PrintRequestPlates,
  ProjectFileView,
  RequestPlateSummary,
} from '$lib/remotes/dtos/print-farm.dto';
import { NotFoundError } from '$lib/errors';
import type { PrintProjectFile } from '$lib/server/db/schema';
import { isEditable } from '$lib/server/repositories/payment.repository';
import { BaseService } from '$lib/server/services/base.service';
import {
  JobViews,
  livePrinters,
  staffNames,
  toFarmMaterial,
  toLivePrints,
  type StaffNames,
} from '$lib/server/utils/job-views';
import { plateStatus, type JobRecord, type PlateRecord } from '$lib/server/utils/print-jobs';
import { billPlates, getRequestPlates, withFarmJobs } from '$lib/server/utils/print-plates';
import { storedFileUrl } from '$lib/server/utils/storage';
import { lineItemsTotal, type Bill } from '$lib/utils/billing';
import { filamentCents, JOB_OUTCOME } from '$lib/utils/print-farm';

type CostLine = FilamentCost['lines'][number];

function toRequestBill({
  lineItems,
  discounts,
  total,
}: Pick<Bill, 'lineItems' | 'discounts' | 'total'>) {
  return {
    lines: lineItems.filter((item) => !item.fee),
    discounts,
    additionalFeeCents: lineItemsTotal(lineItems.filter((item) => item.fee)),
    totalCents: total,
  };
}

function costGroup({ outcome }: Pick<JobRecord, 'outcome'>): FilamentCostGroup {
  if (outcome === null || outcome === JOB_OUTCOME.DONE) return 'plates';
  return outcome === JOB_OUTCOME.FAILED ? 'failed' : 'stopped';
}

/** The slicer weight before the end of a print, then the measured weight. */
function jobCostLines({ filaments }: PlateRecord, job: JobRecord): CostLine[] {
  const group = costGroup(job);
  return filaments.flatMap((filament) => {
    const used = job.use
      .filter((use) => use.filamentIndex === filament.filamentIndex)
      .reduce((total, use) => total + use.milligrams, 0);
    const milligrams = job.outcome === null ? filament.milligrams : used;
    if (milligrams === 0) return [];
    const cents = filamentCents(milligrams, filament.purchaseCentsPerKg);
    return [{ group, material: toFarmMaterial(filament.material), milligrams, cents }];
  });
}

export function filamentCost(plates: PlateRecord[]): FilamentCost {
  const lines = plates.flatMap((record) => record.jobs.flatMap((job) => jobCostLines(record, job)));
  const groups = Map.groupBy(lines, ({ group, material }) => `${group} ${material.id}`);
  const sum = (items: CostLine[], key: 'milligrams' | 'cents') =>
    items.reduce((total, item) => total + item[key], 0);
  return {
    totalCents: sum(lines, 'cents'),
    lines: [...groups.values()].map((items) => ({
      ...items[0],
      milligrams: sum(items, 'milligrams'),
      cents: sum(items, 'cents'),
    })),
  };
}

async function toProjectFile(file: PrintProjectFile, staff: StaffNames): Promise<ProjectFileView> {
  return {
    id: file.id,
    printerModel: file.printerModel,
    name: file.name,
    version: file.version,
    uploadedBy: file.actorEmail ? staff(file.actorEmail) : null,
    uploadedDate: file.createdDate,
    url: await storedFileUrl(file.fileKey),
  };
}

/** The plates in the dialog and on the board of the print requests. For staff only. */
export class RequestPlatesService extends BaseService {
  async getPlates(requestId: string): Promise<PrintRequestPlates> {
    const request = await this.printRequestRepository.getById(requestId);
    if (!request) throw new NotFoundError('Print request not found');
    const [plates, files, staff] = await Promise.all([
      getRequestPlates(this, requestId),
      this.printPlateFileRepository.getProjectFiles([requestId]),
      staffNames(this),
    ]);
    const { payment, additionalFee, holdForPayment } = request;
    const views = await JobViews.load(this, plates);
    const organizationId = request.organization?.id ?? null;
    return {
      requestId,
      plates: plates.map((plate) => views.plate(plate)),
      projectFiles: await Promise.all(files.map((file) => toProjectFile(file, staff))),
      bill:
        plates.length === 0
          ? null
          : toRequestBill(
              payment ?? (await billPlates(this, { ...request, organizationId }, plates)),
            ),
      quoteVersion: payment?.quoteVersion ?? 0,
      paymentStatus: payment?.status ?? null,
      additionalFeeCents: additionalFee,
      feeEditable: !payment || isEditable(payment),
      holdForPayment,
      billSent: payment !== null,
      filamentCost: filamentCost(plates),
    };
  }

  async getSummaries(requestIds: string[]): Promise<Record<string, RequestPlateSummary>> {
    const [plates, live] = await Promise.all([
      this.printPlateRepository
        .getByRequests(requestIds)
        .then((stored) => withFarmJobs(this, stored)),
      livePrinters(this),
    ]);
    const prints = toLivePrints(live?.printers ?? []);
    const platesOf = Map.groupBy(plates, ({ plate }) => plate.printRequestId!);
    return Object.fromEntries(
      [...platesOf].map(([requestId, records]) => {
        const statuses = Map.groupBy(records, ({ jobs }) => plateStatus(jobs, prints));
        return [
          requestId,
          {
            total: records.length,
            statuses: [...statuses].map(([status, { length }]) => ({ status, count: length })),
          },
        ];
      }),
    );
  }
}

export const requestPlatesService = new RequestPlatesService();
