import { fileExists } from '$lib/server/utils/storage';
import { describeWithDatabase } from '$test/db';
import { useFarm } from '$test/farm';
import { newTestService } from '$test/utils';
import { DateTime } from 'luxon';
import { describe, expect, it, vi } from 'vitest';
import { FileRetentionService } from './file-retention.service';
import { PrintRequestService } from './print-request.service';

describe(FileRetentionService.name, () => {
  it('deletes files of requests that finished 30 days ago, past any that fail', async () => {
    const { sut, mocks } = newTestService(FileRetentionService);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.printRequestRepository.getIdsFinishedBefore.mockResolvedValue(['locked', 'gone', 'old']);
    mocks.printFilesRepository.deleteForRequest.mockImplementation(async (id) => {
      if (id === 'locked') throw new Error('EACCES');
      return id === 'old';
    });
    mocks.printPlateFileRepository.deleteProjectFiles.mockResolvedValue(false);
    mocks.printPlateFileRepository.getStored.mockResolvedValue([]);
    mocks.printPlateFileRepository.getUnusedBefore.mockResolvedValue([]);
    mocks.serviceRepository.getRequestIdsFinishedBefore.mockResolvedValue(['engraving']);
    mocks.serviceRepository.deleteRequestFiles.mockResolvedValue(true);

    const deleted = await sut.deleteExpiredFiles(DateTime.fromISO('2026-12-26T10:00Z'));

    const cutoff = DateTime.fromISO('2026-11-26T10:00Z');
    expect(mocks.printRequestRepository.getIdsFinishedBefore).toHaveBeenCalledWith(cutoff);
    expect(mocks.serviceRepository.getRequestIdsFinishedBefore).toHaveBeenCalledWith(cutoff);
    expect(deleted).toEqual({
      printRequests: ['old'],
      serviceRequests: ['engraving'],
      plateFiles: [],
      unusedUploads: [],
    });
  });
});

describeWithDatabase('the retention of sliced files', () => {
  const current = useFarm('file_retention');
  const LATER = DateTime.now().plus({ days: 31 });

  const remove = (now: DateTime) =>
    current.farm.service(FileRetentionService).deleteExpiredFiles(now);

  it('deletes a file 30 days after the last of its prints', async () => {
    const { farm } = current;
    const request = await farm.addRequest();
    const { plates } = await farm.send({ request_id: request.id });
    const personal = await farm.sendJob();
    await farm
      .service(PrintRequestService)
      .updatePrintRequestStatus(request.id, { status: 'canceled' });
    expect((await remove(LATER)).plateFiles).toEqual([]);

    await farm.print(personal.id);
    expect((await remove(LATER.minus({ days: 2 }))).plateFiles).toEqual([]);
    expect((await remove(LATER)).plateFiles).toEqual([plates[0].file.id]);

    expect((await farm.getPlate(personal.id)).file.deletedDate).not.toBeNull();
    const key = `print-plates/${plates[0].file.sha256}.gcode.3mf`;
    expect(await fileExists(key)).toBe(false);
    expect(await fileExists(`print_plate_pictures/${plates[0].file.sha256}/1.png`)).toBe(true);
  });

  it('deletes an upload that no plate uses after a day', async () => {
    const { upload_id } = await current.farm.upload();

    expect((await remove(DateTime.now())).unusedUploads).toEqual([]);
    expect((await remove(DateTime.now().plus({ days: 1 }))).unusedUploads).toEqual([upload_id]);
  });
});
