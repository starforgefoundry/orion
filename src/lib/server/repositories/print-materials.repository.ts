import { ConflictError } from '$lib/errors';
import { isUniqueViolation } from '$lib/server/db/errors';
import { ACTIVE_FILAMENT_INDEX, schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { and, eq, type InferInsertModel } from 'drizzle-orm';

export type NewPrintMaterial = Omit<InferInsertModel<typeof schema.printMaterial>, 'id'>;

/** The service checks first; this catches two staff saving the same filament at once. */
async function rejectDuplicateFilament<T>(write: PromiseLike<T>) {
  try {
    return await write;
  } catch (error) {
    if (isUniqueViolation(error, ACTIVE_FILAMENT_INDEX)) {
      throw new ConflictError('That filament is already a material');
    }
    throw error;
  }
}

export class PrintMaterialsRepository extends BaseRepository {
  async create(dto: NewPrintMaterial) {
    const [material] = await rejectDuplicateFilament(
      this.db.insert(schema.printMaterial).values(dto).returning(),
    );
    return material;
  }

  /** Archived materials are included so a retired spool's tag ID is never handed out twice. */
  async getAll() {
    return await this.db.select().from(schema.printMaterial);
  }

  /** Every material that is not archived. */
  async getActive() {
    return await this.db
      .select()
      .from(schema.printMaterial)
      .where(eq(schema.printMaterial.archived, false));
  }

  /** Materials customers can pick for a new print request. */
  async getAvailable() {
    return await this.db
      .select()
      .from(schema.printMaterial)
      .where(
        and(eq(schema.printMaterial.archived, false), eq(schema.printMaterial.available, true)),
      );
  }

  async update(id: string, updates: Partial<typeof schema.printMaterial.$inferInsert>) {
    const [material] = await rejectDuplicateFilament(
      this.db
        .update(schema.printMaterial)
        .set(updates)
        .where(eq(schema.printMaterial.id, id))
        .returning(),
    );

    return material;
  }
}
