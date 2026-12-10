import { schema, type HoursExceptionRow } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { areaClosure, type HoursArea, type HoursException } from '$lib/utils/hours';
import { and, asc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { ConflictError } from '$lib/errors';

type ExceptionFields = Omit<HoursException, 'id'>;

/** A Postgres advisory lock id, any number that no other code uses. */
const EXCEPTION_WRITE_LOCK = 2026_12_10;

function toException(row: HoursExceptionRow): HoursException {
  const { id, name, startDate, endDate, periods, closedAreas } = row;
  return { id, name, startDate, endDate, periods, closedAreas };
}

/** Holiday and special hours. The regular weekly hours live in settings. */
export class HoursRepository extends BaseRepository {
  /** Exceptions that end on or after `fromDate`, by start date. */
  async getExceptionsFrom(fromDate: string) {
    const rows = await this.db
      .select()
      .from(schema.hoursException)
      .where(gte(schema.hoursException.endDate, fromDate))
      .orderBy(asc(schema.hoursException.startDate));
    return rows.map(toException);
  }

  /** Exceptions with at least one day from `startDate` to `endDate`. */
  async getExceptionsInRange(startDate: string, endDate: string) {
    const rows = await this.db
      .select()
      .from(schema.hoursException)
      .where(
        and(
          lte(schema.hoursException.startDate, endDate),
          gte(schema.hoursException.endDate, startDate),
        ),
      );
    return rows.map(toException);
  }

  /** The exception that closes `area` on `date`, if any. */
  async getAreaClosure(area: HoursArea, date: string) {
    return areaClosure(await this.getExceptionsInRange(date, date), date, area);
  }

  async getExceptionById(id: string) {
    const [row] = await this.db
      .select()
      .from(schema.hoursException)
      .where(eq(schema.hoursException.id, id));
    return row ? toException(row) : undefined;
  }

  /**
   * Creates the exception, or updates it when `id` is set, unless its dates overlap another one.
   * The lock stops two saves from both passing the overlap check before either one writes.
   */
  async saveExceptionAlone(
    id: string | undefined,
    fields: ExceptionFields,
    createdByEmail: string,
  ) {
    return await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${EXCEPTION_WRITE_LOCK})`);
      const [overlapping] = await tx
        .select({ name: schema.hoursException.name })
        .from(schema.hoursException)
        .where(
          and(
            lte(schema.hoursException.startDate, fields.endDate),
            gte(schema.hoursException.endDate, fields.startDate),
            id ? ne(schema.hoursException.id, id) : undefined,
          ),
        )
        .limit(1);
      if (overlapping) {
        throw new ConflictError(
          `These dates overlap ${overlapping.name}. Change that one instead.`,
        );
      }

      const [row] = id
        ? await tx
            .update(schema.hoursException)
            .set(fields)
            .where(eq(schema.hoursException.id, id))
            .returning()
        : await tx
            .insert(schema.hoursException)
            .values({ ...fields, createdByEmail })
            .returning();
      return row ? toException(row) : undefined;
    });
  }

  async deleteException(id: string) {
    const [row] = await this.db
      .delete(schema.hoursException)
      .where(eq(schema.hoursException.id, id))
      .returning();
    return row ? toException(row) : undefined;
  }
}
