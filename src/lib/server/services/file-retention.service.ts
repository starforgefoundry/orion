import { BaseService } from '$lib/server/services/base.service';
import type { PrintPlateRepository } from '$lib/server/repositories/print-plate.repository';
import { forEachSettled } from '$lib/server/utils/background';
import { isClosed } from '$lib/server/utils/print-jobs';
import { DateTime, Duration } from 'luxon';

const FILE_RETENTION = Duration.fromObject({ days: 30 });
const UNUSED_UPLOAD_RETENTION = Duration.fromObject({ hours: 24 });

type StoredPlate = Awaited<ReturnType<PrintPlateRepository['getByIds']>>[number];

/** The time from which the 30 days count, or null while a print can still need the file. */
function finishedDate({ request, jobs }: StoredPlate) {
  if (jobs.some((job) => job.endedDate === null)) return null;
  if (request) return isClosed(request) ? request.completionDate : null;
  return DateTime.max(...jobs.map((job) => job.endedDate!)) ?? null;
}

export class FileRetentionService extends BaseService {
  /** Deletes the files of requests and prints that finished long ago. The requests themselves stay. */
  async deleteExpiredFiles(now: DateTime = DateTime.now()) {
    const cutoff = now.minus(FILE_RETENTION);
    const [printRequestIds, serviceRequestIds] = await Promise.all([
      this.printRequestRepository.getIdsFinishedBefore(cutoff),
      this.serviceRepository.getRequestIdsFinishedBefore(cutoff),
    ]);

    return {
      printRequests: await this.deleteEach(printRequestIds, 'print request', async (id) => {
        const hadUploads = await this.printFilesRepository.deleteForRequest(id);
        const hadProjects = await this.printPlateFileRepository.deleteProjectFiles(id);
        return hadUploads || hadProjects;
      }),
      serviceRequests: await this.deleteEach(serviceRequestIds, 'service request', (id) =>
        this.serviceRepository.deleteRequestFiles(id),
      ),
      plateFiles: await this.deletePlateFiles(cutoff),
      unusedUploads: await this.deleteUnusedUploads(now.minus(UNUSED_UPLOAD_RETENTION)),
    };
  }

  /** A sliced file stays until the last of its requests and personal prints passes the cutoff. */
  private async deletePlateFiles(cutoff: DateTime) {
    const ids = (await this.printPlateFileRepository.getStored()).map((file) => file.id);
    return await this.deleteEach(ids, 'sliced file', (id) =>
      this.inTransaction(async ({ printPlateFileRepository, printPlateRepository }) => {
        const file = await printPlateFileRepository.lock(id);
        const plates = await printPlateRepository.getByIds(
          await printPlateFileRepository.getPlateIds(id),
        );
        const dates = plates.map(finishedDate);
        if (!file || plates.length === 0) return false;
        if (dates.some((date) => date === null || date > cutoff)) return false;
        await printPlateFileRepository.deleteStored(file);
        return true;
      }),
    );
  }

  private async deleteUnusedUploads(cutoff: DateTime) {
    const ids = (await this.printPlateFileRepository.getUnusedBefore(cutoff)).map(({ id }) => id);
    return await this.deleteEach(ids, 'unused upload', (id) =>
      this.inTransaction(async ({ printPlateFileRepository }) => {
        const file = await printPlateFileRepository.lock(id);
        const isUsed = (await printPlateFileRepository.getPlateIds(id)).length > 0;
        if (!file || isUsed || file.createdDate >= cutoff) return false;
        await printPlateFileRepository.remove(file);
        return true;
      }),
    );
  }

  private async deleteEach(
    ids: string[],
    label: string,
    deleteFiles: (id: string) => Promise<boolean>,
  ) {
    const deleted: string[] = [];
    await forEachSettled(
      ids,
      async (id) => {
        if (await deleteFiles(id)) deleted.push(id);
      },
      (id) => `delete files of ${label} ${id}`,
    );
    return deleted;
  }
}

export const fileRetentionService = new FileRetentionService();
