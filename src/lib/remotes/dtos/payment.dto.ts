import * as v from 'valibot';

export const payPaymentDto = v.object({
  id: v.string(),
  /** The version of the price that the page showed. */
  quoteVersion: v.pipe(v.number(), v.integer()),
  sourceId: v.pipe(v.string(), v.minLength(1)),
});

export type PayPaymentDto = v.InferInput<typeof payPaymentDto>;
