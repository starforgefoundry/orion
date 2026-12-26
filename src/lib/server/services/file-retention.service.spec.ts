import { newTestService } from '$test/utils';
import { DateTime } from 'luxon';
import { describe, expect, it, vi } from 'vitest';
import { FileRetentionService } from './file-retention.service';

describe(FileRetentionService.name, () => {
  it('deletes files of requests that finished 30 days ago, past any that fail', async () => {
    const { sut, mocks } = newTestService(FileRetentionService);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.printRequestRepository.getIdsFinishedBefore.mockResolvedValue(['locked', 'gone', 'old']);
    mocks.printFilesRepository.deleteForRequest.mockImplementation(async (id) => {
      if (id === 'locked') throw new Error('EACCES');
      return id === 'old';
    });
    mocks.serviceRepository.getRequestIdsFinishedBefore.mockResolvedValue(['engraving']);
    mocks.serviceRepository.deleteRequestFiles.mockResolvedValue(true);

    const deleted = await sut.deleteExpiredFiles(DateTime.fromISO('2026-12-26T10:00Z'));

    const cutoff = DateTime.fromISO('2026-11-26T10:00Z');
    expect(mocks.printRequestRepository.getIdsFinishedBefore).toHaveBeenCalledWith(cutoff);
    expect(mocks.serviceRepository.getRequestIdsFinishedBefore).toHaveBeenCalledWith(cutoff);
    expect(deleted).toEqual({ printRequests: ['old'], serviceRequests: ['engraving'] });
  });
});
