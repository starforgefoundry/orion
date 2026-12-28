import { command, query } from '$app/server';
import {
  adjustMaterialDto,
  historyDto,
  jobGramsDto,
  jobTargetDto,
  moveJobDto,
  printGramsDto,
  stopJobDto,
} from '$lib/remotes/dtos/print-farm.dto';
import { staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { printQueueService } from '$lib/server/services/print-queue.service';
import { requestPlatesService } from '$lib/server/services/request-plates.service';
import * as v from 'valibot';

const jobId = v.string();

export const getPlateQueue = query(staffOnly(() => printQueueService.getQueue()));

export const getPrintHistory = query(
  historyDto,
  staffOnly((dto) => printQueueService.getHistory(dto)),
);

export const getRequestPlates = query(
  v.string(),
  staffOnly((requestId) => requestPlatesService.getPlates(requestId)),
);

export const getRequestPlateSummaries = query(
  v.array(v.string()),
  staffOnly((requestIds) => requestPlatesService.getSummaries(requestIds)),
);

/** An action on a plate. The page refreshes the other lists that it shows. */
function plateAction<Input, Output>(action: (input: Input, actor: string) => Promise<Output>) {
  return staffOnly(async (input: Input) => {
    const response = await action(input, verifyAuth().email);
    await getPlateQueue().refresh();
    return response;
  });
}

export const moveJob = command(
  moveJobDto,
  plateAction((dto) => printQueueService.moveJob(dto)),
);

export const setJobTarget = command(
  jobTargetDto,
  plateAction((dto) => printQueueService.setTarget(dto)),
);

export const holdJob = command(
  jobId,
  plateAction((id) => printQueueService.setHold(id, true)),
);

export const releaseJob = command(
  jobId,
  plateAction((id) => printQueueService.setHold(id, false)),
);

export const cancelJob = command(
  jobId,
  plateAction((id, actor) => printQueueService.cancelJob(id, actor)),
);

export const cancelPlate = command(
  v.string(),
  plateAction((plateId, actor) => printQueueService.cancelPlate(plateId, actor)),
);

export const retryJob = command(
  jobId,
  plateAction((id, actor) => printQueueService.retryJob(id, actor)),
);

export const stopJob = command(
  stopJobDto,
  plateAction((dto, actor) => printQueueService.stopJob(dto, actor)),
);

export const markJobFailed = command(
  jobId,
  plateAction((id, actor) => printQueueService.markFailed(id, actor)),
);

export const chooseAfterStop = command(
  stopJobDto,
  plateAction((dto) => printQueueService.chooseAfterStop(dto)),
);

export const reprintJob = command(
  jobId,
  plateAction((id) => printQueueService.reprint(id)),
);

export const correctJobGrams = command(
  jobGramsDto,
  plateAction((dto, actor) => printQueueService.correctGrams(dto, actor)),
);

export const setPrintGrams = command(
  printGramsDto,
  plateAction((dto, actor) => printQueueService.setPrintGrams(dto, actor)),
);

export const adjustMaterial = command(
  adjustMaterialDto,
  staffOnly((dto) => printQueueService.adjustMaterial(dto, verifyAuth().email)),
);
