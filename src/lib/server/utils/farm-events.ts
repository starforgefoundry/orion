import { enumValues } from '$lib/utils/enum';
import { BLOCKED_REASON, FARM_EVENT, USE_SOURCE } from '$lib/utils/print-farm';
import { DateTime } from 'luxon';
import * as v from 'valibot';

// The payloads are in farm-events.md of the OrionFarm contracts. Unknown fields are ignored.

const time = v.pipe(
  v.string(),
  v.isoTimestamp(),
  v.transform((value) => DateTime.fromISO(value, { zone: 'utc' })),
);
const optionalText = v.optional(v.string(), '');
const printer = {
  printer_id: v.string(),
  printer_name: v.string(),
  printer_mode: v.picklist(['observe', 'control', 'maintenance']),
};

const farmEvent = v.variant('type', [
  v.object({
    type: v.literal(FARM_EVENT.PRINT_STARTED),
    ...printer,
    print_id: v.string(),
    job_id: v.optional(v.string()),
    name: v.string(),
    started_at: time,
  }),
  v.object({
    type: v.literal(FARM_EVENT.PRINT_ENDED),
    ...printer,
    print_id: v.string(),
    job_id: v.optional(v.string()),
    name: v.string(),
    outcome: v.picklist(['finished', 'failed', 'cancelled']),
    ended_by: v.picklist(['printer', 'command', 'answer']),
    ended_actor: v.optional(v.string()),
    error_code: optionalText,
    error_text: optionalText,
    started_at: time,
    ended_at: time,
    percent: v.number(),
    use: v.array(
      v.object({
        filament_index: v.number(),
        material_ref: v.string(),
        milligrams: v.pipe(v.number(), v.integer(), v.minValue(0)),
        source: v.picklist(enumValues(USE_SOURCE)),
      }),
    ),
  }),
  v.object({
    type: v.literal(FARM_EVENT.JOB_BLOCKED),
    ...printer,
    job_id: v.string(),
    reason: v.picklist(enumValues(BLOCKED_REASON)),
    detail: optionalText,
  }),
  v.object({
    type: v.literal(FARM_EVENT.ERROR_RAISED),
    ...printer,
    code: v.string(),
    level: v.picklist(['stop', 'info']),
    text: v.string(),
  }),
  v.object({
    type: v.literal(FARM_EVENT.PRINTER_CHECK),
    ...printer,
    reason: v.picklist(['start_unknown', 'print_unknown', 'print_found', 'start_up']),
  }),
  v.object({
    type: v.literal(FARM_EVENT.PRINTER_CONNECTION),
    ...printer,
    state: v.picklist(['offline', 'online']),
  }),
  v.object({
    type: v.literal(FARM_EVENT.DISPATCH_CHANGED),
    on: v.boolean(),
    actor: v.string(),
    note: optionalText,
  }),
]);

export type FarmEvent = v.InferOutput<typeof farmEvent>;
export type FarmEventOf<Type extends FarmEvent['type']> = Extract<FarmEvent, { type: Type }>;

export function parseFarmEvent(row: { type: string; payload: Record<string, unknown> }): FarmEvent {
  return v.parse(farmEvent, { ...row.payload, type: row.type });
}
