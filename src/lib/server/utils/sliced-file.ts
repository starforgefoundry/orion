import { XMLParser } from 'fast-xml-parser';
import { buffer } from 'node:stream/consumers';
import yauzl, { type Entry, type ZipFile } from 'yauzl';
// Relative imports: the seed script loads this file outside SvelteKit.
import { UserError } from '../../errors.ts';
import {
  MILLIGRAMS_PER_GRAM,
  type SlicedFilament,
  type SlicedPlate,
} from '../../utils/print-farm.ts';

export class InvalidSlicedFileError extends UserError {}

export type SlicedFile = {
  printerModel: string;
  nozzle: string;
  plates: SlicedPlate[];
  /** The print request that Autoplate made the project for. */
  printRequestId?: string;
  /** PNG pictures by plate index. */
  pictures: Map<number, Buffer>;
};

const SLICE_INFO = 'Metadata/slice_info.config';
const MODEL_SETTINGS = 'Metadata/model_settings.config';
const PROJECT_SETTINGS = 'Metadata/project_settings.config';
const SETTINGS_FILES = [SLICE_INFO, MODEL_SETTINGS, PROJECT_SETTINGS];
const ROOT_MODEL = '3D/3dmodel.model';
/** OrcaSlicer keeps this metadata of a project in the sliced file. */
export const REQUEST_METADATA = 'OrionPrintRequest';
const GCODE_NAME = /^Metadata\/plate_(\d+)\.gcode$/;
const PICTURE_NAME = /^Metadata\/plate_(\d+)\.png$/;
/** For the settings and the pictures together, because all of them are in memory. */
const MAX_READ_BYTES = 16 * 1024 * 1024;
/** The XML parser uses about 75 times the size. A project of 1,000 objects has 0.8 MB. */
const MAX_XML_BYTES = 2 * 1024 * 1024;
/** The model of a sliced file has no objects, only metadata. */
const MAX_MODEL_BYTES = 64 * 1024;
const MAX_INTEGER = 2 ** 31 - 1;
const HEX_COLOR_LENGTH = '#RRGGBB'.length;

/** The model ids of the slicer for the printers of the farm. The preferred model is first. */
export const PRINTER_MODELS: Record<string, string> = { C12: 'P1S', O1S: 'H2S' };

type XmlMetadata = { key: string; value: string };
type ModelMetadata = { name: string; '#text'?: string };
type XmlFilament = { id: string; used_g?: string };
type SliceInfoPlate = { metadata?: XmlMetadata[]; filament?: XmlFilament[] };
type ModelPlate = {
  metadata?: XmlMetadata[];
  model_instance?: { metadata?: XmlMetadata[] }[];
};
type ProjectSettings = {
  filament_settings_id?: string[];
  filament_colour?: string[];
  filament_type?: string[];
};

const REPEATED_TAGS = new Set(['plate', 'filament', 'metadata', 'object', 'model_instance']);
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  isArray: (name) => REPEATED_TAGS.has(name),
});

async function openZip(path: string) {
  try {
    return await yauzl.openPromise(path, { lazyEntries: true, autoClose: false });
  } catch (cause) {
    throw new InvalidSlicedFileError('The file is not a 3MF file.', { cause });
  }
}

/** Finds only the entries that Orion uses, because a 3MF file can have many others. */
async function findEntries(zip: ZipFile) {
  const settings = new Map<string, Entry>();
  const pictures = new Map<number, Entry>();
  const gcodePlates = new Set<number>();
  let model: Entry | undefined;
  for await (const entry of zip.eachEntry()) {
    const { fileName } = entry;
    const gcode = GCODE_NAME.exec(fileName);
    const picture = PICTURE_NAME.exec(fileName);
    if (gcode) gcodePlates.add(Number(gcode[1]));
    if (picture) pictures.set(Number(picture[1]), entry);
    if (SETTINGS_FILES.includes(fileName)) settings.set(fileName, entry);
    if (fileName === ROOT_MODEL) model = entry;
  }
  return { settings, pictures, gcodePlates, model };
}

function entryReader(zip: ZipFile, limit: number) {
  let remaining = limit;
  return async (entry: Entry) => {
    remaining -= entry.uncompressedSize;
    if (remaining < 0) {
      throw new InvalidSlicedFileError('The settings and pictures of the file are too large.');
    }
    return await buffer(await zip.openReadStreamPromise(entry));
  };
}

function valueOf(metadata: XmlMetadata[] | undefined, key: string) {
  return metadata?.find((item) => item.key === key)?.value;
}

/** A weight or a time of the slicer, in the unit that Orion stores. */
function toWholeNumber(value: string | undefined, factor = 1) {
  const amount = Math.round(Number(value ?? 0) * factor);
  if (!(amount >= 0 && amount <= MAX_INTEGER)) {
    throw new InvalidSlicedFileError(`The file has an incorrect number: ${value}`);
  }
  return amount;
}

