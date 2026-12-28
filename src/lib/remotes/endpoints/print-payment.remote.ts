import { command, form, query } from '$app/server';
import { additionalFeeDto, holdForPaymentDto } from '$lib/remotes/dtos/print-farm.dto';
import { createPaymentDto } from '$lib/remotes/dtos/print-payment.dto';
import { getPrintRequestById, getPrintRequests } from '$lib/remotes/endpoints/print-request.remote';
import { getRequestPlates } from '$lib/remotes/endpoints/print-queue.remote';
import { staffOnly } from '$lib/server/remote-utils';
import { printPaymentService } from '$lib/server/services/print-payment.service';
import * as v from 'valibot';

export const getPricingInfo = query(
  v.object({
    customerEmail: v.pipe(v.string(), v.email()),
    billingCode: v.optional(v.string()),
  }),
  staffOnly((dto) => printPaymentService.getPricingInfo(dto.customerEmail, dto.billingCode)),
);

export const upsertPaymentForm = form(
  createPaymentDto,
  staffOnly(async (dto) => {
    const response = await printPaymentService.upsertPayment(dto);

    await getPrintRequests().refresh();
    await getPrintRequestById(dto.requestId).refresh();

    return response;
  }),
);

async function refreshBill(requestId: string) {
  await getPrintRequests().refresh();
  await getPrintRequestById(requestId).refresh();
  await getRequestPlates(requestId).refresh();
}

/** Makes the quote or the bill of the plates, and sends the email. Also sends it again. */
export const sendPrintBill = command(
  v.string(),
  staffOnly(async (requestId) => {
    await printPaymentService.sendBill(requestId);
    await refreshBill(requestId);
  }),
);

export const setAdditionalFee = command(
  additionalFeeDto,
  staffOnly(async (dto) => {
    await printPaymentService.setAdditionalFee(dto);
    await refreshBill(dto.requestId);
  }),
);

export const setHoldForPayment = command(
  holdForPaymentDto,
  staffOnly(async (dto) => {
    await printPaymentService.setHoldForPayment(dto);
    await refreshBill(dto.requestId);
  }),
);
