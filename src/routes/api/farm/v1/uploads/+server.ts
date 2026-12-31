import { uploadDto } from '$lib/remotes/dtos/plugin.dto';
import { pluginRoute, readQuery, readStream } from '$lib/server/plugin-route';
import { printSubmissionService } from '$lib/server/services/print-submission.service';
import { json } from '@sveltejs/kit';

export const POST = pluginRoute(async (event, { staffEmail }) => {
  const { filename } = readQuery(event, uploadDto);
  return json(await printSubmissionService.upload(readStream(event), filename, staffEmail));
});
