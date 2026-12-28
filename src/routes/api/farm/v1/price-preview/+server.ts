import { pricePreviewDto } from '$lib/remotes/dtos/plugin.dto';
import { pluginRoute, readBody } from '$lib/server/plugin-route';
import { printSubmissionService } from '$lib/server/services/print-submission.service';
import { json } from '@sveltejs/kit';

export const POST = pluginRoute(async (event, { staffEmail }) =>
  json(
    await printSubmissionService.previewPrice(await readBody(event, pricePreviewDto), staffEmail),
  ),
);
