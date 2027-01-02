import { HTTP_STATUS } from '$lib/http';
import { pluginRoute } from '$lib/server/plugin-route';
import { printProfileService } from '$lib/server/services/print-profile.service';
import { json } from '@sveltejs/kit';

// A proxy that compresses the reply marks the tag as weak.
const WEAK_PREFIX = /^W\//;

export const GET = pluginRoute(async ({ request }) => {
  const { bundle, etag } = await printProfileService.getBundle();
  const headers = { ETag: etag };
  const known = request.headers.get('If-None-Match')?.replace(WEAK_PREFIX, '');
  if (known === etag) return new Response(null, { status: HTTP_STATUS.NOT_MODIFIED, headers });
  return json(bundle, { headers });
});
