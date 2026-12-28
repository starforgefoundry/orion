import type { InferSelectModel } from 'drizzle-orm';
import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { enumValues } from '../../utils/enum';
import { BLOCKED_REASON, FARM_EVENT, RUN_STATE, WAITING_REASON } from '../../utils/print-farm';
import { luxonTimestamp } from './custom/luxon';

// OrionFarm owns and migrates this schema. `drizzle.config.ts` must not read this file.
const farm = pgSchema('farm');

export type FarmJobMaterial = {
  filament_index: number;
  material_ref: string;
  milligrams: number;
};

const wantedColumns = () => ({
  id: uuid('id').primaryKey(),
  filePath: text('file_path').notNull(),
  fileSha256: text('file_sha256').notNull(),
  plateIndex: integer('plate_index').notNull(),
  name: text('name').notNull(),
  printerModel: text('printer_model').notNull(),
  targetPrinterId: text('target_printer_id'),
  materials: jsonb('materials').$type<FarmJobMaterial[]>().notNull(),
  plannedSeconds: integer('planned_seconds').notNull(),
  bedLeveling: boolean('bed_leveling').notNull(),
  flowCalibration: boolean('flow_calibration').notNull(),
  vibrationCalibration: boolean('vibration_calibration').notNull(),
  timelapse: boolean('timelapse').notNull(),
  position: integer('position').notNull(),
  hold: boolean('hold').notNull(),
  cancelled: boolean('cancelled').notNull(),
});

// For inserts: Drizzle names every column of a table, and Orion may name only these.
export const wantedFarmJob = farm.table('job', wantedColumns());

export type WantedFarmJob = InferSelectModel<typeof wantedFarmJob>;

export const farmJob = farm.table('job', {
  ...wantedColumns(),
  // Only OrionFarm writes these.
  runState: text('run_state', { enum: enumValues(RUN_STATE) }).notNull(),
  printerId: text('printer_id'),
  waitingReason: text('waiting_reason', { enum: enumValues(WAITING_REASON) }),
  blockedReason: text('blocked_reason', { enum: enumValues(BLOCKED_REASON) }),
  createdAt: luxonTimestamp('created_at').notNull(),
  changedAt: luxonTimestamp('changed_at').notNull(),
});

export type FarmJob = InferSelectModel<typeof farmJob>;

export const farmOutbox = farm.table('outbox', {
  id: bigint('id', { mode: 'number' }).primaryKey(),
  createdAt: luxonTimestamp('created_at').notNull(),
  type: text('type', { enum: enumValues(FARM_EVENT) }).notNull(),
  jobId: uuid('job_id'),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  doneAt: luxonTimestamp('done_at'),
  failures: timestamp('failures', { withTimezone: true, mode: 'string' }).array().notNull(),
  lastError: text('last_error').notNull(),
});

export type FarmOutboxRow = InferSelectModel<typeof farmOutbox>;
