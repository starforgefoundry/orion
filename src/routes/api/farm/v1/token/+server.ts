import { HTTP_STATUS } from '$lib/http';
import { pluginRoute } from '$lib/server/plugin-route';
import { pluginAuthService } from '$lib/server/services/plugin-auth.service';

export const DELETE = pluginRoute(async (_event, token) => {
  await pluginAuthService.revokeToken(token.id);
  return new Response(null, { status: HTTP_STATUS.NO_CONTENT });
});
