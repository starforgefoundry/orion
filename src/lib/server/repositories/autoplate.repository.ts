import {
  getJob,
  getQueue,
  stopJob,
  submitJob,
  type Problem,
  type SubmitJob,
  type Upload,
} from '$lib/server/autoplate/client';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { openFileBlob, saveFile } from '$lib/server/utils/storage';
import { HttpError } from '@oazapfts/runtime';

export type AutoplateConfig = { serverUrl: string; apiKey: string };

export function isAutoplateConfigured({ serverUrl, apiKey }: AutoplateConfig) {
  return serverUrl !== '' && apiKey !== '';
}

function authorization({ apiKey }: AutoplateConfig) {
  return { Authorization: `Bearer ${apiKey}` };
}

function clientOptions(config: AutoplateConfig) {
  return { baseUrl: config.serverUrl, headers: authorization(config) };
}

export function autoplateErrorMessage(error: unknown) {
  if (error instanceof HttpError) {
    const problem = error.data as Partial<Problem> | undefined;
    const fields = problem?.errors?.map(({ field, message }) => `${field} ${message}`).join(', ');
    return fields || problem?.detail || problem?.title || `Autoplate answered ${error.status}.`;
  }
  return error instanceof Error ? error.message : 'Autoplate rejected the request.';
}

export class AutoplateRepository extends BaseRepository {
  async getQueue(config: AutoplateConfig) {
    return await getQueue(clientOptions(config));
  }

  async submitJob(config: AutoplateConfig, order: SubmitJob) {
    return await submitJob(order, clientOptions(config));
  }

  async getJob(config: AutoplateConfig, id: string) {
    return await getJob(id, clientOptions(config));
  }

  async stopJob(config: AutoplateConfig, id: string) {
    await stopJob(id, clientOptions(config));
  }

  async uploadFile(config: AutoplateConfig, name: string, storageKey: string) {
    const response = await this._transfer(config, `/api/files?${new URLSearchParams({ name })}`, {
      method: 'POST',
      body: await openFileBlob(storageKey),
    });
    return (await response.json()) as Upload;
  }

  async downloadFile(config: AutoplateConfig, path: string, storageKey: string) {
    const response = await this._transfer(config, path);
    return await saveFile(await response.blob(), storageKey);
  }

  /** The generated client reads and writes only JSON, so files go through here. */
  async _transfer(config: AutoplateConfig, path: string, options: RequestInit = {}) {
    const response = await fetch(new URL(path, config.serverUrl), {
      ...options,
      headers: authorization(config),
    });
    if (!response.ok) {
      const problem = await response.json().catch(() => undefined);
      throw new HttpError(response.status, problem, response.headers);
    }
    return response;
  }
}
