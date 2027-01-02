import type { PaymentStatus, BillingDiscount, BillingLineItem } from '$lib/utils/billing';
import { enumValues } from '$lib/utils/enum';
import {
  AFTER_STOP,
  type AfterStop,
  type BlockedReason,
  type BudgetKind,
  type HoldReason,
  type JobOutcome,
  type PlateStatus,
  type PresetKind,
  type PriceKind,
  type UseSource,
  type WaitingReason,
  PRICE_KIND,
} from '$lib/utils/print-farm';
import type { components } from '$lib/server/farm/farm-api';
import { DateTime } from 'luxon';
import * as v from 'valibot';

type Farm = components['schemas'];

// ---- Inputs ----

const id = v.pipe(v.string(), v.minLength(1));
const cents = v.pipe(v.number(), v.integer(), v.minValue(0));
const text = v.pipe(v.string(), v.trim(), v.minLength(1));
const milligrams = v.pipe(v.number(), v.integer(), v.minValue(0));
const filamentUse = v.object({
  filamentIndex: v.pipe(v.number(), v.integer(), v.minValue(0)),
  milligrams,
});

const STAFF_COMMANDS = ['pause', 'resume', 'refresh'] as const;
const CHECK_REASONS = ['start_unknown', 'print_unknown', 'print_found', 'start_up'] as const;
const CHECK_ANSWERS = [
  'did_not_start',
  'printed',
  'failed',
  'stopped',
  'stop',
  'keep',
  'checked',
] as const;

export const printerCommandDto = v.object({
  printerId: id,
  type: v.picklist(STAFF_COMMANDS),
  /** Necessary for `pause` and `resume`: the print that the page shows. */
  printId: v.optional(id),
});
export type PrinterCommandDto = v.InferOutput<typeof printerCommandDto>;

/** Stops a print that has no job. A print with a job uses `stopJobDto`. */
export const stopPrintDto = v.object({ printerId: id, printId: id });
export type StopPrintDto = v.InferOutput<typeof stopPrintDto>;

export const errorActionDto = v.object({
  printerId: id,
  errorId: id,
  action: id,
  printId: v.optional(id),
});
export type ErrorActionDto = v.InferOutput<typeof errorActionDto>;

export const bedDto = v.object({ printerId: id, rev: v.pipe(v.number(), v.integer()) });
export type BedDto = v.InferOutput<typeof bedDto>;

export const checkAnswerDto = v.object({
  printerId: id,
  check: v.picklist(CHECK_REASONS),
  answer: v.picklist(CHECK_ANSWERS),
  /** Corrected weights. Only for `print_unknown` with `failed` or `stopped`. */
  use: v.optional(v.array(filamentUse)),
});
export type CheckAnswerDto = v.InferOutput<typeof checkAnswerDto>;

export const maintenanceDto = v.object({
  printerId: id,
  on: v.boolean(),
  note: v.optional(v.pipe(v.string(), v.trim()), ''),
});
export type MaintenanceDto = v.InferOutput<typeof maintenanceDto>;

export const assignSlotDto = v.object({
  printerId: id,
  slot: v.pipe(v.number(), v.integer(), v.minValue(0)),
  materialId: id,
});
export type AssignSlotDto = v.InferOutput<typeof assignSlotDto>;

export const moveJobDto = v.object({
  jobId: id,
  /** The job before it in the queue. `null` puts the job at the front. */
  afterJobId: v.nullable(id),
});
export type MoveJobDto = v.InferOutput<typeof moveJobDto>;

export const jobTargetDto = v.object({ jobId: id, printerId: v.nullable(id) });
export type JobTargetDto = v.InferOutput<typeof jobTargetDto>;

export const stopJobDto = v.object({ jobId: id, choice: v.picklist(enumValues(AFTER_STOP)) });
export type StopJobDto = v.InferOutput<typeof stopJobDto>;

export const jobGramsDto = v.object({
  jobId: id,
  use: v.pipe(v.array(filamentUse), v.minLength(1)),
  reason: text,
});
export type JobGramsDto = v.InferOutput<typeof jobGramsDto>;

export const printGramsDto = v.object({ printId: id, materialId: id, milligrams });
export type PrintGramsDto = v.InferOutput<typeof printGramsDto>;

export const adjustMaterialDto = v.object({
  materialId: id,
  /** Signed: a negative weight puts filament back. */
  milligrams: v.pipe(v.number(), v.integer()),
  reason: text,
});
export type AdjustMaterialDto = v.InferOutput<typeof adjustMaterialDto>;

