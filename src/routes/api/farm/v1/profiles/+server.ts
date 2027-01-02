import { publishPresetDto } from '$lib/remotes/dtos/plugin.dto';
import { pluginRoute, readBody } from '$lib/server/plugin-route';
import { printProfileService } from '$lib/server/services/print-profile.service';
import { json } from '@sveltejs/kit';

export const POST = pluginRoute(async (event, { staffEmail }) =>
  json(await printProfileService.publish(await readBody(event, publishPresetDto), staffEmail)),
);
