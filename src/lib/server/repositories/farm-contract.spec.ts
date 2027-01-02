import { farmJob, farmOutbox, type WantedFarmJob } from '$lib/server/db/farm-schema';
import type { Transaction } from '$lib/server/db';
import { describeWithDatabase, useFarmDatabase } from '$test/db';
import { getTableColumns, sql } from 'drizzle-orm';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { FarmJobRepository } from './farm-job.repository';
import { FarmOutboxRepository } from './farm-outbox.repository';

const FORBIDDEN = { cause: { code: '42501' } };
const LOCK_TIMEOUT = { cause: { code: '55P03' } };
/** Has the grants of `orion`, but is no superuser. In CI, `orion` is one, and ignores its grants. */
const GRANTS_ROLE = sql.identifier('orion_grants');

describeWithDatabase('the contract of the schema farm', () => {
  const database = useFarmDatabase('farm_contract');

  function newJob(overrides: Partial<WantedFarmJob> = {}): WantedFarmJob {
    return {
      id: crypto.randomUUID(),
      filePath: `${'a'.repeat(64)}.gcode.3mf`,
      fileSha256: 'a'.repeat(64),
      plateIndex: 1,
      name: 'Bracket',
      printerModel: 'P1S',
      targetPrinterId: null,
      materials: [{ filament_index: 0, material_ref: 'pla', milligrams: 1000 }],
      plannedSeconds: 60,
      bedLeveling: true,
      flowCalibration: false,
      vibrationCalibration: false,
      timelapse: false,
      position: 1,
      hold: false,
      cancelled: false,
      ...overrides,
    };
  }

  /** Runs `work` with only the grants that Orion has in production. */
  async function asOrion<T>(work: (tx: Transaction) => Promise<T>) {
    return await database.db.transaction(async (tx) => {
      await tx.execute(sql`set local role ${GRANTS_ROLE}`);
      return await work(tx);
    });
  }

  beforeAll(async () => {
    await database.db.execute(sql`drop role if exists ${GRANTS_ROLE}`);
    await database.db.execute(sql`create role ${GRANTS_ROLE} in role orion`);
  });

  beforeEach(async () => {
    await database.sql`insert into farm.printer (id) values ('p1s-1')`;
  });

  it('permits each write of the job repository', async () => {
    const [first, second] = [newJob(), newJob({ position: 2 })];

    const waiting = await asOrion(async (tx) => {
      const jobs = new FarmJobRepository(tx);
      await jobs.lockQueue();
      await jobs.insert([first, second]);
      expect(await jobs.getEdges()).toEqual({ first: 1, last: 2 });
      await jobs.renumber([second.id, first.id]);
      expect(await jobs.setTarget(first.id, 'p1s-1')).toBe(true);
      expect(await jobs.setHold([first.id], true)).toEqual([first.id]);
      return await jobs.getWaiting();
    });

    expect(waiting.map((job) => [job.id, job.hold, job.targetPrinterId])).toEqual([
      [second.id, false, null],
      [first.id, true, 'p1s-1'],
    ]);
    expect(await asOrion((tx) => new FarmJobRepository(tx).cancel([first.id]))).toEqual([first.id]);
  });

  it.each<[string, (jobs: FarmJobRepository, id: string) => Promise<unknown>]>([
    ['insert', (jobs) => jobs.insert([newJob()])],
    ['setHold', (jobs, id) => jobs.setHold([id], true)],
    ['cancel', (jobs, id) => jobs.cancel([id])],
    ['setTarget', (jobs, id) => jobs.setTarget(id, null)],
    ['renumber', (jobs, id) => jobs.renumber([id])],
  ])('waits for the queue lock: %s', async (_, write) => {
    const job = newJob();
    await new FarmJobRepository(database.db).insert([job]);

    await database.db.transaction(async (first) => {
      await new FarmJobRepository(first).lockQueue();
      const second = database.db.transaction(async (tx) => {
        await tx.execute(sql`set local lock_timeout = '50ms'`);
        await write(new FarmJobRepository(tx), job.id);
      });
      await expect(second).rejects.toMatchObject(LOCK_TIMEOUT);
    });
  });

  it('permits each write of the outbox repository', async () => {
    await database.sql`insert into farm.outbox (type, payload) values ('dispatch.changed', '{}')`;

    await asOrion(async (tx) => {
      const outbox = new FarmOutboxRepository(tx);
      expect(await outbox.tryLock()).toBe(true);
      const row = (await outbox.getNextReady())!;
      expect((await outbox.addFailure(row.id, 0, 'wrong'))?.lastError).toBe('wrong');
      expect(await outbox.addFailure(row.id, 0, 'again')).toBeUndefined();
      expect(await outbox.clearFailures(row.id)).toBe(true);
      await outbox.markDone(row.id);
      expect(await outbox.getNextReady()).toBeUndefined();
    });
  });

  it('refuses a write to a column of OrionFarm', async () => {
    const job = newJob();
    await asOrion((tx) => new FarmJobRepository(tx).insert([job]));

    await expect(
      asOrion((tx) => tx.update(farmJob).set({ runState: 'ended' })),
    ).rejects.toMatchObject(FORBIDDEN);
    await expect(
      asOrion((tx) => tx.execute(sql`select * from farm.printer`)),
    ).rejects.toMatchObject(FORBIDDEN);
  });

  it.each([
    ['job', farmJob],
    ['outbox', farmOutbox],
  ] as const)('has the same columns as farm.%s', async (name, table) => {
    const rows = await database.sql<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_schema = 'farm' and table_name = ${name}`;

    expect(rows.map((row) => row.column_name).toSorted()).toEqual(
      Object.values(getTableColumns(table))
        .map((column) => column.name)
        .toSorted(),
    );
  });

  it('refuses a hold and a cancel after the start command', async () => {
    const job = newJob();
    const jobs = new FarmJobRepository(database.db);
    await jobs.insert([job]);
    await database.sql`update farm.job set run_state = 'starting', printer_id = 'p1s-1'`;

    expect(await jobs.setHold([job.id], true)).toEqual([]);
    expect(await jobs.cancel([job.id])).toEqual([]);
    expect(await jobs.setTarget(job.id, null)).toBe(false);
  });
});
