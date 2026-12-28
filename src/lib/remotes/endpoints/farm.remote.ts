import { command, query } from '$app/server';
import {
  assignSlotDto,
  bedDto,
  checkAnswerDto,
  errorActionDto,
  maintenanceDto,
  printerCommandDto,
  stopPrintDto,
} from '$lib/remotes/dtos/print-farm.dto';
import { staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { farmOutboxService } from '$lib/server/services/farm-outbox.service';
import { farmService } from '$lib/server/services/farm.service';
import * as v from 'valibot';

export const getFarm = query(staffOnly(() => farmService.getFarm()));

export const sendPrinterCommand = command(
  printerCommandDto,
  staffOnly(async (dto) => {
    const response = await farmService.sendCommand(dto, verifyAuth().email);
    await getFarm().refresh();
    return response;
  }),
);

export const stopPrint = command(
  stopPrintDto,
  staffOnly(async (dto) => {
    const response = await farmService.stopPrint(dto, verifyAuth().email);
    await getFarm().refresh();
    return response;
  }),
);

export const sendErrorAction = command(
  errorActionDto,
  staffOnly(async (dto) => {
    const response = await farmService.sendErrorAction(dto, verifyAuth().email);
    await getFarm().refresh();
    return response;
  }),
);

export const clearBed = command(
  bedDto,
  staffOnly(async (dto) => {
    const response = await farmService.clearBed(dto, verifyAuth().email);
    await getFarm().refresh();
    return response;
  }),
);

export const cancelClearBed = command(
  bedDto,
  staffOnly(async (dto) => {
    const response = await farmService.cancelClear(dto, verifyAuth().email);
    await getFarm().refresh();
    return response;
  }),
);

export const answerPrinterCheck = command(
  checkAnswerDto,
  staffOnly(async (dto) => {
    const response = await farmService.answerCheck(dto, verifyAuth().email);
    await getFarm().refresh();
    return response;
  }),
);

export const setMaintenance = command(
  maintenanceDto,
  staffOnly(async (dto) => {
    await farmService.setMaintenance(dto, verifyAuth().email);
    await getFarm().refresh();
  }),
);

export const setAutomaticStarts = command(
  v.boolean(),
  staffOnly(async (on) => {
    await farmService.setDispatch(on, verifyAuth().email);
    await getFarm().refresh();
  }),
);

export const assignSlot = command(
  assignSlotDto,
  staffOnly(async (dto) => {
    await farmService.assignSlot(dto, verifyAuth().email);
    await getFarm().refresh();
  }),
);

/** A ticket is valid for 60 s and for one camera connection, so ask for it when the camera opens. */
export const createCameraTicket = command(
  v.string(),
  staffOnly((printerId) => farmService.getCameraTicket(printerId)),
);

export const getFailedResults = query(staffOnly(() => farmOutboxService.getFailed()));

export const applyResultAgain = command(
  v.number(),
  staffOnly(async (outboxId) => {
    await farmOutboxService.applyAgain(outboxId);
    await getFailedResults().refresh();
  }),
);
