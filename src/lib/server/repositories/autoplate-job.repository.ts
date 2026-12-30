import { schema, type AutoplateJob } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { AUTOPLATE_STATUS } from '$lib/utils/autoplate';
import { and, eq } from 'drizzle-orm';
import { DateTime } from 'luxon';

export class AutoplateJobRepository extends BaseRepository {
  async start(printRequestId: string, { notifyStaff }: { notifyStaff: boolean }) {
    await this.db.insert(schema.autoplateJob).values({
      printRequestId,
      notifyStaff,
      status: AUTOPLATE_STATUS.WORKING,
      startedDate: DateTime.now(),
    });
  }

  async getForRequest(printRequestId: string) {
    const [job] = await this.db
      .select()
      .from(schema.autoplateJob)
      .where(eq(schema.autoplateJob.printRequestId, printRequestId));
    return job as AutoplateJob | undefined;
  }

  async getWorking() {
    return await this.db
      .select()
      .from(schema.autoplateJob)
      .where(eq(schema.autoplateJob.status, AUTOPLATE_STATUS.WORKING));
  }

  /** Returns false when the job already ended, so a cancel and a result cannot replace each other. */
  async updateWorking(printRequestId: string, updates: Partial<AutoplateJob>) {
    const updated = await this.db
      .update(schema.autoplateJob)
      .set(updates)
      .where(
        and(
          eq(schema.autoplateJob.printRequestId, printRequestId),
          eq(schema.autoplateJob.status, AUTOPLATE_STATUS.WORKING),
        ),
      )
      .returning();
    return updated.length > 0;
  }
}
