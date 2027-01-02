import type {
  FarmJobView,
  FarmMaterial,
  JobAction,
  JobFilament,
  JobOwner,
  PlateView,
  PrinterRef,
  StaffMember,
} from '$lib/remotes/dtos/print-farm.dto';
import type { PrintMaterial, PrintPlateFile } from '$lib/server/db/schema';
import {
  FarmOfflineError,
  type FarmPrinter,
  type FarmPrinterList,
} from '$lib/server/repositories/farm.repository';
import { pictureKey } from '$lib/server/repositories/print-plate-file.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import { getBudget } from '$lib/server/utils/print-budget';
import {
  awaitsChoice,
  holdReason,
  isUnstarted,
  jobStatus,
  plateStatus,
  type JobRecord,
  type LivePrints,
  type PlateFilament,
  type PlateRecord,
} from '$lib/server/utils/print-jobs';
import { isPriced } from '$lib/server/utils/print-plates';
import { fileUrl } from '$lib/server/utils/storage';
import {
  HOLD_REASON,
  JOB_OUTCOME,
  PLATE_STATUS,
  RUN_STATE,
  WAITING_REASON,
  type PlateStatus,
} from '$lib/utils/print-farm';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';

const MOVABLE_STATUSES: PlateStatus[] = [PLATE_STATUS.QUEUED, PLATE_STATUS.HELD];
const CLEAR_BED = 'clear';

/** The list of OrionFarm, or null while it does not answer. */
export async function livePrinters(repos: ServiceRepositories): Promise<FarmPrinterList | null> {
  try {
    return await repos.farmRepository.listPrinters();
  } catch (error) {
    if (error instanceof FarmOfflineError) return null;
    throw error;
  }
}

export type StaffNames = (email: string) => StaffMember;

export async function staffNames(repos: ServiceRepositories): Promise<StaffNames> {
  const names = new Map(
    (await repos.userRepository.getAll()).map((user) => [user.email, user.name]),
  );
  return (email) => ({ email, name: names.get(email) ?? email });
}

export function toFarmMaterial(material: PrintMaterial): FarmMaterial {
  const { id, productId, vendor, materialType, colorName, colorHex } = material;
  return { id, productId, vendor, materialType, colorName, colorHex };
}

export function toLivePrints(printers: FarmPrinter[]): LivePrints {
  const openPrints = printers.flatMap(({ print }) => (print ? [print] : []));
  const withState = (state: string) =>
    new Set(openPrints.filter((print) => print.state === state).map((print) => print.id));
  return {
    paused: withState('paused'),
    unknown: withState('unknown'),
    onBed: new Set(
      printers.flatMap(({ bed, last_print }) =>
        last_print && bed.state !== CLEAR_BED ? [last_print.id] : [],
      ),
    ),
  };
}

function pictureUrl(file: PrintPlateFile, plateIndex: number) {
  const sliced = file.plates.find((plate) => plate.plateIndex === plateIndex);
  return sliced?.hasPicture ? fileUrl(pictureKey(file, plateIndex)) : null;
}

/** Makes the page data of jobs and plates. One instance reads the shared data for a full page. */
export class JobViews {
  private constructor(
    private readonly printers: FarmPrinter[],
    private readonly staff: StaffNames,
    private readonly overBudget: ReadonlyMap<string, number>,
    private readonly live = toLivePrints(printers),
  ) {}

  static async load(
    repos: ServiceRepositories,
    records: Pick<PlateRecord, 'plate'>[],
    printers?: FarmPrinter[],
  ) {
    const owners = new Set(records.flatMap(({ plate }) => plate.ownerEmail ?? []));
    const [list, staff, budgets] = await Promise.all([
      printers ?? livePrinters(repos).then((live) => live?.printers ?? []),
      staffNames(repos),
      Promise.all(
        [...owners].map(
          async (email) => [email, (await getBudget(repos, email)).remainderCents] as const,
        ),
      ),
    ]);
    const overBudget = budgets.map(
      ([email, remainder]) => [email, Math.max(0, -(remainder ?? 0))] as const,
    );
    return new JobViews(list, staff, new Map(overBudget));
  }

  staffMember(email: string) {
    return this.staff(email);
  }

  status(job: JobRecord) {
    return jobStatus(job, this.live);
  }

  private printerRef(id: string | null, name?: string | null): PrinterRef | null {
    if (!id) return null;
    return { id, name: this.printers.find((printer) => printer.id === id)?.name ?? name ?? id };
  }

  private owner({ plate, request }: PlateRecord): JobOwner {
    if (request) {
      const { id, projectName, customerName } = request;
      return { kind: 'request', requestId: id, projectName, customerName };
    }
    const email = plate.ownerEmail!;
    return {
      kind: 'staff',
      staff: this.staff(email),
      overBudgetCents: this.overBudget.get(email) ?? 0,
    };
  }

  private filament(filament: PlateFilament, job?: JobRecord): JobFilament {
    const used = job?.use.filter((use) => use.filamentIndex === filament.filamentIndex) ?? [];
    return {
      filamentIndex: filament.filamentIndex,
      material: toFarmMaterial(filament.material),
      milligrams: filament.milligrams,
      selectedBy: filament.selectedByEmail ? this.staff(filament.selectedByEmail) : null,
      used: used[0]
        ? {
            milligrams: used.reduce((total, use) => total + use.milligrams, 0),
            source: used[0].source,
          }
        : null,
    };
  }

