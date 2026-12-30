import { command, query } from '$app/server';
import { staffOnly } from '$lib/server/remote-utils';
import { autoplateService } from '$lib/server/services/autoplate.service';
import * as v from 'valibot';

export const getAutoplateJob = query(
  v.string(),
  staffOnly((printRequestId: string) => autoplateService.getJob(printRequestId)),
);

export const cancelAutoplateJob = command(
  v.string(),
  staffOnly(async (printRequestId: string) => {
    await autoplateService.cancel(printRequestId);
    await getAutoplateJob(printRequestId).refresh();
  }),
);
