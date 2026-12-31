import { HTTP_STATUS } from '$lib/http';
import type { ApiToken } from '$lib/server/db/schema';
import type { components } from '$lib/server/farm/plugin-api';
import { pluginAuthService } from '$lib/server/services/plugin-auth.service';
import { PluginError } from '$lib/server/utils/plugin-error';
import { json, type RequestEvent, type RequestHandler } from '@sveltejs/kit';
import { STATUS_CODES } from 'node:http';
import * as v from 'valibot';

type Problem = components['schemas']['Error'];

const PROBLEM_TYPE = 'application/problem+json';
const MAX_JSON_BYTES = 256 * 1024;
const UUID = v.pipe(v.string(), v.uuid());

function invalidRequest(issues: v.BaseIssue<unknown>[]) {
  return new PluginError(
    'invalid_request',
    issues[0].message,
    issues.map((issue) => ({ name: v.getDotPath(issue) ?? '', reason: issue.message })),
  );
}

function parse<Schema extends v.GenericSchema>(schema: Schema, input: unknown) {
  const result = v.safeParse(schema, input);
  if (!result.success) throw invalidRequest(result.issues);
  return result.output;
}

/** Stops at the limit, because a person with no token can also send a body. */
async function readText({ request }: RequestEvent) {
  const chunks: Uint8Array[] = [];
  let remaining = MAX_JSON_BYTES;
  for await (const chunk of (request.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    remaining -= chunk.byteLength;
    if (remaining < 0) throw new PluginError('file_too_large', 'The body is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function readBody<Schema extends v.GenericSchema>(
  event: RequestEvent,
  schema: Schema,
) {
  const text = await readText(event);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new PluginError('invalid_request', 'The body is not JSON.');
  }
  return parse(schema, body);
}

export function readQuery<Schema extends v.GenericSchema>({ url }: RequestEvent, schema: Schema) {
  return parse(schema, Object.fromEntries(url.searchParams));
}

export function readStream({ request }: RequestEvent) {
  if (!request.body) throw new PluginError('invalid_request', 'The body has no file.');
  return request.body;
}

/** An id that is not a UUID belongs to no request. */
export function readRequestId({ params }: RequestEvent) {
  if (!v.is(UUID, params.id)) {
    throw new PluginError('request_not_found', 'The request does not exist.');
  }
  return params.id;
}

/** The web server stops a body that is larger than its own limit with this status. */
function isTooLarge(error: unknown) {
  return (
    error instanceof Error && 'status' in error && error.status === HTTP_STATUS.CONTENT_TOO_LARGE
  );
}

/** The plugin reads only this form as an answer. */
function problemResponse(error: PluginError) {
  const problem: Problem = {
    type: error.code,
    title: STATUS_CODES[error.status]!,
    status: error.status,
    detail: error.message || undefined,
    errors: error.items.length > 0 ? error.items : undefined,
  };
  return json(problem, { status: error.status, headers: { 'Content-Type': PROBLEM_TYPE } });
}

/** A route of `contracts/plugin-api.yaml` that needs no token. */
export function publicPluginRoute(
  handler: (event: RequestEvent) => Promise<Response>,
): RequestHandler {
  return async (event) => {
    try {
      return await handler(event);
    } catch (error) {
      if (error instanceof PluginError) return problemResponse(error);
      if (isTooLarge(error)) {
        return problemResponse(new PluginError('file_too_large', 'The file is too large.'));
      }
      throw error;
    }
  };
}

/** A route of `contracts/plugin-api.yaml`. Each call needs the token of a staff member. */
export function pluginRoute(
  handler: (event: RequestEvent, token: ApiToken) => Promise<Response>,
): RequestHandler {
  return publicPluginRoute(async (event) => {
    const token = await pluginAuthService.authenticate(event.request.headers.get('Authorization'));
    return await handler(event, token);
  });
}
