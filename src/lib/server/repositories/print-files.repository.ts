import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { fileUrl, openFile, saveFile } from '$lib/server/utils/storage';
import { eq } from 'drizzle-orm';
import { Readable } from 'node:stream';

/** Waits to open the file until the ZIP reads it, so high quantities don't exhaust file handles. */
async function* readStoredFile(key: string) {
  yield* (await openFile(key)).stream;
}

export type UploadedPrintFile = {
  file: File;
  filename: string;
  quantity: number;
  material?: string;
};

export class PrintFilesRepository extends BaseRepository {
  async uploadFiles(printRequestId: string, files: UploadedPrintFile[]) {
    if (files.length === 0) return;

    const fileUploads = [];
    for (const file of files) {
      const uploadID = crypto.randomUUID();
      const key = await saveFile(file.file, `print_requests/${printRequestId}/${uploadID}`);

      fileUploads.push({
        id: uploadID,
        printRequestId: printRequestId,
        fileName: file.filename,
        fileUrl: key,
        quantity: file.quantity,
        materialId: file.material || null,
      });
    }

    await this.db.insert(schema.printRequestFile).values(fileUploads);
  }

  async getForRequest(id: string) {
    const files = await this.db
      .select()
      .from(schema.printRequestFile)
      .where(eq(schema.printRequestFile.printRequestId, id));

    return files.map((file) => ({ ...file, fileUrl: fileUrl(file.fileUrl) }));
  }

  async openForRequest(printRequestId: string) {
    const files = await this.db
      .select()
      .from(schema.printRequestFile)
      .where(eq(schema.printRequestFile.printRequestId, printRequestId));

    return files.map((file) => ({
      fileName: file.fileName,
      quantity: file.quantity,
      readStream: () => Readable.from(readStoredFile(file.fileUrl)),
    }));
  }
}
