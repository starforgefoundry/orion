import { projectFileDto } from '$lib/remotes/dtos/plugin.dto';
import { pluginRoute, readQuery, readRequestId, readStream } from '$lib/server/plugin-route';
import { printSubmissionService } from '$lib/server/services/print-submission.service';
import { json } from '@sveltejs/kit';

export const POST = pluginRoute(async (event, { staffEmail }) =>
  json(
    await printSubmissionService.uploadProjectFile(
      readRequestId(event),
      readQuery(event, projectFileDto),
      readStream(event),
      staffEmail,
    ),
  ),
);
