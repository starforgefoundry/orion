import { ConflictError } from '$lib/errors';
import { FarmOfflineError, FarmRefusedError } from '$lib/server/repositories/farm.repository';
import type { JobRecord } from '$lib/server/utils/print-jobs';
import {
  AFTER_STOP,
  HOLD_REASON,
  JOB_OUTCOME,
  LEDGER_ACCOUNT,
  type AfterStop,
} from '$lib/utils/print-farm';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { describeWithDatabase } from '$test/db';
import { farmPrinter, PRINTER, PURCHASE_CENTS, STAFF, useFarm, type TestFarm } from '$test/farm';
import { DateTime } from 'luxon';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrintQueueService } from './print-queue.service';

describeWithDatabase('PrintQueueService', () => {
  const current = useFarm('print_queue_service');
  let farm: TestFarm;
  let sut: PrintQueueService;

  beforeEach(() => {
    ({ farm } = current);
    sut = farm.service(PrintQueueService);
    farm.mocks.farmRepository.listPrints.mockResolvedValue([]);
  });

  async function requestJob() {
    const request = await farm.addRequest({ holdForPayment: false });
    return { request, job: await farm.sendJob({ request_id: request.id }) };
  }

  async function nextJobs(job: JobRecord) {
    return (await farm.getPlate(job.id)).jobs.filter((other) => other.id !== job.id);
  }

  async function queuedIds() {
    return (await sut.getQueue()).queued.map((job) => job.id);
  }

  describe('the order of the queue', () => {
    it('starts with the order of the sends', async () => {
      const jobs = [await farm.sendJob(), await farm.sendJob(), await farm.sendJob()];

      expect(await queuedIds()).toEqual(jobs.map((job) => job.id));
    });

    it('moves a job to the front and behind a different job', async () => {
      const [a, b, c] = [await farm.sendJob(), await farm.sendJob(), await farm.sendJob()];

      await sut.moveJob({ jobId: c.id, afterJobId: null });
      await sut.moveJob({ jobId: a.id, afterJobId: b.id });

      expect(await queuedIds()).toEqual([c.id, b.id, a.id]);
    });

    it('keeps both of two moves at the same time', async () => {
      const [a, b, c, d] = [
        await farm.sendJob(),
        await farm.sendJob(),
        await farm.sendJob(),
        await farm.sendJob(),
      ];

      await Promise.all([
        sut.moveJob({ jobId: d.id, afterJobId: a.id }),
        sut.moveJob({ jobId: b.id, afterJobId: c.id }),
      ]);

      expect(await queuedIds()).toEqual([a.id, d.id, c.id, b.id]);
    });

    it('refuses to move a job that started', async () => {
      const [first, second] = [await farm.sendJob(), await farm.sendJob()];
      await farm.start(first.id);

      await expect(sut.moveJob({ jobId: first.id, afterJobId: second.id })).rejects.toThrow(
        'The queue changed',
      );
    });
  });

  it('shows the jobs by their state', async () => {
    const queued = await farm.sendJob();
    const printing = await farm.sendJob();
    const held = await farm.sendJob();
    await farm.start(printing.id);
    await sut.setHold(held.id, true);

    const queue = await sut.getQueue();

    expect(queue.active.map((job) => job.id)).toEqual([printing.id]);
    expect(queue.queued.map((job) => job.id)).toEqual([queued.id]);
    expect(queue.held).toMatchObject([{ id: held.id, hold: HOLD_REASON.MANUAL }]);
  });

  describe('hold and cancel', () => {
    it('holds and releases a job', async () => {
      const job = await farm.sendJob();

      await sut.setHold(job.id, true);
      expect((await farm.getJob(job.id)).farm?.hold).toBe(true);
      await sut.setHold(job.id, false);
      expect((await farm.getJob(job.id)).farm?.hold).toBe(false);
    });

    it('keeps the payment hold when staff release a job', async () => {
      const request = await farm.addRequest();
      const job = await farm.sendJob({ request_id: request.id });

      await sut.setHold(job.id, false);

      expect((await farm.getJob(job.id)).farm?.hold).toBe(true);
    });

    it('cancels a job that waits, and refuses one that prints', async () => {
      const [waiting, printing] = [await farm.sendJob(), await farm.sendJob()];
      await farm.start(printing.id);

      await sut.cancelJob(waiting.id, STAFF);

      expect(await farm.getJob(waiting.id)).toMatchObject({
        outcome: JOB_OUTCOME.CANCELED,
        outcomeActor: STAFF,
        farm: { cancelled: true },
      });
      await expect(sut.cancelJob(printing.id, STAFF)).rejects.toBeInstanceOf(ConflictError);
    });

    it('cancels only the copies that did not start', async () => {
      const { plates } = await farm.send({ copies: 3 });
      const [first, ...others] = plates[0].jobs;
      await farm.start(first.id);

      await sut.cancelPlate(plates[0].plate.id, STAFF);

      expect((await farm.getJob(first.id)).outcome).toBeNull();
      for (const job of others) {
        expect((await farm.getJob(job.id)).outcome).toBe(JOB_OUTCOME.CANCELED);
      }
    });
  });

  it('refuses a target printer of a different model', async () => {
    const job = await farm.sendJob();
    farm.showPrinters(farmPrinter(), farmPrinter({ id: 'h2s-1', name: 'H2S 1', model: 'H2S' }));

    await expect(sut.setTarget({ jobId: job.id, printerId: 'h2s-1' })).rejects.toThrow(
      'needs a P1S',
    );
    await sut.setTarget({ jobId: job.id, printerId: PRINTER.id });
    expect((await farm.getJob(job.id)).farm?.targetPrinterId).toBe(PRINTER.id);
  });

  it('replaces a blocked job at its place in the queue', async () => {
    const [blocked, second] = [await farm.sendJob(), await farm.sendJob()];
    await farm.setRunState(blocked.id, 'blocked');

    await sut.retryJob(blocked.id, STAFF);

    const [next] = await nextJobs(blocked);
    expect(await queuedIds()).toEqual([next.id, second.id]);
  });

  describe('stop', () => {
    it('stores the choice before it sends the command', async () => {
      const { job } = await requestJob();
      await farm.start(job.id);
      let stored: JobRecord | undefined;
      farm.mocks.farmRepository.command.mockImplementation(async () => {
        stored = await farm.getJob(job.id);
        return { result: 'acknowledged', printer: farmPrinter() };
      });

      await sut.stopJob({ jobId: job.id, choice: AFTER_STOP.HOLD }, STAFF);

      expect(stored).toMatchObject({ stopReason: 'stopped', afterStop: AFTER_STOP.HOLD });
      expect(farm.mocks.farmRepository.command).toHaveBeenCalledWith(PRINTER.id, {
        type: 'stop',
        actor: STAFF,
        print_id: stored?.printId,
      });
    });

    it('keeps the choice before a refused stop, and the new one after a timeout', async () => {
      const { job } = await requestJob();
      await farm.start(job.id);
      const { command } = farm.mocks.farmRepository;
      const stop = (choice: AfterStop) => sut.stopJob({ jobId: job.id, choice }, STAFF);
      const refusal = new FarmRefusedError({
        type: 'print_mismatch',
        title: 'Conflict',
        status: 409,
      });

      command.mockRejectedValueOnce(refusal);
      await expect(stop(AFTER_STOP.AGAIN)).rejects.toThrow('Conflict');
      expect((await farm.getJob(job.id)).afterStop).toBeNull();

      command.mockRejectedValueOnce(new FarmOfflineError());
      await expect(stop(AFTER_STOP.CANCEL)).rejects.toThrow('offline');
      command.mockRejectedValueOnce(refusal);
      await expect(stop(AFTER_STOP.AGAIN)).rejects.toThrow('Conflict');
      expect((await farm.getJob(job.id)).afterStop).toBe(AFTER_STOP.CANCEL);
    });

    it.each([
      ['accepts', AFTER_STOP.CANCEL],
      ['refuses', null],
    ])('removes the choice of a refused press when the farm %s the next', async (answer, left) => {
      const { job } = await requestJob();
      await farm.start(job.id);
      const refusal = new FarmRefusedError({ type: 'not_live', title: 'No', status: 409 });
      const press = () => sut.stopJob({ jobId: job.id, choice: AFTER_STOP.CANCEL }, STAFF);
      const { command } = farm.mocks.farmRepository;
      const secondPress = async () => {
        if (answer === 'refuses') command.mockRejectedValueOnce(refusal);
        else command.mockResolvedValueOnce({ result: 'acknowledged', printer: farmPrinter() });
        return await press();
      };
      let second: Promise<unknown> | undefined;
      command.mockImplementationOnce(async () => {
        second = secondPress().catch(() => {});
        if (answer === 'accepts') await second;
        else await vi.waitFor(() => expect(command).toHaveBeenCalledTimes(2));
        throw refusal;
      });

      await expect(press()).rejects.toThrow('No');
      await second;

      expect((await farm.getJob(job.id)).afterStop).toBe(left);
    });

    it.each([
      [AFTER_STOP.AGAIN, [false]],
      [AFTER_STOP.HOLD, [true]],
      [AFTER_STOP.CANCEL, []],
    ])('%s decides the next job', async (choice, holds) => {
      const { job } = await requestJob();
      await farm.start(job.id);

      await sut.stopJob({ jobId: job.id, choice }, STAFF);
      await farm.end(job.id, { outcome: 'cancelled', endedBy: 'command' });

      expect((await nextJobs(job)).map((next) => next.farm?.hold)).toEqual(holds);
    });
  });

  describe('mark failed', () => {
    it('makes one new job when staff press two times', async () => {
      const { job } = await requestJob();
      await farm.print(job.id);

      const presses = await Promise.allSettled([
        sut.markFailed(job.id, STAFF),
        sut.markFailed(job.id, STAFF),
      ]);

      expect(presses.map((press) => press.status).toSorted()).toEqual(['fulfilled', 'rejected']);
      expect(await nextJobs(job)).toHaveLength(1);
      expect((await farm.getLedger(job.id)).map((row) => [row.account, row.milligrams])).toEqual([
        [LEDGER_ACCOUNT.REQUEST, 10_000],
        [LEDGER_ACCOUNT.REQUEST, -10_000],
        [LEDGER_ACCOUNT.WASTE, 10_000],
      ]);
    });

    it('moves a stopped personal print from the staff budget to waste', async () => {
      const job = await farm.sendJob();
      await farm.print(job.id, { outcome: 'cancelled' });
      expect(await farm.getLedger(job.id)).toMatchObject([
        { account: LEDGER_ACCOUNT.STAFF, staffEmail: STAFF },
      ]);

      await sut.markFailed(job.id, STAFF);

      expect((await farm.getLedger(job.id)).slice(1)).toMatchObject([
        { account: LEDGER_ACCOUNT.STAFF, staffEmail: STAFF, milligrams: -10_000 },
        { account: LEDGER_ACCOUNT.WASTE, staffEmail: null, milligrams: 10_000 },
      ]);
    });

    it('opens a request that was ready', async () => {
      const { request, job } = await requestJob();
      await farm.print(job.id);
      await farm.repositories.printRequestRepository.update(request.id, {
        status: PRINT_REQUEST_STATUS.DONE,
        completionDate: DateTime.now(),
      });

      await sut.markFailed(job.id, STAFF);

      expect(await farm.getRequest(request.id)).toMatchObject({
        status: PRINT_REQUEST_STATUS.PRINTING,
        completionDate: null,
      });
    });

    it('stops a print that runs, and prints it again', async () => {
      const { job } = await requestJob();
      await farm.start(job.id);

      await sut.markFailed(job.id, STAFF);
      await farm.end(job.id, { outcome: 'cancelled', endedBy: 'command' });

      expect((await farm.getJob(job.id)).outcome).toBe(JOB_OUTCOME.FAILED);
      expect(await nextJobs(job)).toHaveLength(1);
    });

    it('is refused after the pickup', async () => {
      const { request, job } = await requestJob();
      await farm.print(job.id);
      await farm.repositories.printRequestRepository.update(request.id, {
        status: PRINT_REQUEST_STATUS.PICKED_UP,
      });

      await expect(sut.markFailed(job.id, STAFF)).rejects.toThrow('has this print already');
    });
  });

  it('asks one time what follows a stop at the printer screen', async () => {
    const { job } = await requestJob();
    await farm.print(job.id, { outcome: 'cancelled' });
    expect((await sut.getQueue()).active).toMatchObject([
      { id: job.id, actions: expect.arrayContaining(['choose']) },
    ]);

    await sut.chooseAfterStop({ jobId: job.id, choice: AFTER_STOP.AGAIN });

    expect(await nextJobs(job)).toHaveLength(1);
    await expect(sut.chooseAfterStop({ jobId: job.id, choice: AFTER_STOP.AGAIN })).rejects.toThrow(
      'has a choice already',
    );
  });

  describe('the history', () => {
    it('prints a plate one more time at the back of the queue', async () => {
      const printed = await farm.sendJob();
      await farm.print(printed.id);
      const waiting = await farm.sendJob();

      await sut.reprint(printed.id);

      const [again] = await nextJobs(printed);
      expect(await queuedIds()).toEqual([waiting.id, again.id]);
    });

    it('does not print a plate of a closed request', async () => {
      const request = await farm.addRequest();
      const job = await farm.sendJob({ request_id: request.id, hold_for_payment: false });
      await farm.print(job.id);
      await farm.database.sql`update print_request set status = 'picked_up'`;

      await expect(sut.reprint(job.id)).rejects.toThrow('This request is closed');
    });

    it('does not print a deleted file', async () => {
      const job = await farm.sendJob();
      await farm.print(job.id);
      await farm.database.sql`update print_plate_file set deleted_date = now()`;

      await expect(sut.reprint(job.id)).rejects.toThrow('File deleted');
    });

    it('has the jobs and the prints from the printer screen, the newest first', async () => {
      const [older, newer] = [await farm.sendJob(), await farm.sendJob()];
      const at = (hour: number) => DateTime.fromObject({ year: 2026, month: 12, day: 20, hour });
      await farm.print(older.id, { endedAt: at(8) });
      await farm.print(newer.id, { endedAt: at(12) });
      farm.mocks.farmRepository.listPrints.mockResolvedValue([
        {
          id: crypto.randomUUID(),
          printer_id: PRINTER.id,
          name: 'From the screen',
          state: 'finished',
          started_at: at(9).toUTC().toISO()!,
          ended_at: at(10).toUTC().toISO()!,
          end_uncertain: false,
          percent: 100,
          slot_map: [],
          use: [],
        },
      ]);

      const { rows } = await sut.getHistory({});

      expect(rows.map((row) => (row.kind === 'job' ? row.job.id : row.print.name))).toEqual([
        newer.id,
        'From the screen',
        older.id,
      ]);
    });
  });

  describe('grams', () => {
    it('corrects a print with a reverse row and a new row', async () => {
      const job = await farm.sendJob();
      await farm.print(job.id, { milligrams: 10_000 });

      await sut.correctGrams(
        { jobId: job.id, use: [{ filamentIndex: 0, milligrams: 7000 }], reason: 'Scale' },
        STAFF,
      );

      expect((await farm.getLedger(job.id)).map((row) => row.milligrams)).toEqual([
        10_000, -10_000, 7000,
      ]);
      expect((await farm.getJob(job.id)).use).toMatchObject([
        { milligrams: 7000, source: 'manual' },
      ]);
    });

    it('puts a print with no job in waste, and replaces typed grams', async () => {
      const printId = crypto.randomUUID();
      for (const milligrams of [5000, 6000]) {
        await sut.setPrintGrams({ printId, materialId: farm.material.id, milligrams }, STAFF);
      }

      const rows = await farm.repositories.filamentLedgerRepository.getByPrints([printId]);
      expect(rows.map((row) => row.milligrams)).toEqual([5000, -5000, 6000]);
      expect(new Set(rows.map((row) => row.account))).toEqual(new Set([LEDGER_ACCOUNT.WASTE]));
    });

    it('counts grams that two staff members type at the same time one time', async () => {
      const dto = { printId: crypto.randomUUID(), materialId: farm.material.id, milligrams: 5000 };

      await Promise.all([sut.setPrintGrams(dto, STAFF), sut.setPrintGrams(dto, STAFF)]);

      const rows = await farm.repositories.filamentLedgerRepository.getByPrints([dto.printId]);
      expect(rows.reduce((total, row) => total + row.milligrams, 0)).toBe(5000);
    });

    it('refuses typed grams for a print of a plate that did not end', async () => {
      const job = await farm.sendJob();
      await farm.start(job.id);
      const printId = (await farm.getJob(job.id)).printId!;

      await expect(
        sut.setPrintGrams({ printId, materialId: farm.material.id, milligrams: 5000 }, STAFF),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('writes no ledger row for the corrections of an observed print', async () => {
      const job = await farm.sendJob();
      await farm.print(job.id, { mode: 'observe' });

      for (const milligrams of [0, 4000]) {
        const use = [{ filamentIndex: 0, milligrams }];
        await sut.correctGrams({ jobId: job.id, use, reason: 'Scale' }, STAFF);
      }

      expect(await farm.getLedger(job.id)).toEqual([]);
      expect((await farm.getJob(job.id)).use).toMatchObject([{ milligrams: 4000 }]);
    });

    it('writes a correction of a material as an adjustment', async () => {
      await sut.adjustMaterial(
        { materialId: farm.material.id, milligrams: -2000, reason: 'Lost spool end' },
        STAFF,
      );

      const rows = await farm.database.sql`
        select account, milligrams, purchase_cents_per_kg, actor from filament_ledger`;
      expect(rows).toEqual([
        {
          account: LEDGER_ACCOUNT.ADJUSTMENT,
          milligrams: -2000,
          purchase_cents_per_kg: PURCHASE_CENTS,
          actor: STAFF,
        },
      ]);
    });
  });
});
