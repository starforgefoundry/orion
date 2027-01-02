import { readFixture } from '$test/farm';
import JSZip from 'jszip';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InvalidSlicedFileError, readSlicedFile, REQUEST_METADATA } from './sliced-file';

const PROJECT_SETTINGS = 'Metadata/project_settings.config';
const SLICE_INFO = 'Metadata/slice_info.config';
const MAX_READ_BYTES = 16 * 1024 * 1024;
const MAX_XML_BYTES = 2 * 1024 * 1024;

describe('readSlicedFile', () => {
  let folder: string;

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'orion-sliced-'));
  });
  afterAll(() => rm(folder, { recursive: true, force: true }));

  async function read(contents: Uint8Array) {
    const path = join(folder, crypto.randomUUID());
    await writeFile(path, contents);
    return await readSlicedFile(path);
  }

  async function changed(change: (zip: JSZip) => Promise<unknown> | unknown) {
    const zip = await JSZip.loadAsync(await readFixture('p1s-one-filament'));
    await change(zip);
    return await zip.generateAsync({ type: 'uint8array' });
  }

  async function withProject(settings: Record<string, unknown>) {
    return await changed(async (zip) => {
      const project = JSON.parse(await zip.file(PROJECT_SETTINGS)!.async('string'));
      zip.file(PROJECT_SETTINGS, JSON.stringify({ ...project, ...settings }));
    });
  }

  async function withSliceInfo(change: (info: string) => string) {
    return await changed(async (zip) => {
      zip.file(SLICE_INFO, change(await zip.file(SLICE_INFO)!.async('string')));
    });
  }

  it('reads each plate with its filaments, weight and time', async () => {
    const file = await read(await readFixture('h2s-three-plates'));

    expect(file).toMatchObject({ printerModel: 'H2S', nozzle: '0.4' });
    expect(file.plates.map((plate) => [plate.plateIndex, plate.seconds])).toEqual([
      [1, 10800],
      [2, 2700],
      [3, 600],
    ]);
    expect(file.plates[2].filaments).toEqual([
      {
        filamentIndex: 0,
        presetName: 'Generic PLA',
        filamentType: 'PLA',
        colorHex: '#FF0000',
        milligrams: 1500,
      },
      {
        filamentIndex: 3,
        presetName: 'Generic PLA',
        filamentType: 'PLA',
        colorHex: '#000000',
        milligrams: 500,
      },
    ]);
  });

  it('reads the print request of the project', async () => {
    const contents = await changed((zip) =>
      zip.file(
        '3D/3dmodel.model',
        `<model><metadata name="Application">OrcaSlicer</metadata><metadata name="${REQUEST_METADATA}">request-1</metadata><resources/></model>`,
      ),
    );

    expect((await read(contents)).printRequestId).toBe('request-1');
    expect((await read(await readFixture('p1s-one-filament'))).printRequestId).toBeUndefined();
  });

  it('removes the transparency from a color', async () => {
    const file = await read(
      await withProject({
        filament_colour: ['#c12e1fFF', '#000000', '#000000', '#000000'],
      }),
    );

    expect(file.plates[0].filaments[0].colorHex).toBe('#C12E1F');
  });

  it('does not read the picture of a plate with no G-code', async () => {
    const file = await read(
      await changed((zip) => zip.file('Metadata/plate_9.png', new Uint8Array(MAX_READ_BYTES))),
    );

    expect(file.pictures.has(9)).toBe(false);
  });

  it.each<[string, () => Promise<Uint8Array>]>([
    ['is not a 3MF file', async () => new TextEncoder().encode('solid part')],
    ['has no G-code', () => changed((zip) => zip.remove('Metadata/plate_1.gcode'))],
    [
      'is for a printer that the farm does not have',
      () => withSliceInfo((info) => info.replace('"C12"', '"X99"')),
    ],
    ...['-42.50', 'n/a', '99999999'].map((weight): [string, () => Promise<Uint8Array>] => [
      `has the weight ${weight}`,
      () => withSliceInfo((info) => info.replace(/used_g="[^"]*"/, `used_g="${weight}"`)),
    ]),
    ['has no weight', () => withSliceInfo((info) => info.replace(/ used_g="[^"]*"/, ''))],
    [
      'has XML that is too large',
      () =>
        changed((zip) => zip.file('Metadata/model_settings.config', ' '.repeat(MAX_XML_BYTES + 1))),
    ],
    [
      'has pictures that are too large',
      () => changed((zip) => zip.file('Metadata/plate_1.png', new Uint8Array(MAX_READ_BYTES))),
    ],
    ['has no filament presets', () => withProject({ filament_settings_id: [] })],
  ])('refuses a file that %s', async (_, build) => {
    await expect(read(await build())).rejects.toThrow(InvalidSlicedFileError);
  });
});
