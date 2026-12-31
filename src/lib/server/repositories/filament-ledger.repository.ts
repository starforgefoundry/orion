import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { asc, eq, inArray, sql, type InferInsertModel } from 'drizzle-orm';

export type NewLedgerRow = InferInsertModel<typeof schema.filamentLedger>;

/** Rows are only added. */
export class FilamentLedgerRepository extends BaseRepository {
  /** A print with no plate has no row to lock. Take it before you read the rows of the print. */
  async lockPrint(printId: string) {
    await this.db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${printId}, 0))`);
  }

  async add(rows: NewLedgerRow[]) {
    if (rows.length > 0) await this.db.insert(schema.filamentLedger).values(rows);
  }

  async getByJobs(jobIds: string[]) {
    if (jobIds.length === 0) return [];
    return await this.db
      .select()
      .from(schema.filamentLedger)
      .where(inArray(schema.filamentLedger.jobId, jobIds))
      .orderBy(asc(schema.filamentLedger.createdDate));
  }

  async getByPrints(printIds: string[]) {
    if (printIds.length === 0) return [];
    return await this.db
      .select()
      .from(schema.filamentLedger)
      .where(inArray(schema.filamentLedger.printId, printIds))
      .orderBy(asc(schema.filamentLedger.createdDate));
  }

  async getByStaff(staffEmail: string) {
    return await this.db
      .select()
      .from(schema.filamentLedger)
      .where(eq(schema.filamentLedger.staffEmail, staffEmail))
      .orderBy(asc(schema.filamentLedger.createdDate));
  }
}
