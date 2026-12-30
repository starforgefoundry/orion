import { env } from '$env/dynamic/private';
import { createReadStream, createWriteStream, openAsBlob } from 'node:fs';
import { access, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, posix, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { signUrl } from '$lib/server/utils/signed-url';

export const FILE_ROUTE = '/files';
export const SIGNED_PREFIXES = ['waivers/', 'print_requests/', 'service_requests/'];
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
