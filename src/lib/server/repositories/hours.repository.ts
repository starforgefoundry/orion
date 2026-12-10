import { schema, type HoursExceptionRow } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { areaClosure, type HoursArea, type HoursException } from '$lib/utils/hours';
import { and, asc, eq, gte, lte } from 'drizzle-orm';

type ExceptionFields = Omit<HoursException, 'id'>;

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

  async createException(fields: ExceptionFields, createdByEmail: string) {
    const [row] = await this.db
      .insert(schema.hoursException)
      .values({ ...fields, createdByEmail })
      .returning();
    return toException(row);
  }

  async updateException(id: string, fields: ExceptionFields) {
    const [row] = await this.db
      .update(schema.hoursException)
      .set(fields)
      .where(eq(schema.hoursException.id, id))
      .returning();
    return row ? toException(row) : undefined;
  }

  async deleteException(id: string) {
    const [row] = await this.db
      .delete(schema.hoursException)
      .where(eq(schema.hoursException.id, id))
      .returning();
    return row ? toException(row) : undefined;
  }
}
