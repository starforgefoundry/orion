import { NotFoundError } from '$lib/errors';
import { verifySignedUrl } from '$lib/server/utils/signed-url';
import { factory } from '$test/factory';
import { newTestService, type ServiceMocks } from '$test/utils';
import JSZip from 'jszip';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrintFilesService } from './print-files.service';

function storedFile(fileName: string, contents: string, quantity = 1) {
  return {
    fileName,
    quantity,
    readStream: () => Readable.from([Buffer.from(contents)]),
  };
}

async function unzip(zip: Readable) {
  return await JSZip.loadAsync(await buffer(zip));
}

describe(PrintFilesService.name, () => {
  let sut: PrintFilesService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(PrintFilesService));
  });

  describe('getDownloadUrl', () => {
    it('should return a signed link to the request ZIP', async () => {
      mocks.printFilesRepository.areStored.mockResolvedValue(true);

      const url = new URL((await sut.getDownloadUrl('request-abc'))!, 'https://orion.test');

      expect(url.pathname).toBe('/api/prints/download/request-abc');
      expect(verifySignedUrl(url)).toBe(true);
    });

    it('should return no link once the files are deleted', async () => {
      mocks.printFilesRepository.areStored.mockResolvedValue(false);

      expect(await sut.getDownloadUrl('request-abc')).toBeNull();
    });
  });

  describe('downloadRequestZIP', () => {
    beforeEach(() => {
      mocks.printRequestRepository.getById.mockResolvedValue(
        factory.printRequestDetail({ customerName: 'Gabe Smith' }),
      );
      mocks.printFilesRepository.areStored.mockResolvedValue(true);
    });

    it('should zip every stored file prefixed with the customer name', async () => {
      mocks.printFilesRepository.openForRequest.mockResolvedValue([
        storedFile('part1.stl', 'first'),
        storedFile('part2.stl', 'second'),
      ]);

      const archive = await unzip(await sut.downloadRequestZIP('request-multi'));

      expect(mocks.printFilesRepository.openForRequest).toHaveBeenCalledWith('request-multi');
      expect(await archive.file('Gabe Smith - part1_1.stl')?.async('string')).toBe('first');
      expect(await archive.file('Gabe Smith - part2_1.stl')?.async('string')).toBe('second');
    });

    it('should add one numbered file per ordered copy', async () => {
      mocks.printFilesRepository.openForRequest.mockResolvedValue([
        storedFile('part1.stl', 'first', 3),
        storedFile('part2.stl', 'second'),
      ]);

      const archive = await unzip(await sut.downloadRequestZIP('request-quantity'));

      expect(Object.keys(archive.files).sort()).toEqual([
        'Gabe Smith - part1_1.stl',
        'Gabe Smith - part1_2.stl',
        'Gabe Smith - part1_3.stl',
        'Gabe Smith - part2_1.stl',
      ]);
      expect(await archive.file('Gabe Smith - part1_3.stl')?.async('string')).toBe('first');
    });

    it('should reject when the request does not exist', async () => {
      mocks.printRequestRepository.getById.mockResolvedValue(undefined);

      await expect(sut.downloadRequestZIP('request-missing')).rejects.toThrow(
        'Print request not found',
      );
    });

    it('should reject an old link once the files are deleted', async () => {
      mocks.printFilesRepository.areStored.mockResolvedValue(false);

      await expect(sut.downloadRequestZIP('request-old')).rejects.toBeInstanceOf(NotFoundError);
    });

    it('should produce an empty archive when the request has no files', async () => {
      mocks.printFilesRepository.openForRequest.mockResolvedValue([]);

      const archive = await unzip(await sut.downloadRequestZIP('request-empty'));

      expect(Object.keys(archive.files)).toHaveLength(0);
    });

    it('should propagate missing file errors', async () => {
      mocks.printFilesRepository.openForRequest.mockRejectedValue(new Error('ENOENT'));

      await expect(sut.downloadRequestZIP('request-error')).rejects.toThrow('ENOENT');
    });
  });
});
