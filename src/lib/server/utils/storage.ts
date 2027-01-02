import { env } from '$env/dynamic/private';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, openAsBlob } from 'node:fs';
import { access, mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, posix, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { signUrl } from '$lib/server/utils/signed-url';

export const FILE_ROUTE = '/files';
/** OrionFarm reads this folder. The name is in its contract. */
export const PLATE_FILE_DIR = 'print-plates';
export const PLATE_PICTURE_DIR = 'print_plate_pictures';
export const PROJECT_FILE_DIR = 'print_project_files';
const UPLOAD_DIR = 'uploads';

export const SIGNED_PREFIXES = [
  'waivers/',
  'print_requests/',
  'service_requests/',
  `${PLATE_FILE_DIR}/`,
  `${PLATE_PICTURE_DIR}/`,
  `${PROJECT_FILE_DIR}/`,
  `${UPLOAD_DIR}/`,
];
const DEFAULT_STORAGE_DIR = 'storage';

export class InvalidStorageKeyError extends Error {}

function storageRoot() {
  return resolve(env.STORAGE_DIR || DEFAULT_STORAGE_DIR);
}

function isCanonicalKey(key: string) {
  return (
    posix.normalize(key) === key &&
    !key.startsWith('/') &&
    !key.endsWith('/') &&
    !key.includes('\\')
  );
}

export function storagePath(key: string) {
  if (!isCanonicalKey(key)) {
    throw new InvalidStorageKeyError(`Invalid storage key: ${key}`);
  }

  const root = storageRoot();
  const path = resolve(root, key);
  if (!path.startsWith(root + sep)) {
    throw new InvalidStorageKeyError(`Invalid storage key: ${key}`);
  }
  return path;
}

export async function saveFile(file: Blob, key: string) {
  const path = storagePath(key);
  await mkdir(dirname(path), { recursive: true });
  await pipeline(Readable.fromWeb(file.stream() as NodeReadableStream), createWriteStream(path));
  return key;
}

export class FileTooLargeError extends Error {}

export type ReceivedFile = { key: string; sha256: string; sizeBytes: number };

/** Writes an upload to a temporary file while it arrives. The caller moves or deletes the file. */
export async function receiveFile(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<ReceivedFile> {
  const key = `${UPLOAD_DIR}/${crypto.randomUUID()}`;
  const path = storagePath(key);
  const hash = createHash('sha256');
  let sizeBytes = 0;
  await mkdir(dirname(path), { recursive: true });

  try {
    await pipeline(
      Readable.fromWeb(body as NodeReadableStream<Uint8Array>),
      async function* (chunks: AsyncIterable<Uint8Array>) {
        for await (const chunk of chunks) {
          sizeBytes += chunk.byteLength;
          if (sizeBytes > maxBytes) throw new FileTooLargeError('The file is too large');
          hash.update(chunk);
          yield chunk;
        }
      },
      createWriteStream(path),
    );
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
  return { key, sha256: hash.digest('hex'), sizeBytes };
}

export async function moveFile(from: string, to: string) {
  const path = storagePath(to);
  await mkdir(dirname(path), { recursive: true });
  await rename(storagePath(from), path);
}

export async function deleteFile(key: string) {
  await rm(storagePath(key), { force: true });
}

export async function openFile(key: string) {
  const path = storagePath(key);
  const { size } = await stat(path);
  return { size, stream: createReadStream(path) };
}

/** Reads the file only when the blob is used, so a large upload stays out of memory. */
export async function openFileBlob(key: string) {
  return await openAsBlob(storagePath(key));
}

export function isMissingFile(e: unknown) {
  return (e as NodeJS.ErrnoException)?.code === 'ENOENT';
}

export async function fileExists(key: string) {
  try {
    await access(storagePath(key));
    return true;
  } catch (e) {
    if (isMissingFile(e)) return false;
    throw e;
  }
}

/** Returns whether there was a directory to delete. */
export async function deleteDirectory(key: string) {
  if (!(await fileExists(key))) return false;
  await rm(storagePath(key), { recursive: true });
  return true;
}

export function requiresSignature(key: string) {
  return SIGNED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function fileUrl(key: string): string;
export function fileUrl(key: string | null | undefined): string | null;
export function fileUrl(key: string | null | undefined): string | null {
  if (!key) return null;

  const url = `${FILE_ROUTE}/${encodeURI(key)}`;
  return requiresSignature(key) ? signUrl(url) : url;
}

/** A link to an upload that expires, or null once it is deleted. */
export async function storedFileUrl(key: string) {
  return (await fileExists(key)) ? fileUrl(key) : null;
}
