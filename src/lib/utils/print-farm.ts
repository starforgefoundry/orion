// Relative imports: the database schema and seed script load this file outside SvelteKit.
import type { EnumValue } from './enum.ts';

export const MILLIGRAMS_PER_GRAM = 1000;
const MILLIGRAMS_PER_KILOGRAM = 1_000_000;

export const PRICE_KIND = { SALE: 'sale', PURCHASE: 'purchase' } as const;
export type PriceKind = EnumValue<typeof PRICE_KIND>;

export const PRESET_KIND = {
  MACHINE: 'machine',
  FILAMENT: 'filament',
  PROCESS: 'process',
} as const;
export type PresetKind = EnumValue<typeof PRESET_KIND>;

export const JOB_OUTCOME = {
  DONE: 'done',
  FAILED: 'failed',
  STOPPED: 'stopped',
  CANCELED: 'canceled',
} as const;
export type JobOutcome = EnumValue<typeof JOB_OUTCOME>;

export const STOP_REASON = { STOPPED: 'stopped', FAILED: 'failed' } as const;
export type StopReason = EnumValue<typeof STOP_REASON>;

/** What happens to a copy after its print stops. */
export const AFTER_STOP = { AGAIN: 'again', HOLD: 'hold', CANCEL: 'cancel' } as const;
export type AfterStop = EnumValue<typeof AFTER_STOP>;

export const HOLD_REASON = { QUOTE: 'quote', PAYMENT: 'payment', MANUAL: 'manual' } as const;
export type HoldReason = EnumValue<typeof HOLD_REASON>;

export const PLATE_STATUS = {
  HELD: 'held',
  CHECK: 'check',
  BLOCKED: 'blocked',
  FAILED: 'failed',
  STOPPED: 'stopped',
  PREPARING: 'preparing',
  PRINTING: 'printing',
  PAUSED: 'paused',
  QUEUED: 'queued',
  ON_BED: 'on_bed',
  DONE: 'done',
  CANCELED: 'canceled',
} as const;
export type PlateStatus = EnumValue<typeof PLATE_STATUS>;

export const LEDGER_ACCOUNT = {
  REQUEST: 'request',
  WASTE: 'waste',
  STAFF: 'staff',
  ADJUSTMENT: 'adjustment',
} as const;
export type LedgerAccount = EnumValue<typeof LEDGER_ACCOUNT>;

/** Who or what decided the end of a job. The first three are `EndedBy` of OrionFarm. */
export const OUTCOME_SOURCE = {
  PRINTER: 'printer',
  COMMAND: 'command',
  ANSWER: 'answer',
  STAFF: 'staff',
} as const;
export type OutcomeSource = EnumValue<typeof OUTCOME_SOURCE>;

export const USE_SOURCE = {
  SLICER: 'slicer',
  PERCENT: 'percent',
  TIME: 'time',
  MANUAL: 'manual',
} as const;
export type UseSource = EnumValue<typeof USE_SOURCE>;

export const BUDGET_KIND = { LIMIT: 'limit', RESET: 'reset' } as const;
export type BudgetKind = EnumValue<typeof BUDGET_KIND>;

export const DEVICE_GRANT_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  DENIED: 'denied',
  CONSUMED: 'consumed',
} as const;
export type DeviceGrantStatus = EnumValue<typeof DEVICE_GRANT_STATUS>;

export const RUN_STATE = {
  WAITING: 'waiting',
  TRANSFERRING: 'transferring',
  STARTING: 'starting',
  PRINTING: 'printing',
  REVIEW: 'review',
  BLOCKED: 'blocked',
  ENDED: 'ended',
} as const;
export type RunState = EnumValue<typeof RUN_STATE>;

export const WAITING_REASON = {
  NO_FREE_PRINTER: 'no_free_printer',
  BED_NOT_CLEAR: 'bed_not_clear',
  NEEDS_MATERIAL: 'needs_material',
  PRINTER_OFFLINE: 'printer_offline',
  CHECK: 'check',
} as const;
export type WaitingReason = EnumValue<typeof WAITING_REASON>;

export const BLOCKED_REASON = { TRANSFER_FAILED: 'transfer_failed', REFUSED: 'refused' } as const;
export type BlockedReason = EnumValue<typeof BLOCKED_REASON>;

export const FARM_EVENT = {
  PRINT_STARTED: 'print.started',
  PRINT_ENDED: 'print.ended',
  JOB_BLOCKED: 'job.blocked',
  ERROR_RAISED: 'error.raised',
  PRINTER_CHECK: 'printer.check',
  PRINTER_CONNECTION: 'printer.connection',
  DISPATCH_CHANGED: 'dispatch.changed',
} as const;
export type FarmEventType = EnumValue<typeof FARM_EVENT>;

export type PrintOptions = {
  bedLeveling: boolean;
  flowCalibration: boolean;
  vibrationCalibration: boolean;
  timelapse: boolean;
};

/** One filament of a sliced plate, as the slicer wrote it. */
export type SlicedFilament = {
  filamentIndex: number;
  presetName: string;
  filamentType: string;
  colorHex: string;
  milligrams: number;
};

export type SlicedPlate = {
  plateIndex: number;
  name: string;
  seconds: number;
  brim: boolean;
  hasPicture: boolean;
  filaments: SlicedFilament[];
};

/** The cost of a weight in cents. A reverse row gives exactly the negative cost. */
export function filamentCents(milligrams: number, centsPerKg: number) {
  const cents = Math.round((Math.abs(milligrams) * centsPerKg) / MILLIGRAMS_PER_KILOGRAM);
  return milligrams < 0 ? -cents : cents;
}
