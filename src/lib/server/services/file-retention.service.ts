import { BaseService } from '$lib/server/services/base.service';
import { forEachSettled } from '$lib/server/utils/background';
import { DateTime, Duration } from 'luxon';

const FILE_RETENTION = Duration.fromObject({ days: 30 });

export class FileRetentionService extends BaseService {
  /** Deletes customer uploads of requests that finished long ago. The requests themselves stay. */
  async deleteExpiredFiles(now: DateTime = DateTime.now()) {
    const cutoff = now.minus(FILE_RETENTION);
    const [printRequestIds, serviceRequestIds] = await Promise.all([
      this.printRequestRepository.getIdsFinishedBefore(cutoff),
      this.serviceRepository.getRequestIdsFinishedBefore(cutoff),
    ]);

    return {
      printRequests: await this.deleteEach(printRequestIds, 'print request', (id) =>
        this.printFilesRepository.deleteForRequest(id),
      ),
      serviceRequests: await this.deleteEach(serviceRequestIds, 'service request', (id) =>
        this.serviceRepository.deleteRequestFiles(id),
      ),
    };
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
