import { pluginRoute } from '$lib/server/plugin-route';
import { printSubmissionService } from '$lib/server/services/print-submission.service';
import { json } from '@sveltejs/kit';

export const GET = pluginRoute(async ({ url }) =>
  json(await printSubmissionService.listRequests(url.searchParams.get('query') ?? '')),
);
