// Relative imports: the database schema and seed script load this file outside SvelteKit.
import type { EnumValue } from './enum.ts';

export const PRINT_REQUEST_STATUS = {
  IN_QUEUE: 'in_queue',
  PRINTING: 'printing',
  DONE: 'done',
  PICKED_UP: 'picked_up',
  CANCELED: 'canceled',
} as const;
export type PrintRequestStatus = EnumValue<typeof PRINT_REQUEST_STATUS>;

export const CLOSED_STATUSES: PrintRequestStatus[] = [
  PRINT_REQUEST_STATUS.PICKED_UP,
  PRINT_REQUEST_STATUS.CANCELED,
];

export const BYTES_PER_MB = 1024 * 1024;
export const MAX_PRINT_REQUEST_FILES = 50;

export const PRINT_SUBMISSION_PROBLEM = {
  CLOSED: 'Print requests are closed right now.',
  NO_FILES: 'Attach at least one file.',
  TOO_MANY_FILES: `Attach at most ${MAX_PRINT_REQUEST_FILES} files.`,
  TOO_LARGE: 'The files are larger than the upload limit.',
  FILE_TYPE: 'One or more files have a type we do not accept.',
  DUPLICATE_NAME: 'Two or more files have the same name. Rename them so each name is unique.',
} as const;

type SubmissionSettings = { isOpen: boolean; maxUploadMB: number; allowedFileTypes: string };
type SubmittedFile = { filename: string; file: { size: number } };

export function parseFileExtensions(allowedFileTypes: string) {
  return allowedFileTypes
    .split(',')
    .map((ext) => ext.trim().replace(/^\./, '').toLowerCase())
    .filter(Boolean);
}

export function fileExtension(filename: string) {
  const dot = filename.lastIndexOf('.');
  return dot === -1 ? '' : filename.slice(dot + 1).toLowerCase();
}

/** Numbers each copy before the extension so slicers still recognize the model type. */
export function copyFileNames(filename: string, quantity: number) {
  const dot = filename.lastIndexOf('.');
  const name = filename.slice(0, dot);
  const extension = filename.slice(dot);
  return Array.from({ length: quantity }, (_, index) => `${name}_${index + 1}${extension}`);
}

function filenameKey(filename: string) {
  return filename.toLowerCase();
}

export function isSameFilename(a: string, b: string) {
  return filenameKey(a) === filenameKey(b);
}

function hasDuplicateFilenames(files: SubmittedFile[]) {
  const names = files.map(({ filename }) => filenameKey(filename));
  return new Set(names).size !== names.length;
}

export function printSubmissionProblem(settings: SubmissionSettings, files: SubmittedFile[]) {
  if (!settings.isOpen) return PRINT_SUBMISSION_PROBLEM.CLOSED;
  if (files.length === 0) return PRINT_SUBMISSION_PROBLEM.NO_FILES;
  if (files.length > MAX_PRINT_REQUEST_FILES) return PRINT_SUBMISSION_PROBLEM.TOO_MANY_FILES;

  const totalBytes = files.reduce((total, { file }) => total + file.size, 0);
  if (totalBytes > settings.maxUploadMB * BYTES_PER_MB) return PRINT_SUBMISSION_PROBLEM.TOO_LARGE;

  const extensions = parseFileExtensions(settings.allowedFileTypes);
  if (files.some(({ filename }) => !extensions.includes(fileExtension(filename)))) {
    return PRINT_SUBMISSION_PROBLEM.FILE_TYPE;
  }

  if (hasDuplicateFilenames(files)) return PRINT_SUBMISSION_PROBLEM.DUPLICATE_NAME;
}
