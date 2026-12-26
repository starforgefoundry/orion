import { NotFoundError } from '$lib/errors';
import { BaseService } from '$lib/server/services/base.service';
import { signUrl } from '$lib/server/utils/signed-url';
import { copyFileNames } from '$lib/utils/print-request';
import JSZip from 'jszip';
import { Readable } from 'node:stream';

const DOWNLOAD_ROUTE = '/api/prints/download';

export class PrintFilesService extends BaseService {
  /** Null once the files are deleted. */
  async getDownloadUrl(printRequestId: string) {
    if (!(await this.printFilesRepository.areStored(printRequestId))) return null;
    return signUrl(`${DOWNLOAD_ROUTE}/${encodeURIComponent(printRequestId)}`);
  }

  async downloadRequestZIP(printRequestId: string) {
    const request = await this.printRequestRepository.getById(printRequestId);
    if (!request) {
      throw new NotFoundError('Print request not found');
    }
    if (!(await this.printFilesRepository.areStored(printRequestId))) {
      throw new NotFoundError('The files of this request are deleted');
    }

    const files = await this.printFilesRepository.openForRequest(printRequestId);

    const zip = new JSZip();
    for (const file of files) {
      for (const name of copyFileNames(file.fileName, file.quantity)) {
        zip.file(`${request.customerName} - ${name}`, file.readStream());
      }
    }

    return new Readable().wrap(zip.generateNodeStream({ streamFiles: true }));
  }
}

export const printFilesService = new PrintFilesService();
