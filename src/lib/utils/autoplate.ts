// Relative imports: the database schema loads this file outside SvelteKit.
import type { EnumValue } from './enum.ts';

export const AUTOPLATE_STATUS = {
  WORKING: 'working',
  READY: 'ready',
  CHECK: 'check',
  FAILED: 'failed',
  CANCELED: 'canceled',
} as const;
export type AutoplateStatus = EnumValue<typeof AUTOPLATE_STATUS>;

export const AUTOPLATE_STATUS_LABELS: Record<AutoplateStatus, string> = {
  working: 'Working',
  ready: 'Ready',
  check: 'Check',
  failed: 'Failed',
  canceled: 'Canceled',
};

/** How far a working job is. */
export const AUTOPLATE_STAGE = {
  SENDING: 'sending',
  QUEUED: 'queued',
  PLATING: 'plating',
} as const;
export type AutoplateStage = EnumValue<typeof AUTOPLATE_STAGE>;

export const AUTOPLATE_STAGE_LABELS: Record<AutoplateStage, string> = {
  sending: 'Send files',
  queued: 'Wait in queue',
  plating: 'Prepare plates',
};

export type AutoplatePlate = {
  number: number;
  pictureKey: string;
  filament: string;
  colorHex: string;
  partCount: number;
};

export type AutoplateProject = {
  /** The printer, with a number when one printer needs more than one project, such as P1S-2. */
  name: string;
  fileKey: string;
  plates: AutoplatePlate[];
};
