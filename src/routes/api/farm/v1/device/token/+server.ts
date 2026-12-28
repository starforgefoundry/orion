import { deviceTokenDto } from '$lib/remotes/dtos/plugin.dto';
import { publicPluginRoute, readBody } from '$lib/server/plugin-route';
import { pluginAuthService } from '$lib/server/services/plugin-auth.service';
import { json } from '@sveltejs/kit';

export const POST = publicPluginRoute(async (event) => {
  const { device_code } = await readBody(event, deviceTokenDto);
  return json(await pluginAuthService.pollDevice(device_code));
});