export const historyDto = v.object({
  /** The `endedDate` of the last row of the page before. */
  before: v.optional(v.custom<DateTime>(DateTime.isDateTime)),
  printerId: v.optional(id),
});
export type HistoryDto = v.InferOutput<typeof historyDto>;

export const additionalFeeDto = v.object({ requestId: id, cents });
export type AdditionalFeeDto = v.InferOutput<typeof additionalFeeDto>;

export const holdForPaymentDto = v.object({ requestId: id, on: v.boolean() });
export type HoldForPaymentDto = v.InferOutput<typeof holdForPaymentDto>;

export const createProductDto = v.object({
  vendor: text,
  materialType: text,
  /** The filament type of the slicer, e.g. `PLA`. */
  baseType: v.pipe(text, v.toUpperCase()),
  saleCentsPerKg: cents,
  purchaseCentsPerKg: cents,
});
export type CreateProductDto = v.InferOutput<typeof createProductDto>;

export const archiveProductDto = v.object({ productId: id, archived: v.boolean() });
export type ArchiveProductDto = v.InferOutput<typeof archiveProductDto>;

export const setPriceDto = v.object({
  productId: id,
  kind: v.picklist(enumValues(PRICE_KIND)),
  centsPerKg: cents,
});
export type SetPriceDto = v.InferOutput<typeof setPriceDto>;

export const budgetLimitDto = v.object({
  staffEmail: id,
  /** `null`: no limit. */
  limitCents: v.nullable(cents),
  note: v.optional(v.pipe(v.string(), v.trim()), ''),
});
export type BudgetLimitDto = v.InferOutput<typeof budgetLimitDto>;

export const budgetResetDto = v.object({
  staffEmail: id,
  note: v.optional(v.pipe(v.string(), v.trim()), ''),
});
export type BudgetResetDto = v.InferOutput<typeof budgetResetDto>;

export const PRINTER_MODELS = ['P1S', 'H2S'] as const satisfies Farm['PrinterModel'][];

const printerConnection = { name: text, host: text, serial: text };
export const addPrinterDto = v.object({
  ...printerConnection,
  model: v.picklist(PRINTER_MODELS),
  accessCode: text,
});
export type AddPrinterDto = v.InferOutput<typeof addPrinterDto>;

export const changePrinterDto = v.object({
  ...printerConnection,
  id,
  /** Empty: the present access code stays. */
  accessCode: v.pipe(v.string(), v.trim()),
});
export type ChangePrinterDto = v.InferOutput<typeof changePrinterDto>;

export const bindButtonDto = v.object({ buttonId: id, printerId: v.nullable(id) });
export type BindButtonDto = v.InferOutput<typeof bindButtonDto>;

export const deviceCodeDto = v.object({ code: text });
export type DeviceCodeDto = v.InferOutput<typeof deviceCodeDto>;

export const answerDeviceDto = v.object({ code: text, approve: v.boolean() });
export type AnswerDeviceDto = v.InferOutput<typeof answerDeviceDto>;

// ---- Outputs: farm ----

export type StaffMember = { email: string; name: string };

export type FarmMaterial = {
  id: string;
  productId: string;
  vendor: string;
  materialType: string;
  colorName: string;
  colorHex: string;
};

export type PrinterRef = { id: string; name: string };

export type JobOwner =
  | { kind: 'request'; requestId: string; projectName: string; customerName: string }
  | { kind: 'staff'; staff: StaffMember; overBudgetCents: number };

export type JobFilament = {
  filamentIndex: number;
  material: FarmMaterial;
  /** The grams of the slicer for one copy. */
  milligrams: number;
  /** Empty when the sliced file named the material. */
  selectedBy: StaffMember | null;
  /** The measured use, after the print. */
  used: { milligrams: number; source: UseSource } | null;
};

/** The buttons that a job permits now. The server checks each action again. */
export type JobAction =
  | 'move'
  | 'target'
  | 'hold'
  | 'release'
  | 'cancel'
  | 'retry'
  | 'stop'
  | 'mark_failed'
  /** "Send again", "Hold" or "Cancel plate" for a print that stopped with no choice. */
  | 'choose'
  | 'reprint'
  | 'correct_grams';

