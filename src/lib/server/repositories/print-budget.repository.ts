import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { desc, eq, type InferInsertModel } from 'drizzle-orm';

/** Rows are only added. The newest limit and the newest reset apply. */
export class PrintBudgetRepository extends BaseRepository {
  async getChanges(staffEmail?: string) {
    return await this.db
      .select()
      .from(schema.staffPrintBudget)
      .where(staffEmail ? eq(schema.staffPrintBudget.staffEmail, staffEmail) : undefined)
      .orderBy(desc(schema.staffPrintBudget.createdDate));
  }

  async add(change: InferInsertModel<typeof schema.staffPrintBudget>) {
    await this.db.insert(schema.staffPrintBudget).values(change);
  }
}
