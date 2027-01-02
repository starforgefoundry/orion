import { pageFields } from '$lib/remotes/dtos/pagination.dto';
import type { Payment, PrintMaterial, PrintRequest, PrintRequestFile } from '$lib/server/db/schema';
import { enumValues } from '$lib/utils/enum';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import * as v from 'valibot';

export const printRequestFileDto = v.object({
  file: v.file(),
  filename: v.string(),
  quantity: v.pipe(v.number(), v.integer(), v.minValue(1)),
  /** Empty when the part uses the project's material. */
  material: v.optional(v.string(), ''),
});

export type PrintRequestFileDto = v.InferInput<typeof printRequestFileDto>;

export const submitPrintRequestDto = v.object({
  customer: v.object({
    name: v.string(),
    email: v.pipe(v.string(), v.email()),
  }),
  projectName: v.string(),
  specialRequests: v.optional(v.string(), ''),
  isQuote: v.optional(v.boolean(), false),
  material: v.string(),
  billingCode: v.optional(v.string(), ''),
  files: v.array(printRequestFileDto),
});

export type SubmitPrintRequestDto = v.InferInput<typeof submitPrintRequestDto>;

export const updatePrintRequestDto = v.object({
  customerName: v.optional(v.string()),
  email: v.optional(v.pipe(v.string(), v.email())),
  projectName: v.optional(v.string()),
  specialRequests: v.optional(v.string()),
  isQuote: v.optional(v.boolean()),
  material: v.optional(v.string()),
  billingCode: v.optional(v.string()),
  buildplateCount: v.optional(v.number()),
  materialCost: v.optional(v.number()),
});

export type UpdatePrintRequestDto = v.InferInput<typeof updatePrintRequestDto>;

export const updatePrintRequestDiscountDto = v.object({
  billingCode: v.optional(v.string(), ''),
});

export type UpdatePrintRequestDiscountDto = v.InferInput<typeof updatePrintRequestDiscountDto>;

export const updatePrintRequestStatusDto = v.object({
  status: v.picklist(enumValues(PRINT_REQUEST_STATUS)),
  /** Staff confirmed `done` for a request that has plates with no good print. */
  confirmUnfinished: v.optional(v.boolean(), false),
});

export type UpdatePrintRequestStatusDto = v.InferInput<typeof updatePrintRequestStatusDto>;

export const respondToQuoteDto = v.object({
  id: v.string(),
  approve: v.boolean(),
  /** The version of the price that the page showed. */
  quoteVersion: v.pipe(v.number(), v.integer()),
  sourceId: v.optional(v.pipe(v.string(), v.minLength(1))),
});

export type RespondToQuoteDto = v.InferInput<typeof respondToQuoteDto>;

export const updatePartQuantityDto = v.object({
  partId: v.string(),
  quantity: v.number(),
});

export type UpdatePartQuantityDto = v.InferInput<typeof updatePartQuantityDto>;

export const MAX_COMMENT_ATTACHMENTS = 5;

export const addPrintRequestCommentDto = v.pipe(
  v.object({
    printRequestId: v.string(),
    body: v.pipe(v.string(), v.trim()),
    attachments: v.optional(
      v.pipe(
        v.array(v.file()),
        v.maxLength(
          MAX_COMMENT_ATTACHMENTS,
          `Attach at most ${MAX_COMMENT_ATTACHMENTS} files per comment.`,
        ),
      ),
      [],
    ),
  }),
  v.forward(
    v.check(
      (comment) => comment.body.length > 0 || comment.attachments.length > 0,
      'Write a comment or attach a file before posting.',
    ),
    ['body'],
  ),
);

export type AddPrintRequestCommentDto = v.InferInput<typeof addPrintRequestCommentDto>;

export const searchPrintRequestsDto = v.object({
  query: v.string(),
  ...pageFields(),
});

export type SearchPrintRequestsDto = v.InferOutput<typeof searchPrintRequestsDto>;

export type PrintRequestFileDetail = PrintRequestFile & { material: PrintMaterial | null };

export type PrintRequestDto = Omit<PrintRequest, 'material'> & {
  payment: Payment | null;
  material: PrintMaterial;
  files: PrintRequestFileDetail[];
};
