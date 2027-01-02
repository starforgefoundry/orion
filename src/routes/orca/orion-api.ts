import { HTTP_STATUS } from '$lib/http';
import type { components, paths } from '$lib/server/farm/plugin-api';
import createClient from 'openapi-fetch';
import { ProblemError, type Problem } from './problem';

type Schemas = components['schemas'];
type Reply<T> = { data?: T; error?: Problem; response: Response };

export const API_PATH = '/api/farm/v1';

/** The calls of `contracts/plugin-api.yaml` that need no file from the computer. */
export class OrionApi {
  token?: string;
  private readonly client = createClient<paths>({
    baseUrl: new URL(API_PATH, location.origin).href,
    fetch: (request) => {
      request.headers.set('Authorization', `Bearer ${this.token}`);
      return fetch(request);
    },
  });

  me = () => this.send(this.client.GET('/me'));
  bundle = () => this.send(this.client.GET('/profiles/bundle'));
  printers = () => this.send(this.client.GET('/printers'));
  requests = (query: string) =>
    this.send(this.client.GET('/requests', { params: { query: { query } } }));
  previewPrice = (body: Schemas['PricePreviewRequest']) =>
    this.send(this.client.POST('/price-preview', { body }));
  submit = (body: Schemas['Submission']) => this.send(this.client.POST('/submissions', { body }));
  publish = (body: Schemas['PublishPreset']) => this.send(this.client.POST('/profiles', { body }));

  private async send<T>(call: Promise<Reply<T>>): Promise<T> {
    const reply = await call.catch((error: Error) => {
      throw new ProblemError({ type: 'unavailable', title: error.message });
    });
    if (reply.response.ok) return reply.data as T;
    const { status } = reply.response;
    if (status < HTTP_STATUS.INTERNAL_SERVER_ERROR && reply.error?.type)
      throw new ProblemError(reply.error);
    throw new ProblemError({ type: 'unavailable', title: `HTTP ${status}` });
  }
}
