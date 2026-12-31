import { schema, type PrintPlateFile } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import type { SlicedFile } from '$lib/server/utils/sliced-file';
import {
  deleteDirectory,
  deleteFile,
  moveFile,
  PLATE_FILE_DIR,
  PLATE_PICTURE_DIR,
  PROJECT_FILE_DIR,
  receiveFile,
  saveFile,
  type ReceivedFile,
} from '$lib/server/utils/storage';
import { and, desc, eq, inArray, isNull, lt, max, notExists } from 'drizzle-orm';
import { DateTime } from 'luxon';

export function plateFileName({ sha256 }: Pick<PrintPlateFile, 'sha256'>) {
  return `${sha256}.gcode.3mf`;
}

export function pictureKey({ sha256 }: Pick<PrintPlateFile, 'sha256'>, plateIndex: number) {
  return `${PLATE_PICTURE_DIR}/${sha256}/${plateIndex}.png`;
}

function plateFileKey(file: Pick<PrintPlateFile, 'sha256'>) {
  return `${PLATE_FILE_DIR}/${plateFileName(file)}`;
}

export type NewProjectFile = {
  printRequestId: string;
  printerModel: string;
  name: string;
  actorEmail: string | null;
};

// `#` ends the path of a URL, and the others are not permitted in a file name.
const FORBIDDEN_FILE_NAME_CHARACTERS = /[/\\<>:"|?*#\p{Cc}]/gu;
// Linux permits 255 bytes, and the version and the extension need some of them.
const MAX_FILE_NAME_BYTES = 200;

/** Cuts the text before the character that is not complete. */
function truncateBytes(text: string, maxBytes: number) {
  return new TextDecoder().decode(Buffer.from(text).subarray(0, maxBytes), { stream: true });
}

/** OrcaSlicer shows this name, so it has the version and the extension. */
function projectFileName(name: string, version: number) {
  const base = name.replace(/\.3mf$/i, '').replace(FORBIDDEN_FILE_NAME_CHARACTERS, '-');
  return `${truncateBytes(base, MAX_FILE_NAME_BYTES)} v${version}.3mf`;
}

/** The sliced files, their pictures and the project files. */
export class PrintPlateFileRepository extends BaseRepository {
  async receive(body: ReadableStream<Uint8Array>, maxBytes: number) {
    return await receiveFile(body, maxBytes);
  }

  async discard(received: ReceivedFile) {
    await deleteFile(received.key);
  }

  async getById(id: string) {
    const [file] = await this.db
      .select()
      .from(schema.printPlateFile)
      .where(eq(schema.printPlateFile.id, id));
    return file;
  }

  /** Keeps the file from the nightly delete until the transaction ends. */
  async lock(id: string) {
    const [file] = await this.db
      .select()
      .from(schema.printPlateFile)
      .where(eq(schema.printPlateFile.id, id))
      .for('update');
    return file;
  }

  /** Stores an upload by its content, so the same file is stored one time. Needs a transaction. */
  async store(received: ReceivedFile, sliced: SlicedFile, fileName: string, actorEmail: string) {
    const { sha256, sizeBytes } = received;
    const { printerModel, nozzle, plates, pictures } = sliced;
    const [file] = await this.db
      .insert(schema.printPlateFile)
      .values({ sha256, sizeBytes, fileName, printerModel, nozzle, plates, actorEmail })
      .onConflictDoUpdate({
        target: schema.printPlateFile.sha256,
        set: { plates, createdDate: DateTime.now(), deletedDate: null },
      })
      .returning();

    for (const [plateIndex, picture] of pictures) {
      await saveFile(
        new File([new Uint8Array(picture)], 'plate.png'),
        pictureKey(file, plateIndex),
      );
    }
    await moveFile(received.key, plateFileKey(file));
    return file;
  }

  /** The version counts for each request and printer model. Needs the lock of the request. */
  async addProjectFile(received: ReceivedFile, file: NewProjectFile) {
    const [{ newest }] = await this.db
      .select({ newest: max(schema.printProjectFile.version) })
      .from(schema.printProjectFile)
      .where(
        and(
          eq(schema.printProjectFile.printRequestId, file.printRequestId),
          eq(schema.printProjectFile.printerModel, file.printerModel),
        ),
      );
    const id = crypto.randomUUID();
    const version = (newest ?? 0) + 1;
    const fileKey = `${PROJECT_FILE_DIR}/${file.printRequestId}/${id}/${projectFileName(file.name, version)}`;
    const [row] = await this.db
      .insert(schema.printProjectFile)
      .values({ ...file, id, fileKey, version })
      .returning();
    await moveFile(received.key, fileKey);
    return row;
  }

  async getProjectFiles(printRequestIds: string[]) {
    if (printRequestIds.length === 0) return [];
    return await this.db
      .select()
      .from(schema.printProjectFile)
      .where(inArray(schema.printProjectFile.printRequestId, printRequestIds))
      .orderBy(desc(schema.printProjectFile.createdDate));
  }

  async deleteProjectFiles(printRequestId: string) {
    return await deleteDirectory(`${PROJECT_FILE_DIR}/${printRequestId}`);
  }

  async getStored() {
    return await this.db
      .select()
      .from(schema.printPlateFile)
      .where(isNull(schema.printPlateFile.deletedDate));
  }

  /** Uploads that no plate uses. */
  async getUnusedBefore(cutoff: DateTime) {
    return await this.db
      .select()
      .from(schema.printPlateFile)
      .where(
        and(
          lt(schema.printPlateFile.createdDate, cutoff),
          notExists(
            this.db
              .select()
              .from(schema.printPlate)
              .where(eq(schema.printPlate.plateFileId, schema.printPlateFile.id)),
          ),
        ),
      );
  }

  async getPlateIds(fileId: string) {
    const rows = await this.db
      .select({ id: schema.printPlate.id })
      .from(schema.printPlate)
      .where(eq(schema.printPlate.plateFileId, fileId));
    return rows.map((row) => row.id);
  }

  /** Deletes the sliced file. The row and the pictures stay for the history. Hold the lock. */
  async deleteStored(file: PrintPlateFile) {
    await deleteFile(plateFileKey(file));
    await this.db
      .update(schema.printPlateFile)
      .set({ deletedDate: DateTime.now() })
      .where(eq(schema.printPlateFile.id, file.id));
  }

  /** Removes an upload that has no plate. Hold the lock. */
  async remove(file: PrintPlateFile) {
    await this.db.delete(schema.printPlateFile).where(eq(schema.printPlateFile.id, file.id));
    await deleteDirectory(`${PLATE_PICTURE_DIR}/${file.sha256}`);
    await deleteFile(plateFileKey(file));
  }
}
