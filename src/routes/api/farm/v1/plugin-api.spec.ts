import { schema } from '$lib/server/db/schema';
import { pluginAuthService } from '$lib/server/services/plugin-auth.service';
import { describeWithDatabase } from '$test/db';
import { readFixture, useFarm } from '$test/farm';
import type { RequestHandler } from '@sveltejs/kit';
import { access } from 'node:fs/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as authorizeDevice } from './device/authorization/+server';
import { POST as pollDevice } from './device/token/+server';
import { GET as getMe } from './me/+server';
import { GET as getBundle } from './profiles/bundle/+server';
import { POST as uploadProjectFile } from './requests/[id]/project-files/+server';
import { POST as submit } from './submissions/+server';
import { POST as upload } from './uploads/+server';

const EMAIL = 'sam@starforgefoundry.com';
const DATABASE = 'plugin_api';
const BASE_URL = 'https://orion.example.com/api/farm/v1';
// The plugin opens this page after a send.
const QUEUE_PAGE = '../../../staff/print_requests/queue/+page.svelte';

describeWithDatabase('the API of the OrcaSlicer plugin', () => {
  const current = useFarm(DATABASE);
  let token: string;

  beforeEach(async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.pathname = `/orion_${DATABASE}_test`;
    vi.stubEnv('DATABASE_URL', url.toString());

    const grant = await pluginAuthService.startDevice('Shop laptop');
    await pluginAuthService.answerDevice({ code: grant.user_code, approve: true }, EMAIL);
    token = (await pluginAuthService.pollDevice(grant.device_code)).access_token;
  });

  async function call<Handler>(
    handler: Handler,
    init: RequestInit & { path?: string; id?: string } = {},
  ) {
    const url = new URL(`${BASE_URL}${init.path ?? ''}`);
    const headers = { Authorization: `Bearer ${token}`, ...init.headers };
    const request = new Request(url, { method: init.body ? 'POST' : 'GET', ...init, headers });
    const event = { request, url, params: { id: init.id } };
    return await (handler as RequestHandler)(event as never);
  }

  const json = (body: unknown) => JSON.stringify(body);

  it('gives an absolute address for the sign-in', async () => {
    const response = await call(authorizeDevice, {
      body: json({ device_name: 'Laptop' }),
      headers: { Authorization: '' },
    });

    const { verification_uri } = await response.json();
    expect(new URL(verification_uri).origin).toBe('https://orion.example.com');
  });

  describe('the bundle', () => {
    it('has the hosted presets, and an ETag for the next request', async () => {
      const response = await call(getBundle);
      const etag = response.headers.get('ETag')!;

      expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
      expect(await response.json()).toMatchObject({
        bundle_id: 'orionfarm',
        presets: [
          {
            kind: 'filament',
            material_id: current.farm.material.id,
            content: {
              from: 'User',
              inherits: 'Generic PLA @BBL P1P',
              filament_cost: ['40'],
              default_filament_colour: ['#FF0000'],
            },
          },
        ],
      });
      const same = await call(getBundle, { headers: { 'If-None-Match': `W/${etag}` } });
      expect([same.status, same.headers.get('ETag')]).toEqual([304, etag]);
    });

    it('has a new ETag after a price change', async () => {
      const before = (await call(getBundle)).headers.get('ETag');
      await current.farm.repositories.printProductRepository.addPrice({
        productId: current.farm.material.productId,
        kind: 'sale',
        centsPerKg: 5000,
        actorEmail: EMAIL,
      });

      expect((await call(getBundle)).headers.get('ETag')).not.toBe(before);
    });
  });

  describe('an error', () => {
    const REQUEST_ID = crypto.randomUUID();

    it.each<[string, number, () => Promise<Response>]>([
      ['unauthorized', 401, () => call(getMe, { headers: { Authorization: 'Bearer wrong' } })],
      ['invalid_grant', 400, () => call(pollDevice, { body: json({ device_code: 'wrong' }) })],
      ['invalid_request', 400, () => call(submit, { body: json({ plates: [] }) })],
      ['invalid_request', 400, () => call(submit, { body: 'not JSON' })],
      [
        'invalid_request',
        400,
        () => call(authorizeDevice, { body: json({ device_name: 'x'.repeat(101) }) }),
      ],
      [
        'file_too_large',
        413,
        () => call(authorizeDevice, { body: json({ device_name: 'x'.repeat(300_000) }) }),
      ],
      [
        'request_not_found',
        404,
        () =>
          call(uploadProjectFile, {
            id: REQUEST_ID,
            path: `/requests/${REQUEST_ID}/project-files?printer_model=P1S&name=Rover`,
            body: 'project',
          }),
      ],
      [
        'invalid_file',
        422,
        () => call(upload, { path: '/uploads?filename=part.3mf', body: 'solid' }),
      ],
      [
        'file_too_large',
        413,
        async () => {
          const { settingsRepository } = current.farm.repositories;
          const settings = await settingsRepository.getSetting('printRequest');
          await settingsRepository.setSetting('printRequest', { ...settings, maxUploadMB: 0 });
          return await call(upload, { path: '/uploads?filename=part.3mf', body: 'solid' });
        },
      ],
    ])('is problem+json: %s (%i)', async (type, status, send) => {
      const response = await send();

      expect(response.status).toBe(status);
      expect(response.headers.get('Content-Type')).toBe('application/problem+json');
      expect(await response.json()).toMatchObject({ type, status, title: expect.any(String) });
    });

    it('names each field that is not correct', async () => {
      const response = await call(submit, { body: json({ plates: [{ plate_index: 0 }] }) });

      const { errors } = await response.json();
      expect(errors.map((error: { name: string }) => error.name)).toEqual(
        expect.arrayContaining(['submission_id', 'upload_id', 'plates.0.plate_index']),
      );
    });
  });

  it('sends a file to a request, and a repeat makes nothing new', async () => {
    const { farm } = current;
    const request = await farm.addRequest();
    const uploaded = await call(upload, {
      path: '/uploads?filename=bracket.3mf',
      body: new Uint8Array(await readFixture('p1s-one-filament')),
    });
    const { upload_id } = await uploaded.json();
    const body = json({
      submission_id: crypto.randomUUID(),
      request_id: request.id,
      quote_version: 0,
      upload_id,
      plates: [
        {
          plate_index: 1,
          copies: 1,
          materials: [{ filament_index: 0, material_id: farm.material.id }],
        },
      ],
      options: {},
    });

    const first = await (await call(submit, { body })).json();
    const second = await (await call(submit, { body })).json();

    expect(first.plates).toMatchObject([{ status: 'held', printer_model: 'P1S' }]);
    expect(second).toEqual(first);
    expect(await farm.database.db.select().from(schema.printPlate)).toHaveLength(1);
  });

  it('has the page that the plugin opens after a send', async () => {
    await expect(access(new URL(QUEUE_PAGE, import.meta.url))).resolves.toBeUndefined();
  });
});
