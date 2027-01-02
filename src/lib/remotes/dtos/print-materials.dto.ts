import * as v from 'valibot';
import { TAG_ID_LENGTH } from '$lib/utils/print-materials';

const tagIdDto = v.nullable(
  v.pipe(
    v.string(),
    v.trim(),
    v.toUpperCase(),
    v.length(TAG_ID_LENGTH, `Tag IDs are exactly ${TAG_ID_LENGTH} characters`),
  ),
);

/** A color of a product. The server looks up its filament id. */
export const materialFilamentDto = v.object({
  vendor: v.string(),
  materialType: v.string(),
  colorName: v.pipe(v.string(), v.trim(), v.minLength(1)),
  colorHex: v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/i), v.toUpperCase()),
});
export type MaterialFilamentDto = v.InferOutput<typeof materialFilamentDto>;

export const createPrintMaterialDto = v.object({
  available: v.optional(v.boolean(), true),
  tagId: tagIdDto,
  filament: materialFilamentDto,
});
export type CreatePrintMaterialDto = v.InferOutput<typeof createPrintMaterialDto>;

export const updatePrintMaterialDto = v.object({
  id: v.string(),
  available: v.optional(v.boolean()),
  archived: v.optional(v.boolean()),
  tagId: v.optional(tagIdDto),
  filament: v.optional(materialFilamentDto),
});
export type UpdatePrintMaterialDto = v.InferOutput<typeof updatePrintMaterialDto>;

export const materialTypeOrderDto = v.object({
  types: v.array(v.string()),
});
export type MaterialTypeOrderDto = v.InferOutput<typeof materialTypeOrderDto>;

export const updateAMSDto = v.object({
  printer_id: v.string(),
  filaments: v.array(v.string()),
});
