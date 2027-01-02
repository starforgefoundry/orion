import { enumValues } from '$lib/utils/enum';
import { PRESET_KIND } from '$lib/utils/print-farm';
import * as v from 'valibot';

// The names are those of `contracts/plugin-api.yaml`.

const uuid = v.pipe(v.string(), v.uuid());
const text = v.pipe(v.string(), v.trim(), v.minLength(1));
const wholeNumber = v.pipe(v.number(), v.integer(), v.minValue(0));
const positiveNumber = v.pipe(v.number(), v.integer(), v.minValue(1));
const MAX_COPIES = 200;
const MAX_DEVICE_NAME_LENGTH = 100;

export const deviceAuthorizationDto = v.object({
  device_name: v.pipe(text, v.maxLength(MAX_DEVICE_NAME_LENGTH)),
});
export const deviceTokenDto = v.object({ device_code: text });

const plateSelection = v.object({
  plate_index: positiveNumber,
  copies: v.pipe(positiveNumber, v.maxValue(MAX_COPIES)),
  materials: v.array(v.object({ filament_index: wholeNumber, material_id: text })),
});
export type PlateSelectionDto = v.InferOutput<typeof plateSelection>;

const plates = v.pipe(
  v.array(plateSelection),
  v.minLength(1),
  v.check(
    (items) => new Set(items.map((item) => item.plate_index)).size === items.length,
    'A plate is in the list two times.',
  ),
);

export const pricePreviewDto = v.object({
  request_id: v.optional(uuid),
  upload_id: uuid,
  plates,
});
export type PricePreviewDto = v.InferOutput<typeof pricePreviewDto>;

export const submissionDto = v.pipe(
  v.object({
    submission_id: uuid,
    request_id: v.optional(uuid),
    upload_id: uuid,
    quote_version: v.optional(wholeNumber),
    plates,
    target_printer_id: v.optional(text),
    hold_for_payment: v.optional(v.boolean()),
    send_quote: v.optional(v.boolean(), false),
    options: v.object({
      bed_leveling: v.optional(v.boolean(), true),
      flow_calibration: v.optional(v.boolean(), false),
      vibration_calibration: v.optional(v.boolean(), false),
      timelapse: v.optional(v.boolean(), false),
    }),
  }),
  v.check(
    (dto) => dto.request_id === undefined || dto.quote_version !== undefined,
    'quote_version is necessary for a request.',
  ),
);
export type SubmissionDto = v.InferOutput<typeof submissionDto>;

export const publishPresetDto = v.pipe(
  v.object({
    kind: v.picklist(enumValues(PRESET_KIND)),
    printer_model: text,
    product_id: v.optional(text),
    inherits: text,
    settings: v.record(v.string(), v.unknown()),
    confirm_brim: v.optional(v.boolean(), false),
  }),
  v.check(
    (dto) => dto.kind !== PRESET_KIND.FILAMENT || dto.product_id !== undefined,
    'product_id is necessary for a filament preset.',
  ),
);
export type PublishPresetDto = v.InferOutput<typeof publishPresetDto>;

export const projectFileDto = v.object({ printer_model: text, name: text });
export type ProjectFileDto = v.InferOutput<typeof projectFileDto>;

export const uploadDto = v.object({ filename: text });
