import {
  AFTER_STOP,
  FARM_EVENT,
  JOB_OUTCOME,
  LEDGER_ACCOUNT,
  STOP_REASON,
} from '$lib/utils/print-farm';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { describeWithDatabase } from '$test/db';
import { PRINTER, PURCHASE_CENTS, STAFF, useFarm, type TestFarm } from '$test/farm';
import { DateTime } from 'luxon';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FarmOutboxService } from './farm-outbox.service';
import { PrintQueueService } from './print-queue.service';

const PRINTED_MILLIGRAMS = 8000;

describeWithDatabase('FarmOutboxService', () => {
  const current = useFarm('farm_outbox_service');
  let farm: TestFarm;

  beforeEach(() => {
    ({ farm } = current);
  });

  async function requestJob() {
    const request = await farm.addRequest({ holdForPayment: false });
    return { request, job: await farm.sendJob({ request_id: request.id }) };
  }

  function messages() {
    return farm.mocks.discordRepository.notify.mock.calls.map(
      ([, message]) => message.embeds?.[0].title,
    );
  }

  /** Every failure is older than the longest delay, so the row is ready again. */
  async function skipDelay() {
    await farm.database.sql`
      update farm.outbox set failures = array(select t - interval '1 hour' from unnest(failures) t)`;
  }

  it('starts the request and stores the print and the printer', async () => {
    const { request, job } = await requestJob();

    await farm.start(job.id);

    expect(await farm.getJob(job.id)).toMatchObject({
      printerId: PRINTER.id,
      printerName: PRINTER.name,
      outcome: null,
      printId: expect.any(String),
    });
    expect((await farm.getRequest(request.id)).status).toBe(PRINT_REQUEST_STATUS.PRINTING);
  });

  describe('who pays', () => {
    it.each([
      ['request', 'finished', LEDGER_ACCOUNT.REQUEST],
      ['request', 'failed', LEDGER_ACCOUNT.WASTE],
      ['request', 'cancelled', LEDGER_ACCOUNT.WASTE],
      ['personal', 'finished', LEDGER_ACCOUNT.STAFF],
      ['personal', 'cancelled', LEDGER_ACCOUNT.STAFF],
      ['personal', 'failed', LEDGER_ACCOUNT.WASTE],
    ] as const)('a %s print that is %s: %s', async (owner, outcome, account) => {
      const job = owner === 'request' ? (await requestJob()).job : await farm.sendJob();

      await farm.print(job.id, { outcome, milligrams: PRINTED_MILLIGRAMS });

      expect(await farm.getLedger(job.id)).toMatchObject([
        {
          account,
          milligrams: PRINTED_MILLIGRAMS,
          purchaseCentsPerKg: PURCHASE_CENTS,
          staffEmail: account === LEDGER_ACCOUNT.STAFF ? STAFF : null,
          outboxId: expect.any(Number),
        },
      ]);
    });

    it('writes no ledger row while OrionFarm only observes', async () => {
      const { job } = await requestJob();

      await farm.print(job.id, { mode: 'observe' });

      expect((await farm.getJob(job.id)).outcome).toBe(JOB_OUTCOME.DONE);
      expect(await farm.getLedger(job.id)).toEqual([]);
    });
  });

  describe('a print that failed', () => {
    it('prints again at the front of the queue, two times', async () => {
      const { job } = await requestJob();
      const waiting = await farm.sendJob();

      await farm.print(job.id, { outcome: 'failed' });
      const [, second] = (await farm.getPlate(job.id)).jobs;
      const queue = await farm.repositories.farmJobRepository.getWaiting();
      expect(queue.map(({ id }) => id)).toEqual([second.id, waiting.id]);

      await farm.print(second.id, { outcome: 'failed' });
      const [, , third] = (await farm.getPlate(job.id)).jobs;
      await farm.print(third.id, { outcome: 'failed' });

      expect((await farm.getPlate(job.id)).jobs).toHaveLength(3);
    });

    it('makes no new job for a canceled request', async () => {
      const { request, job } = await requestJob();
      await farm.start(job.id);
      await farm.repositories.printRequestRepository.update(request.id, {
        status: PRINT_REQUEST_STATUS.CANCELED,
      });

      await farm.end(job.id, { outcome: 'failed' });

      expect((await farm.getPlate(job.id)).jobs).toHaveLength(1);
    });
  });

  it('follows the choice of a stop when the printer reports a failure', async () => {
    const { job } = await requestJob();
    await farm.start(job.id);
    await farm.repositories.printPlateRepository.addStop(job.id, {
      stopReason: STOP_REASON.STOPPED,
      afterStop: AFTER_STOP.CANCEL,
    });

    await farm.end(job.id, { outcome: 'failed' });

    const { jobs } = await farm.getPlate(job.id);
    expect(jobs).toMatchObject([{ outcome: JOB_OUTCOME.STOPPED }]);
  });

  it('makes no new job for a stop at the printer screen', async () => {
    const { job } = await requestJob();

    await farm.print(job.id, { outcome: 'cancelled' });

    expect((await farm.getPlate(job.id)).jobs).toMatchObject([{ outcome: JOB_OUTCOME.STOPPED }]);
  });

  it('stores why a job is blocked', async () => {
    const { job } = await requestJob();
    await farm.setRunState(job.id, 'blocked');

    await farm.emit(FARM_EVENT.JOB_BLOCKED, job.id, { reason: 'refused', detail: 'No SD card' });
    await farm.outbox.applyReady();

    expect((await farm.getJob(job.id)).outcomeText).toBe('No SD card');
  });

  describe('a row that fails', () => {
    async function breakResult() {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const broken = (await requestJob()).job;
      await farm.start(broken.id);
      const rowId = await farm.emit(FARM_EVENT.PRINT_ENDED, broken.id, { name: 'Broken' });
      return { broken, rowId };
    }

    it('is tried again three times, while the rows of other jobs continue', async () => {
      const { broken, rowId } = await breakResult();
      const blocked = await farm.emitEnd(broken.id);
      const other = (await requestJob()).job;
      await farm.print(other.id);

      expect((await farm.getJob(other.id)).outcome).toBe(JOB_OUTCOME.DONE);
      expect(await farm.outbox.getFailed()).toEqual([]);

      await skipDelay();
      await farm.outbox.applyReady();
      await skipDelay();
      await farm.outbox.applyReady();
      expect(await farm.outbox.getFailed()).toEqual([]);
      await skipDelay();
      await farm.outbox.applyReady();

      expect(await farm.outbox.getFailed()).toMatchObject([
        { outboxId: rowId, jobName: 'Test Project', printerName: PRINTER.name },
      ]);
      expect(messages()).toContain('❗ A print result was not applied');
      expect((await farm.getJob(broken.id)).outcome).toBeNull();
      expect(blocked).toBeGreaterThan(rowId);
    });

    it('waits before the next try', async () => {
      const { rowId } = await breakResult();

      await farm.outbox.applyReady();
      await farm.outbox.applyReady();

      const [row] = await farm.database.sql<{ tries: number }[]>`
        select cardinality(failures) as tries from farm.outbox where id = ${rowId}`;
      expect(row.tries).toBe(1);
    });

    it('is applied by "Apply again" after the repair, with the rows behind it', async () => {
      const { broken, rowId } = await breakResult();
      await farm.emitEnd(broken.id);
      await farm.outbox.applyReady();
      await farm.database.sql`
        update farm.outbox set type = 'dispatch.changed', payload = '{"on": true, "actor": "system"}'
        where id = ${rowId}`;

      await farm.outbox.applyAgain(rowId);

      expect((await farm.getJob(broken.id)).outcome).toBe(JOB_OUTCOME.DONE);
      await expect(farm.outbox.applyAgain(rowId)).rejects.toThrow('applied already');
    });
  });

  it('lets only one pod apply the results', async () => {
    const { job } = await requestJob();
    await farm.start(job.id);
    await farm.emitEnd(job.id, { outcome: 'failed' });
    const secondPod = farm.service(FarmOutboxService);

    await Promise.all([farm.outbox.applyReady(), secondPod.applyReady()]);
    await farm.outbox.applyReady();

    expect(await farm.getLedger(job.id)).toHaveLength(1);
    expect((await farm.getPlate(job.id)).jobs).toHaveLength(2);
  });

  describe('messages', () => {
    it.each<[string, string, Record<string, unknown>, string | null]>([
      [
        'an error that stops a print',
        FARM_EVENT.ERROR_RAISED,
        { code: '0300_0100', level: 'stop', text: 'Heatbed error' },
        '⚠️ Printer needs a person',
      ],
      [
        'an error that does not stop',
        FARM_EVENT.ERROR_RAISED,
        { code: '0300_0100', level: 'info', text: 'Clean the plate' },
        null,
      ],
      [
        'a check',
        FARM_EVENT.PRINTER_CHECK,
        { reason: 'print_unknown' },
        '⚠️ Printer needs a person',
      ],
      ['a lost printer', FARM_EVENT.PRINTER_CONNECTION, { state: 'offline' }, '🔌 Printer offline'],
      ['a printer that is back', FARM_EVENT.PRINTER_CONNECTION, { state: 'online' }, null],
      [
        'a printer that is only observed',
        FARM_EVENT.PRINTER_CONNECTION,
        { state: 'offline', printer_mode: 'observe' },
        null,
      ],
      [
        'automatic starts that are off',
        FARM_EVENT.DISPATCH_CHANGED,
        { on: false, actor: STAFF, note: 'Service' },
        '⏸️ Automatic starts are off',
      ],
    ])('%s', async (_, type, payload, title) => {
      await farm.emit(type, null, payload);

      await farm.outbox.applyReady();

      expect(messages()).toEqual(title ? [title] : []);
    });

    it('sends the end of a print, but not a stop', async () => {
      await farm.print((await requestJob()).job.id);
      await farm.print((await requestJob()).job.id, { outcome: 'failed' });
      await farm.print((await requestJob()).job.id, { outcome: 'cancelled' });

      expect(messages()).toEqual(['✅ Print finished', '❌ Print failed']);
    });

    it('sends nothing for a result that is older than 30 minutes', async () => {
      const { job } = await requestJob();
      await farm.start(job.id);
      const rowId = await farm.emitEnd(job.id);
      await farm.database.sql`
        update farm.outbox set created_at = now() - interval '31 minutes' where id = ${rowId}`;

      await farm.outbox.applyReady();

      expect((await farm.getJob(job.id)).outcome).toBe(JOB_OUTCOME.DONE);
      expect(messages()).toEqual([]);
    });
  });

  describe('checkHealth', () => {
    const NOW = DateTime.fromObject({ year: 2026, month: 12, day: 26, hour: 10 });

    it('sends one message after 5 minutes with no answer, from one pod', async () => {
      const secondPod = farm.service(FarmOutboxService);
      farm.mocks.farmRepository.isHealthy.mockResolvedValue(false);

      for (const minutes of [0, 4]) await farm.outbox.checkHealth(NOW.plus({ minutes }));
      expect(messages()).toEqual([]);

      await secondPod.checkHealth(NOW);
      for (const minutes of [5, 6]) {
        await farm.outbox.checkHealth(NOW.plus({ minutes }));
        await secondPod.checkHealth(NOW.plus({ minutes }));
      }
      expect(messages()).toEqual(['🔌 Farm offline']);
    });

    it('sends a new message after the farm was back', async () => {
      const check = async (healthy: boolean, minutes: number) => {
        farm.mocks.farmRepository.isHealthy.mockResolvedValue(healthy);
        await farm.outbox.checkHealth(NOW.plus({ minutes }));
      };

      for (const start of [0, 20]) {
        await check(false, start);
        await check(false, start + 5);
        await check(true, start + 6);
      }

      expect(messages()).toHaveLength(2);
    });
  });

  it('does nothing while the farm is off', async () => {
    const { job } = await requestJob();
    await farm.repositories.settingsRepository.setSetting('farm', { enabled: false });

    await farm.start(job.id);
    await farm.outbox.checkHealth();

    expect((await farm.getJob(job.id)).printId).toBeNull();
    expect(farm.mocks.farmRepository.isHealthy).not.toHaveBeenCalled();
  });

  it('keeps the grams of a print that ran after the cancel of its job', async () => {
    const { job } = await requestJob();
    await farm.service(PrintQueueService).cancelJob(job.id, STAFF);

    await farm.print(job.id, { milligrams: PRINTED_MILLIGRAMS });

    expect((await farm.getJob(job.id)).outcome).toBe(JOB_OUTCOME.CANCELED);
    expect(await farm.getLedger(job.id)).toMatchObject([{ milligrams: PRINTED_MILLIGRAMS }]);
  });
});
