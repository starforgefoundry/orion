import { schema, type Semester, type ShiftChange, type WeeklyShift } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import type { SemesterView, ShiftChangeView, WeeklyShiftView } from '$lib/utils/shifts';
import { and, asc, eq, gt, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import type { InferInsertModel } from 'drizzle-orm';

type NewWeeklyShift = InferInsertModel<typeof schema.weeklyShift>;
type NewShiftChange = InferInsertModel<typeof schema.shiftChange>;

const sqlWeeklyShiftIsSet = sql`${schema.shiftChange.weeklyShiftId} is not null`;

export function toSemesterView({ id, name, startDate, endDate }: Semester): SemesterView {
  return { id, name, startDate, endDate };
}

export function toWeeklyShiftView(row: WeeklyShift): WeeklyShiftView {
  return {
    id: row.id,
    semesterId: row.semesterId,
    staffEmail: row.staffEmail,
    weekday: row.weekday,
    period: { start: row.startTime, end: row.endTime },
    fromDate: row.fromDate,
    untilDate: row.untilDate,
  };
}

export function toShiftChangeView(row: ShiftChange): ShiftChangeView {
  return {
    id: row.id,
    date: row.date,
    weeklyShiftId: row.weeklyShiftId,
    staffEmail: row.staffEmail,
    period: { start: row.startTime, end: row.endTime },
    isRemoved: row.isRemoved,
  };
}

/** Semesters, the weekly shifts in them and the one-time changes to single dates. */
export class ShiftRepository extends BaseRepository {
  async getSemesters() {
    return await this.db.select().from(schema.semester).orderBy(asc(schema.semester.startDate));
  }

  async getSemesterById(id: string) {
    const [row] = await this.db.select().from(schema.semester).where(eq(schema.semester.id, id));
    return row;
  }

  async createSemester(data: InferInsertModel<typeof schema.semester>) {
    const [row] = await this.db.insert(schema.semester).values(data).returning();
    return row;
  }

  async updateSemester(id: string, updates: Partial<InferInsertModel<typeof schema.semester>>) {
    const [row] = await this.db
      .update(schema.semester)
      .set(updates)
      .where(eq(schema.semester.id, id))
      .returning();
    return row;
  }

  /** Weekly shifts that repeat on at least one day from `startDate` to `endDate`. */
  async getWeeklyShiftsInRange(startDate: string, endDate: string) {
    return await this.db
      .select()
      .from(schema.weeklyShift)
      .where(
        and(
          lte(schema.weeklyShift.fromDate, endDate),
          gte(schema.weeklyShift.untilDate, startDate),
        ),
      );
  }

  async getWeeklyShiftsForSemester(semesterId: string) {
    return await this.db
      .select()
      .from(schema.weeklyShift)
      .where(eq(schema.weeklyShift.semesterId, semesterId));
  }

  async getWeeklyShiftById(id: string) {
    const [row] = await this.db
      .select()
      .from(schema.weeklyShift)
      .where(eq(schema.weeklyShift.id, id));
    return row;
  }

  async getWeeklyShiftsForStaff(staffEmail: string) {
    return await this.db
      .select()
      .from(schema.weeklyShift)
      .where(eq(schema.weeklyShift.staffEmail, staffEmail));
  }

  async createWeeklyShifts(data: NewWeeklyShift[]) {
    if (data.length === 0) return [];
    return await this.db.insert(schema.weeklyShift).values(data).returning();
  }

  async updateWeeklyShift(id: string, updates: Partial<NewWeeklyShift>) {
    const [row] = await this.db
      .update(schema.weeklyShift)
      .set(updates)
      .where(eq(schema.weeklyShift.id, id))
      .returning();
    return row;
  }

  async deleteWeeklyShift(id: string) {
    const [row] = await this.db
      .delete(schema.weeklyShift)
      .where(eq(schema.weeklyShift.id, id))
      .returning();
    return row;
  }

  async getChangesInRange(startDate: string, endDate: string) {
    return await this.db
      .select()
      .from(schema.shiftChange)
      .where(and(gte(schema.shiftChange.date, startDate), lte(schema.shiftChange.date, endDate)));
  }

  /** The change a weekly shift has on one date, if any. */
  async getChangeOn(weeklyShiftId: string, date: string) {
    const [row] = await this.db
      .select()
      .from(schema.shiftChange)
      .where(
        and(eq(schema.shiftChange.weeklyShiftId, weeklyShiftId), eq(schema.shiftChange.date, date)),
      );
    return row;
  }

  async deleteChangeOn(weeklyShiftId: string, date: string) {
    const [row] = await this.db
      .delete(schema.shiftChange)
      .where(
        and(eq(schema.shiftChange.weeklyShiftId, weeklyShiftId), eq(schema.shiftChange.date, date)),
      )
      .returning();
    return row;
  }

  /** Removes the changes to a weekly shift on dates it no longer repeats on. */
  async deleteChangesOutside(weeklyShiftId: string, fromDate: string, untilDate: string) {
    return await this.db
      .delete(schema.shiftChange)
      .where(
        and(
          eq(schema.shiftChange.weeklyShiftId, weeklyShiftId),
          or(lt(schema.shiftChange.date, fromDate), gt(schema.shiftChange.date, untilDate)),
        ),
      )
      .returning();
  }

  async getChangeById(id: string) {
    const [row] = await this.db
      .select()
      .from(schema.shiftChange)
      .where(eq(schema.shiftChange.id, id));
    return row;
  }

  async getChangesForWeeklyShifts(weeklyShiftIds: string[]) {
    if (weeklyShiftIds.length === 0) return [];
    return await this.db
      .select()
      .from(schema.shiftChange)
      .where(inArray(schema.shiftChange.weeklyShiftId, weeklyShiftIds));
  }

  async getChangesForStaff(staffEmail: string) {
    return await this.db
      .select()
      .from(schema.shiftChange)
      .where(eq(schema.shiftChange.staffEmail, staffEmail));
  }

  /** Saves the one change a weekly shift may have on its date. */
  async upsertChange(data: NewShiftChange) {
    if (!data.weeklyShiftId) {
      const [row] = await this.db.insert(schema.shiftChange).values(data).returning();
      return row;
    }
    const [row] = await this.db
      .insert(schema.shiftChange)
      .values(data)
      .onConflictDoUpdate({
        target: [schema.shiftChange.weeklyShiftId, schema.shiftChange.date],
        targetWhere: sqlWeeklyShiftIsSet,
        set: {
          staffEmail: data.staffEmail,
          startTime: data.startTime,
          endTime: data.endTime,
          isRemoved: data.isRemoved ?? false,
        },
      })
      .returning();
    return row;
  }

  async updateChange(id: string, updates: Partial<NewShiftChange>) {
    const [row] = await this.db
      .update(schema.shiftChange)
      .set(updates)
      .where(eq(schema.shiftChange.id, id))
      .returning();
    return row;
  }

  async deleteChange(id: string) {
    const [row] = await this.db
      .delete(schema.shiftChange)
      .where(eq(schema.shiftChange.id, id))
      .returning();
    return row;
  }

  /** Moves the changes on or after `fromDate` to the weekly shift that replaces their old one. */
  async moveChangesFrom(fromWeeklyShiftId: string, toWeeklyShiftId: string, fromDate: string) {
    await this.db
      .update(schema.shiftChange)
      .set({ weeklyShiftId: toWeeklyShiftId })
      .where(
        and(
          eq(schema.shiftChange.weeklyShiftId, fromWeeklyShiftId),
          gte(schema.shiftChange.date, fromDate),
        ),
      );
  }

  /** Removes the changes to a weekly shift on or after `fromDate`. */
  async deleteChangesFrom(weeklyShiftId: string, fromDate: string) {
    return await this.db
      .delete(schema.shiftChange)
      .where(
        and(
          eq(schema.shiftChange.weeklyShiftId, weeklyShiftId),
          gte(schema.shiftChange.date, fromDate),
        ),
      )
      .returning();
  }
}
