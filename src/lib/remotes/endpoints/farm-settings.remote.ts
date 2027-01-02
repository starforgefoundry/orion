import { command, query } from '$app/server';
import {
  answerDeviceDto,
  bindButtonDto,
  deviceCodeDto,
  farmSettingsDto,
} from '$lib/remotes/dtos/print-farm.dto';
import { staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { farmService } from '$lib/server/services/farm.service';
import { pluginAuthService } from '$lib/server/services/plugin-auth.service';
import { printProfileService } from '$lib/server/services/print-profile.service';
import { settingsService } from '$lib/server/services/settings.service';
import * as v from 'valibot';

export const getFarmSettings = query(staffOnly(() => settingsService.get('farm')));

export const setFarmSettings = command(
  farmSettingsDto,
  staffOnly(async (dto) => {
    await farmService.setEnabled(dto.enabled, verifyAuth().email);
    await getFarmSettings().refresh();
  }),
);

export const getPrintProfiles = query(staffOnly(() => printProfileService.getProfiles()));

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
