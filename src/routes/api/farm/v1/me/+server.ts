import { pluginRoute } from '$lib/server/plugin-route';
import { printSubmissionService } from '$lib/server/services/print-submission.service';
import { json } from '@sveltejs/kit';

export const GET = pluginRoute(async (_event, { staffEmail }) =>
  json(await printSubmissionService.getMe(staffEmail)),
);
