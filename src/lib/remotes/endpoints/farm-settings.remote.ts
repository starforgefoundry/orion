import { command, query } from '$app/server';
import {
  addPrinterDto,
  answerDeviceDto,
  bindButtonDto,
  changePrinterDto,
  deviceCodeDto,
} from '$lib/remotes/dtos/print-farm.dto';
import { getFarm } from '$lib/remotes/endpoints/farm.remote';
import { staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { farmService } from '$lib/server/services/farm.service';
import { pluginAuthService } from '$lib/server/services/plugin-auth.service';
import { printProfileService } from '$lib/server/services/print-profile.service';
import * as v from 'valibot';

export const getPrintProfiles = query(staffOnly(() => printProfileService.getProfiles()));

/** A command, because the form reads it one time. */
export const readPrinterConnection = command(
  v.string(),
  staffOnly((printerId) => farmService.getPrinterConnection(printerId)),
);

export const addPrinter = command(
  addPrinterDto,
  staffOnly(async (dto) => {
    await farmService.addPrinter(dto, verifyAuth().email);
    await getFarm().refresh();
  }),
);

export const changePrinter = command(
  changePrinterDto,
  staffOnly(async (dto) => {
    await farmService.changePrinter(dto);
    await getFarm().refresh();
  }),
);

export const removePrinter = command(
  v.string(),
  staffOnly(async (printerId) => {
    await farmService.removePrinter(printerId);
    await Promise.all([getFarm().refresh(), getFarmButtons().refresh()]);
  }),
);

export const getFarmButtons = query(staffOnly(() => farmService.getButtons()));

export const addFarmButton = command(
  staffOnly(async () => {
    const created = await farmService.addButton();
    await getFarmButtons().refresh();
    return created;
  }),
);

export const renewFarmButtonToken = command(
  v.string(),
  staffOnly((buttonId) => farmService.renewButtonToken(buttonId)),
);

export const bindFarmButton = command(
  bindButtonDto,
  staffOnly(async (dto) => {
    await farmService.bindButton(dto);
    await getFarmButtons().refresh();
  }),
);

export const removeFarmButton = command(
  v.string(),
  staffOnly(async (buttonId) => {
    await farmService.removeButton(buttonId);
    await getFarmButtons().refresh();
  }),
);

export const identifyFarmButton = command(
  v.string(),
  staffOnly((buttonId) => farmService.identifyButton(buttonId)),
);

export const getPluginTokens = query(staffOnly(() => pluginAuthService.getTokens()));

export const revokePluginToken = command(
  v.string(),
  staffOnly(async (tokenId) => {
    await pluginAuthService.revokeToken(tokenId);
    await getPluginTokens().refresh();
  }),
);

/** A command, because each call with a wrong code counts. */
export const findDeviceSignIn = command(
  deviceCodeDto,
  staffOnly((dto) => pluginAuthService.findDevice(dto.code, verifyAuth().email)),
);

export const answerDeviceSignIn = command(
  answerDeviceDto,
  staffOnly(async (dto) => {
    await pluginAuthService.answerDevice(dto, verifyAuth().email);
    await getPluginTokens().refresh();
  }),
);
