import { farmOutbox } from '$lib/server/db/farm-schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';

export const MAX_APPLY_TRIES = 4;

const tries = sql`cardinality(${farmOutbox.failures})`;
const isOpen = isNull(farmOutbox.doneAt);
const isFailed = sql`${tries} >= ${MAX_APPLY_TRIES}`;
const delayIsOver = sql`(${tries} = 0 or now() >= ${farmOutbox.failures}[${tries}] +
  (array[interval '2 seconds', interval '1 minute', interval '10 minutes'])[${tries}])`;
const isFirstOfJob = sql`not exists (
  select 1 from ${farmOutbox} as earlier
  where earlier.job_id = ${farmOutbox.jobId}
    and earlier.id < ${farmOutbox.id}
    and earlier.done_at is null)`;

/** The results that OrionFarm writes for Orion. The keys of the lock are in its contract. */
export class FarmOutboxRepository extends BaseRepository {
  /** One reader in all pods. The lock ends with the transaction. */
  async tryLock() {
    const [row] = await this.db.execute<{ locked: boolean }>(
      sql`select pg_try_advisory_xact_lock(7203, 3) as locked`,
    );
    return row.locked;
  }

  async getNextReady() {
    const [row] = await this.db
      .select()
      .from(farmOutbox)
      .where(and(isOpen, sql`not ${isFailed}`, delayIsOver, isFirstOfJob))
      .orderBy(asc(farmOutbox.id))
      .limit(1);
    return row;
  }

  async markDone(id: number) {
    await this.db
      .update(farmOutbox)
      .set({ doneAt: sql`now()` })
      .where(eq(farmOutbox.id, id));
  }

  /** Counts a failure one time, also when two pods read the row together. */
  async addFailure(id: number, seenFailures: number, error: string) {
    const [row] = await this.db
      .update(farmOutbox)
      .set({ failures: sql`${farmOutbox.failures} || now()`, lastError: error })
      .where(and(eq(farmOutbox.id, id), isOpen, sql`${tries} = ${seenFailures}`))
      .returning();
    return row;
  }

  async getFailed() {
    return await this.db
      .select()
      .from(farmOutbox)
      .where(and(isOpen, isFailed))
      .orderBy(asc(farmOutbox.id));
  }

  async clearFailures(id: number) {
    const rows = await this.db
      .update(farmOutbox)
      .set({ failures: sql`'{}'` })
      .where(and(eq(farmOutbox.id, id), isOpen))
      .returning({ id: farmOutbox.id });
    return rows.length > 0;
  }
}
