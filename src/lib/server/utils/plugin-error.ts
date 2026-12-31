import { UserError } from '$lib/errors';
import { HTTP_STATUS } from '$lib/http';
import type { components } from '$lib/server/farm/plugin-api';

type Schemas = components['schemas'];
export type PluginErrorCode = Schemas['ErrorCode'];
export type PluginErrorItem = Schemas['ErrorItem'];

const STATUS: Record<PluginErrorCode, number> = {
  invalid_request: HTTP_STATUS.BAD_REQUEST,
  authorization_pending: HTTP_STATUS.BAD_REQUEST,
  slow_down: HTTP_STATUS.BAD_REQUEST,
  access_denied: HTTP_STATUS.BAD_REQUEST,
  expired_token: HTTP_STATUS.BAD_REQUEST,
  invalid_grant: HTTP_STATUS.BAD_REQUEST,
  unauthorized: HTTP_STATUS.UNAUTHORIZED,
  not_staff: HTTP_STATUS.FORBIDDEN,
  request_not_found: HTTP_STATUS.NOT_FOUND,
  upload_not_found: HTTP_STATUS.NOT_FOUND,
  product_not_found: HTTP_STATUS.NOT_FOUND,
  request_closed: HTTP_STATUS.CONFLICT,
  quote_version_changed: HTTP_STATUS.CONFLICT,
  brim_on: HTTP_STATUS.CONFLICT,
  farm_off: HTTP_STATUS.CONFLICT,
  file_too_large: HTTP_STATUS.CONTENT_TOO_LARGE,
  invalid_file: HTTP_STATUS.UNPROCESSABLE_CONTENT,
  no_match: HTTP_STATUS.UNPROCESSABLE_CONTENT,
  invalid_material: HTTP_STATUS.UNPROCESSABLE_CONTENT,
  wrong_target: HTTP_STATUS.UNPROCESSABLE_CONTENT,
};

/** An error of the plugin API. The code and the status are in its contract. */
export class PluginError extends UserError {
  override readonly status: number;

  constructor(
    readonly code: PluginErrorCode,
    detail = '',
    readonly items: PluginErrorItem[] = [],
  ) {
    super(detail);
    this.status = STATUS[code];
  }
}