  /** The materials that the printer with the most materials of this plate does not have. */
  private missingMaterials({ file, filaments }: PlateRecord, target: string | null) {
    const candidates = this.printers.filter((printer) =>
      target ? printer.id === target : printer.model === file.printerModel,
    );
    const missing = candidates.map(({ slots }) => {
      const loaded = new Set(slots.map((slot) => slot.state === 'assigned' && slot.material_ref));
      return filaments.filter((filament) => !loaded.has(filament.materialId));
    });
    const fewest = missing.toSorted((a, b) => a.length - b.length).at(0) ?? [];
    return [
      ...new Map(fewest.map(({ material }) => [material.id, toFarmMaterial(material)])).values(),
    ];
  }

  private waiting(record: PlateRecord, { farm }: JobRecord): FarmJobView['waiting'] {
    if (!farm?.waitingReason) return null;
    const needsMaterial = farm.waitingReason === WAITING_REASON.NEEDS_MATERIAL;
    return {
      reason: farm.waitingReason,
      missing: needsMaterial ? this.missingMaterials(record, farm.targetPrinterId) : [],
    };
  }

  private actions(record: PlateRecord, job: JobRecord, status: PlateStatus): JobAction[] {
    const { file, request } = record;

    if (job.outcome) {
      const canFail =
        (job.outcome === JOB_OUTCOME.DONE || job.outcome === JOB_OUTCOME.STOPPED) &&
        request?.status !== PRINT_REQUEST_STATUS.PICKED_UP;
      return [
        ...(awaitsChoice(job, record) ? (['choose'] as const) : []),
        ...(canFail ? (['mark_failed'] as const) : []),
        ...(job.outcome !== JOB_OUTCOME.CANCELED && !file.deletedDate
          ? (['reprint'] as const)
          : []),
        ...(job.use.length > 0 ? (['correct_grams'] as const) : []),
      ];
    }

    if (isUnstarted(job)) {
      const isWaiting = job.farm?.runState === RUN_STATE.WAITING;
      return [
        ...(isWaiting && MOVABLE_STATUSES.includes(status) ? (['move', 'target'] as const) : []),
        job.manualHold ? 'release' : 'hold',
        'cancel',
      ];
    }
    if (status === PLATE_STATUS.BLOCKED) return ['retry', 'cancel'];
    if (job.farm?.runState === RUN_STATE.REVIEW) return ['cancel'];
    return job.printId && job.farm?.runState === RUN_STATE.PRINTING ? ['stop', 'mark_failed'] : [];
  }

  job(record: PlateRecord, job: JobRecord): FarmJobView {
    const { plate, file, request, filaments, jobs } = record;
    const { farm } = job;
    const status = this.status(job);
    const live = this.printers.find(({ print }) => print?.job_id === job.id);
    return {
      id: job.id,
      plateId: plate.id,
      plateName: plate.name,
      copyNumber: job.copyNumber,
      copies: plate.copies,
      owner: this.owner(record),
      status,
      hold: status === PLATE_STATUS.HELD ? (holdReason(job, request) ?? HOLD_REASON.MANUAL) : null,
      waiting: status === PLATE_STATUS.QUEUED ? this.waiting(record, job) : null,
      problem:
        status === PLATE_STATUS.BLOCKED || job.outcomeText
          ? { blockedReason: farm?.blockedReason ?? null, text: job.outcomeText ?? '' }
          : null,
      printerModel: file.printerModel,
      target: this.printerRef(farm?.targetPrinterId ?? null),
      printer: this.printerRef(job.printerId ?? farm?.printerId ?? null, job.printerName),
      printId: job.printId ?? live?.print?.id ?? null,
      percent: live?.progress?.percent ?? live?.print?.percent ?? job.percent,
      plannedSeconds: plate.plannedSeconds,
      filaments: filaments.map((filament) => this.filament(filament, job)),
      pictureUrl: pictureUrl(file, plate.plateIndex),
      fileDeleted: file.deletedDate !== null,
      isReprint: jobs.find((other) => other.copyNumber === job.copyNumber)?.id !== job.id,
      afterStop: job.outcome ? null : job.afterStop,
      outcome: job.outcome,
      outcomeActor: job.outcomeActor,
      startedDate: job.startedDate,
      endedDate: job.endedDate,
      actions: this.actions(record, job, status),
    };
  }

  plate(record: PlateRecord): PlateView {
    const { plate, file, request, filaments, jobs } = record;
    const status = plateStatus(jobs, this.live);
    const held = jobs.find((job) => this.status(job) === PLATE_STATUS.HELD);
    return {
      id: plate.id,
      plateIndex: plate.plateIndex,
      name: plate.name,
      printerModel: file.printerModel,
      copies: plate.copies,
      status,
      hold:
        status === PLATE_STATUS.HELD && held
          ? (holdReason(held, request) ?? HOLD_REASON.MANUAL)
          : null,
      brim: plate.brim,
      priced: isPriced(record),
      plannedSeconds: plate.plannedSeconds,
      filaments: filaments.map((filament) => this.filament(filament)),
      pictureUrl: pictureUrl(file, plate.plateIndex),
      fileDeleted: file.deletedDate !== null,
      sentBy: this.staff(plate.actorEmail),
      jobs: jobs.map((job) => this.job(record, job)).toReversed(),
    };
  }
}
