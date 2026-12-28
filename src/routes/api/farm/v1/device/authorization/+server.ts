import { deviceAuthorizationDto } from '$lib/remotes/dtos/plugin.dto';
import { publicPluginRoute, readBody } from '$lib/server/plugin-route';
import { pluginAuthService } from '$lib/server/services/plugin-auth.service';
import { json } from '@sveltejs/kit';

export const POST = publicPluginRoute(async (event) => {
  const { device_name } = await readBody(event, deviceAuthorizationDto);
  return json(await pluginAuthService.startDevice(device_name));
});
