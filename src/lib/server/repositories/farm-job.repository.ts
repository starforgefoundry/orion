import { farmJob, wantedFarmJob, type WantedFarmJob } from '$lib/server/db/farm-schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { RUN_STATE, type RunState } from '$lib/utils/print-farm';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';

// The keys are in the contract of OrionFarm.
const QUEUE_LOCK = sql`pg_advisory_xact_lock(7203, 2)`;

const HOLDABLE_STATES: RunState[] = [RUN_STATE.WAITING, RUN_STATE.TRANSFERRING];
const CANCELABLE_STATES: RunState[] = [...HOLDABLE_STATES, RUN_STATE.BLOCKED, RUN_STATE.REVIEW];

/**
 * The wanted prints in the schema of OrionFarm. Each write is one statement, and a write that
 * changes no row means that OrionFarm was faster. Each write takes the queue lock before it locks a
 * row, so two writers never wait for each other.
 */
export class FarmJobRepository extends BaseRepository {
  /** Take it after the lock of the print request, and before you read the order of the queue. */
  async lockQueue() {
    await this.db.execute(sql`select ${QUEUE_LOCK}`);
  }

  async getByIds(ids: string[]) {
    if (ids.length === 0) return [];
    return await this.db.select().from(farmJob).where(inArray(farmJob.id, ids));
  }

  /** The jobs that wait, also those with a hold. */
  async getWaiting() {
    return await this.db
      .select()
      .from(farmJob)
      .where(and(eq(farmJob.runState, RUN_STATE.WAITING), eq(farmJob.cancelled, false)))
      .orderBy(asc(farmJob.position), asc(farmJob.createdAt), asc(farmJob.id));
  }

  /** The first and the last position in use. Hold the queue lock. */
  async getEdges() {
    const [edges] = await this.db
      .select({
        first: sql<number>`coalesce(min(${farmJob.position}), 0)`.mapWith(Number),
        last: sql<number>`coalesce(max(${farmJob.position}), 0)`.mapWith(Number),
      })
      .from(farmJob)
      .where(and(eq(farmJob.runState, RUN_STATE.WAITING), eq(farmJob.cancelled, false)));
    return edges;
  }

  async insert(jobs: WantedFarmJob[]) {
    await this.lockQueue();
    await this.db.insert(wantedFarmJob).values(jobs);
  }

  /** Changes the jobs in `where`, and returns the ids of the changed jobs. */
  private async change(updates: Partial<WantedFarmJob>, where: (SQL | undefined)[]) {
    await this.lockQueue();
    const rows = await this.db
      .update(farmJob)
      .set(updates)
      .where(and(...where))
      .returning({ id: farmJob.id });
    return rows.map((row) => row.id);
  }

  /** A release is always permitted. A hold is refused after the start command. */
  async setHold(ids: string[], hold: boolean) {
    return await this.change({ hold }, [
      inArray(farmJob.id, ids),
      hold ? inArray(farmJob.runState, HOLDABLE_STATES) : undefined,
    ]);
  }

  async cancel(ids: string[]) {
    return await this.change({ cancelled: true }, [
      inArray(farmJob.id, ids),
      eq(farmJob.cancelled, false),
      inArray(farmJob.runState, CANCELABLE_STATES),
    ]);
  }

  async setTarget(id: string, targetPrinterId: string | null) {
    const changed = await this.change({ targetPrinterId }, [
      eq(farmJob.id, id),
      eq(farmJob.runState, RUN_STATE.WAITING),
      eq(farmJob.cancelled, false),
    ]);
    return changed.length > 0;
  }

  /** Numbers the jobs in the order of `ids`. Hold the queue lock. */
  async renumber(ids: string[]) {
    await this.lockQueue();
    await this.db.execute(sql`
      update ${farmJob} set position = ordered.position
      from unnest(${sql.param(ids)}::uuid[]) with ordinality as ordered (id, position)
      where ${farmJob.id} = ordered.id and ${farmJob.position} <> ordered.position`);
  }
}
