import { NotFoundError } from '$lib/errors';
import { HTTP_STATUS } from '$lib/http';
import { printFilesService } from '$lib/server/services/print-files.service';
import { fuckmeshCorsHeaders } from '$lib/server/utils/cors';
import { verifySignedUrl } from '$lib/server/utils/signed-url';
import { error, type RequestHandler } from '@sveltejs/kit';
import { Readable } from 'node:stream';

export const GET: RequestHandler = async ({ params, url }) => {
  if (!params.id) {
    return new Response('Print request ID is required', { status: HTTP_STATUS.BAD_REQUEST });
  }

  if (!verifySignedUrl(url)) {
    error(HTTP_STATUS.FORBIDDEN, 'This link is invalid or has expired');
  }

  const zip = await printFilesService.downloadRequestZIP(params.id).catch((e: unknown) => {
    if (e instanceof NotFoundError) error(e.status, e.message);
    throw e;
  });

  return new Response(Readable.toWeb(zip) as ReadableStream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="print_request_${params.id}.zip"`,
      ...fuckmeshCorsHeaders(),
    },
  });
};
