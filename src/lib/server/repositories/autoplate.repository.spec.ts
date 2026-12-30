import { openFile, saveFile } from '$lib/server/utils/storage';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autoplateErrorMessage, AutoplateRepository } from './autoplate.repository';

const CONFIG = { serverUrl: 'https://autoplate.test/', apiKey: 'key' };

describe(AutoplateRepository.name, () => {
  const repository = new AutoplateRepository();
  const fetchMock = vi.fn<typeof fetch>();
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'orion-autoplate-'));
    vi.stubEnv('STORAGE_DIR', directory);
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await rm(directory, { recursive: true });
  });

  it('uploads the stored file itself', async () => {
    await saveFile(new Blob(['solid lid']), 'lid');
    fetchMock.mockResolvedValue(Response.json({ id: 'upload-1' }));

    const upload = await repository.uploadFile(CONFIG, 'lid & box.stl', 'lid');

    expect(upload.id).toBe('upload-1');
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://autoplate.test/api/files?name=lid+%26+box.stl');
    expect(options?.headers).toEqual({ Authorization: 'Bearer key' });
    expect(await (options?.body as Blob).text()).toBe('solid lid');
  });

  it('saves a downloaded file', async () => {
    fetchMock.mockResolvedValue(new Response('project'));

    await repository.downloadFile(CONFIG, '/api/jobs/1/projects/P1S.3mf', 'results/P1S.3mf');

    expect(await text((await openFile('results/P1S.3mf')).stream)).toBe('project');
  });

  it('gives the reason of a rejected file', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ errors: [{ field: 'name', message: 'has a wrong type' }] }, { status: 422 }),
    );

    const error = await repository.downloadFile(CONFIG, '/api/files', 'file').catch((e) => e);

    expect(autoplateErrorMessage(error)).toBe('name has a wrong type');
  });
});