/** One copy of one plate. */
export type FarmJobView = {
  id: string;
  plateId: string;
  plateName: string;
  copyNumber: number;
  copies: number;
  owner: JobOwner;
  status: PlateStatus;
  /** Only with the status `held`. */
  hold: HoldReason | null;
  /** Why a queued plate does not start. `missing`: what the best printer for it does not have. */
  waiting: { reason: WaitingReason; missing: FarmMaterial[] } | null;
  /** Why the plate failed or cannot start. */
  problem: { blockedReason: BlockedReason | null; text: string } | null;
  printerModel: string;
  /** `null`: each printer of the model. */
  target: PrinterRef | null;
  printer: PrinterRef | null;
  printId: string | null;
  percent: number | null;
  plannedSeconds: number;
  filaments: JobFilament[];
  pictureUrl: string | null;
  fileDeleted: boolean;
  isReprint: boolean;
  /** The stored choice of a stop that did not end yet. */
  afterStop: AfterStop | null;
  outcome: JobOutcome | null;
  outcomeActor: string | null;
  startedDate: DateTime | null;
  endedDate: DateTime | null;
  actions: JobAction[];
};

export type PlateQueue = {
  active: FarmJobView[];
  /** In the order of the queue. */
  queued: FarmJobView[];
  held: FarmJobView[];
};

/** A print that has no job in Orion, for example a print from the printer screen. */
export type UnownedPrint = {
  printId: string;
  name: string;
  printer: PrinterRef;
  outcome: 'done' | 'failed' | 'stopped';
  startedDate: DateTime;
  endedDate: DateTime;
  /** Empty: staff did not type the grams yet. */
  used: { material: FarmMaterial; milligrams: number }[];
};

export type PrintHistory = {
  rows: ({ kind: 'job'; job: FarmJobView } | { kind: 'print'; print: UnownedPrint })[];
  hasMore: boolean;
};

export const PRINTER_STATUS = {
  OFFLINE: 'offline',
  STALE: 'stale',
  CHECK: 'check',
  ERROR: 'error',
  MAINTENANCE: 'maintenance',
  PAUSED: 'paused',
  PRINTING: 'printing',
  PREPARING: 'preparing',
  ON_BED: 'on_bed',
  CLEAR_BED: 'clear_bed',
  IDLE: 'idle',
} as const;
export type PrinterStatus = (typeof PRINTER_STATUS)[keyof typeof PRINTER_STATUS];

export type PrinterSlotView = {
  slot: number;
  /** 0 for the first AMS. 255 is the external spool. */
  amsId: number;
  trayId: number;
  state: Farm['SlotState'];
  material: FarmMaterial | null;
  reported: { type: string; colorHex: string } | null;
  settingWritten: boolean;
};

export type PrinterView = {
  id: string;
  name: string;
  model: string;
  status: PrinterStatus;
  mode: Farm['PrinterMode'];
  modeActor: string;
  modeNote: string;
  modeDate: DateTime;
  /** Maintenance mode is on, and a farm print continues. */
  maintenanceAfterPrint: boolean;
  lastReportDate: DateTime | null;
  /** The open print. `job` is empty for a print that is not ours. */
  print: {
    id: string;
    name: string;
    job: FarmJobView | null;
    percent: number;
    layer: number | null;
    totalLayers: number | null;
    remainingSeconds: number | null;
    stage: string;
    startedDate: DateTime;
  } | null;
  /** The upload of the next plate. */
  transfer: { job: FarmJobView | null; percent: number } | null;
  bed: {
    state: Farm['BedState'];
    rev: number;
    changedDate: DateTime;
    actor: string;
    clearSecondsLeft: number | null;
    nextJob: FarmJobView | null;
    /** The print that is on the bed. */
    lastPrint: { name: string; job: FarmJobView | null; endedDate: DateTime | null } | null;
  };
  checks: {
    reason: Farm['CheckReason'];
    raisedDate: DateTime;
    job: FarmJobView | null;
    /** The answers that OrionFarm accepts now. */
    answers: Farm['CheckAnswer'][];
    /** The printed grams, which staff can correct in `print_unknown`. */
    use: { filamentIndex: number; milligrams: number }[];
  }[];
  errors: {
    id: string;
    code: string;
    level: Farm['ErrorLevel'];
    state: Farm['ErrorState'];
    text: string;
    raisedDate: DateTime;
    actions: Farm['ErrorAction'][];
  }[];
  slots: PrinterSlotView[];
};

export type FarmView = {
  /** `false`: "farm offline". `printers` is then empty. */
  online: boolean;
  dispatch: {
    on: boolean;
    reason: Farm['DispatchReason'];
    actor: string;
    note: string;
    changedDate: DateTime;
  } | null;
  printers: PrinterView[];
};

export type PrinterConnection = Farm['PrinterConnection'];

export type CommandResult = { result: Farm['CommandResult']; detail: string };