function toFilament(filament: XmlFilament, project: ProjectSettings): SlicedFilament {
  const filamentIndex = Number(filament.id) - 1;
  const presetName = project.filament_settings_id?.[filamentIndex];
  const filamentType = project.filament_type?.[filamentIndex];
  const color = project.filament_colour?.[filamentIndex];
  if (!presetName || !filamentType || !color) {
    throw new InvalidSlicedFileError(`The file has no preset for filament ${filament.id}.`);
  }
  if (!filament.used_g) {
    throw new InvalidSlicedFileError(`The file has no weight for filament ${filament.id}.`);
  }
  return {
    filamentIndex,
    presetName,
    filamentType,
    colorHex: color.slice(0, HEX_COLOR_LENGTH).toUpperCase(),
    milligrams: toWholeNumber(filament.used_g, MILLIGRAMS_PER_GRAM),
  };
}

function parseSettings(texts: Map<string, string>) {
  const sliceInfo = texts.get(SLICE_INFO);
  const projectSettings = texts.get(PROJECT_SETTINGS);
  if (!sliceInfo || !projectSettings) {
    throw new InvalidSlicedFileError('The file has no sliced plate.');
  }
  try {
    const model = xml.parse(texts.get(MODEL_SETTINGS) ?? '').config;
    return {
      slicedPlates: (xml.parse(sliceInfo).config?.plate ?? []) as SliceInfoPlate[],
      modelPlates: (model?.plate ?? []) as ModelPlate[],
      project: JSON.parse(projectSettings) as ProjectSettings,
    };
  } catch (cause) {
    throw new InvalidSlicedFileError('The settings of the file are damaged.', { cause });
  }
}

function parseRequestId(model: string) {
  const metadata: ModelMetadata[] = xml.parse(model).model?.metadata ?? [];
  return metadata.find(({ name }) => name === REQUEST_METADATA)?.['#text'];
}

export async function readSlicedFile(path: string): Promise<SlicedFile> {
  const zip = await openZip(path);
  try {
    return await readPlates(zip);
  } catch (cause) {
    if (cause instanceof InvalidSlicedFileError) throw cause;
    throw new InvalidSlicedFileError('The file is damaged.', { cause });
  } finally {
    zip.close();
  }
}

async function readPlates(zip: ZipFile): Promise<SlicedFile> {
  const { settings, pictures, gcodePlates, model } = await findEntries(zip);
  const read = entryReader(zip, MAX_READ_BYTES);
  const readXml = entryReader(zip, MAX_XML_BYTES);
  const texts = new Map<string, string>();
  for (const [name, entry] of settings) {
    const content = await (name === PROJECT_SETTINGS ? read(entry) : readXml(entry));
    texts.set(name, content.toString('utf8'));
  }
  const { slicedPlates, modelPlates, project } = parseSettings(texts);

  const sliced = slicedPlates.filter(
    (plate) =>
      gcodePlates.has(Number(valueOf(plate.metadata, 'index'))) && plate.filament !== undefined,
  );
  if (sliced.length === 0) throw new InvalidSlicedFileError('The file has no sliced plate.');

  const modelId = valueOf(sliced[0].metadata, 'printer_model_id') ?? '';
  const printerModel = PRINTER_MODELS[modelId];
  if (!printerModel) {
    throw new InvalidSlicedFileError('The farm has no printer of the model of this file.');
  }

  const plates = sliced.map((plate) => {
    const plateIndex = Number(valueOf(plate.metadata, 'index'));
    const modelPlate = modelPlates.find(
      (item) => Number(valueOf(item.metadata, 'plater_id')) === plateIndex,
    );
    return {
      plateIndex,
      name: valueOf(modelPlate?.metadata, 'plater_name') || `Plate ${plateIndex}`,
      seconds: toWholeNumber(valueOf(plate.metadata, 'prediction')),
      hasPicture: pictures.has(plateIndex),
      filaments: (plate.filament ?? []).map((filament) => toFilament(filament, project)),
    };
  });

  const plateIndexes = new Set(plates.map((plate) => plate.plateIndex));
  const platePictures = new Map<number, Buffer>();
  for (const [index, entry] of pictures) {
    if (plateIndexes.has(index)) platePictures.set(index, await read(entry));
  }
  return {
    printerModel,
    nozzle: valueOf(sliced[0].metadata, 'nozzle_diameters') ?? '',
    plates,
    printRequestId:
      model && model.uncompressedSize <= MAX_MODEL_BYTES
        ? parseRequestId((await read(model)).toString('utf8'))
        : undefined,
    pictures: platePictures,
  };
}