export type CameraTicket = { kind: Farm['StreamKind']; url: string; expiresDate: DateTime };

/** A farm event that Orion did not apply. "Apply again" tries it again. */
export type FailedResult = {
  outboxId: number;
  type: string;
  printerName: string;
  jobName: string;
  error: string;
  createdDate: DateTime;
};

// ---- Outputs: print request ----

export type PlateView = {
  id: string;
  plateIndex: number;
  name: string;
  printerModel: string;
  copies: number;
  status: PlateStatus;
  hold: HoldReason | null;
  brim: boolean;
  /** `false`: staff sent the plate after the payment, and it has no price. */
  priced: boolean;
  plannedSeconds: number;
  filaments: JobFilament[];
  pictureUrl: string | null;
  fileDeleted: boolean;
  sentBy: StaffMember;
  /** All jobs, the newest first. */
  jobs: FarmJobView[];
};

export type ProjectFileView = {
  id: string;
  printerModel: string;
  name: string;
  version: number;
  /** `null` for a file that no staff member uploaded. */
  uploadedBy: StaffMember | null;
  uploadedDate: DateTime;
  /** A signed path that works without a sign-in. `null` after the file is deleted. */
  url: string | null;
};

export type RequestBill = {
  lines: BillingLineItem[];
  discounts: BillingDiscount[];
  additionalFeeCents: number;
  totalCents: number;
};

export type FilamentCostGroup = 'plates' | 'failed' | 'stopped';

/** For staff only. The customer data has no cost. */
export type FilamentCost = {
  totalCents: number;
  lines: {
    group: FilamentCostGroup;
    material: FarmMaterial;
    milligrams: number;
    cents: number;
  }[];
};

export type PrintRequestPlates = {
  requestId: string;
  plates: PlateView[];
  projectFiles: ProjectFileView[];
  /** `null` for a request with no plates: staff type the cost as before. */
  bill: RequestBill | null;
  /** 0 before the first quote or bill. */
  quoteVersion: number;
  paymentStatus: PaymentStatus | null;
  additionalFeeCents: number;
  /** `false` after the payment. */
  feeEditable: boolean;
  holdForPayment: boolean;
  /** `true`: "Send" makes the first quote or bill. */
  billSent: boolean;
  filamentCost: FilamentCost;
};

/** The plates of one card on the request board. */
export type RequestPlateSummary = {
  total: number;
  statuses: { status: PlateStatus; count: number }[];
};

// ---- Outputs: materials, budgets, settings ----

export type ProductPrice = {
  id: string;
  kind: PriceKind;
  centsPerKg: number;
  createdDate: DateTime;
  actor: StaffMember;
};

export type ProductView = {
  id: string;
  vendor: string;
  materialType: string;
  baseType: string;
  archived: boolean;
  /** `null`: no price yet, and the product cannot be printed. */
  saleCentsPerKg: number | null;
  purchaseCentsPerKg: number | null;
  /** The newest first. */
  prices: ProductPrice[];
};

export type BudgetPrint = {
  job: FarmJobView;
  cents: number;
  /** The print has no end yet, and `cents` is the estimate. */
  reserved: boolean;
  /** Set when a staff member marked the print failed. The space then pays. */
  failedBy: StaffMember | null;
};

export type BudgetView = {
  staff: StaffMember;
  /** `null`: no limit. */
  limitCents: number | null;
  usedCents: number;
  reservedCents: number;
  /** Can be below zero. `null` with no limit. */
  remainderCents: number | null;
  /** The newest first. */
  changes: {
    id: string;
    kind: BudgetKind;
    limitCents: number | null;
    note: string;
    actor: StaffMember;
    createdDate: DateTime;
  }[];
  /** The prints after the last reset, the newest first. */
  prints: BudgetPrint[];
  earlierPrints: BudgetPrint[];
};

export type ProfileView = {
  id: string;
  kind: PresetKind;
  name: string;
  printerModel: string;
  material: FarmMaterial | null;
  updatedDate: DateTime;
  updatedBy: StaffMember;
};

export type FarmButton = {
  id: string;
  printer: PrinterRef | null;
  lastContactDate: DateTime | null;
  /** The button called OrionFarm in the last seconds. */
  live: boolean;
};

/** The token is shown one time. */
export type FarmButtonToken = { id: string; token: string };

export type PluginToken = {
  id: string;
  staff: StaffMember;
  deviceName: string;
  createdDate: DateTime;
  lastUsedDate: DateTime;
};

export type DeviceRequest = { deviceName: string; createdDate: DateTime };
