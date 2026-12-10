import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { fileUrl, saveFile } from '$lib/server/utils/storage';
import { CLASS_BOOKING_STATUS, CLASS_INSTANCE_STATUS } from '$lib/utils/classes';
import { and, eq, gte, inArray, isNull, lte, sum, type InferInsertModel } from 'drizzle-orm';
import type { DateTime } from 'luxon';

function withPhotoUrl<T extends { photoUrl: string | null }>(catalog: T): T {
  return { ...catalog, photoUrl: fileUrl(catalog.photoUrl) };
}

export class ClassRepository extends BaseRepository {
  // ── Catalog ──

  async createCatalog(data: InferInsertModel<typeof schema.classCatalog>) {
    const [catalog] = await this.db.insert(schema.classCatalog).values(data).returning();
    return catalog;
  }

  async updateCatalog(id: string, updates: Partial<InferInsertModel<typeof schema.classCatalog>>) {
    const [catalog] = await this.db
      .update(schema.classCatalog)
      .set(updates)
      .where(eq(schema.classCatalog.id, id))
      .returning();
    return catalog;
  }

  async getCatalogById(id: string) {
    const [catalog] = await this.db
      .select()
      .from(schema.classCatalog)
      .where(eq(schema.classCatalog.id, id));
    return catalog && withPhotoUrl(catalog);
  }

  async getAllCatalogs() {
    const catalogs = await this.db.select().from(schema.classCatalog);
    return catalogs.map(withPhotoUrl);
  }

  async uploadClassPhoto(catalogId: string, file: File): Promise<string> {
    const ext = file.name.split('.').pop() ?? 'jpg';
    const key = `classes/${catalogId}/${crypto.randomUUID()}.${ext}`;
    return await saveFile(file, key);
  }

  // ── Instance ──

  async createInstance(data: InferInsertModel<typeof schema.classInstance>) {
    const [instance] = await this.db.insert(schema.classInstance).values(data).returning();
    return instance;
  }

  async createInstances(data: InferInsertModel<typeof schema.classInstance>[]) {
    if (data.length === 0) return [];

    return await this.db.insert(schema.classInstance).values(data).returning();
  }

  async updateInstance(
    id: string,
    updates: Partial<InferInsertModel<typeof schema.classInstance>>,
  ) {
    const [instance] = await this.db
      .update(schema.classInstance)
      .set(updates)
      .where(eq(schema.classInstance.id, id))
      .returning();
    return instance;
  }

  async getInstanceById(id: string) {
    const [result] = await this.db
      .select()
      .from(schema.classInstance)
      .where(eq(schema.classInstance.id, id))
      .leftJoin(schema.user, eq(schema.classInstance.teacherEmail, schema.user.email))
      .leftJoin(schema.classCatalog, eq(schema.classInstance.classId, schema.classCatalog.id));

    if (!result) return null;

    return {
      ...result.class_instance,
      teacher: result.user,
      catalog: result.class_catalog && withPhotoUrl(result.class_catalog),
    };
  }

  /**
   * Scheduled instances, of one catalog when given, with only the teacher's public fields.
   * Staff queries should use `getAllInstances`, which returns the full user row.
   */
  async getScheduledInstances(classId?: string) {
    const results = await this.db
      .select({
        instance: schema.classInstance,
        teacherName: schema.user.name,
        teacherPicture: schema.user.picture,
      })
      .from(schema.classInstance)
      .where(
        and(
          classId === undefined ? undefined : eq(schema.classInstance.classId, classId),
          eq(schema.classInstance.status, CLASS_INSTANCE_STATUS.SCHEDULED),
        ),
      )
      .leftJoin(schema.user, eq(schema.classInstance.teacherEmail, schema.user.email));

    return results.map((r) => ({
      ...r.instance,
      teacher:
        r.teacherName !== null && r.teacherPicture !== null
          ? { name: r.teacherName, picture: r.teacherPicture }
          : null,
    }));
  }

  /** Scheduled classes from `startDate` to `endDate`, with their confirmed bookings. */
  async getScheduledWithBookingsInRange(startDate: string, endDate: string) {
    const rows = await this.db
      .select({ instance: schema.classInstance, className: schema.classCatalog.name })
      .from(schema.classInstance)
      .innerJoin(schema.classCatalog, eq(schema.classInstance.classId, schema.classCatalog.id))
      .where(
        and(
          eq(schema.classInstance.status, CLASS_INSTANCE_STATUS.SCHEDULED),
          gte(schema.classInstance.date, startDate),
          lte(schema.classInstance.date, endDate),
        ),
      );
    if (rows.length === 0) return [];

    const bookings = await this.db
      .select()
      .from(schema.classBooking)
      .where(
        and(
          inArray(
            schema.classBooking.instanceId,
            rows.map((row) => row.instance.id),
          ),
          eq(schema.classBooking.status, CLASS_BOOKING_STATUS.CONFIRMED),
        ),
      );

    return rows.map(({ instance, className }) => ({
      ...instance,
      className,
      bookings: bookings.filter((booking) => booking.instanceId === instance.id),
    }));
  }

  async getAllInstances() {
    const results = await this.db
      .select()
      .from(schema.classInstance)
      .leftJoin(schema.user, eq(schema.classInstance.teacherEmail, schema.user.email))
      .leftJoin(schema.classCatalog, eq(schema.classInstance.classId, schema.classCatalog.id));

    return results.map((r) => ({
      ...r.class_instance,
      teacher: r.user,
      catalog: r.class_catalog && withPhotoUrl(r.class_catalog),
    }));
  }

  async getScheduledInstancesByRecurrenceGroup(recurrenceGroupId: string, fromDate: string) {
    return await this.db
      .select()
      .from(schema.classInstance)
      .where(
        and(
          eq(schema.classInstance.recurrenceGroupId, recurrenceGroupId),
          gte(schema.classInstance.date, fromDate),
          eq(schema.classInstance.status, CLASS_INSTANCE_STATUS.SCHEDULED),
        ),
      );
  }

  // ── Booking ──

  async createBooking(data: InferInsertModel<typeof schema.classBooking>) {
    const [booking] = await this.db.insert(schema.classBooking).values(data).returning();
    return booking;
  }

  async getBookingById(id: string) {
    const [result] = await this.db
      .select()
      .from(schema.classBooking)
      .where(eq(schema.classBooking.id, id))
      .leftJoin(schema.payment, eq(schema.classBooking.paymentId, schema.payment.id))
      .leftJoin(schema.classInstance, eq(schema.classBooking.instanceId, schema.classInstance.id))
      .leftJoin(schema.classCatalog, eq(schema.classInstance.classId, schema.classCatalog.id));

    if (!result) return null;

    return {
      ...result.class_booking,
      payment: result.payment,
      instance: result.class_instance,
      catalog: result.class_catalog && withPhotoUrl(result.class_catalog),
    };
  }

  async getBookingByToken(token: string) {
    const [result] = await this.db
      .select()
      .from(schema.classBooking)
      .where(eq(schema.classBooking.bookingToken, token))
      .leftJoin(schema.payment, eq(schema.classBooking.paymentId, schema.payment.id))
      .leftJoin(schema.classInstance, eq(schema.classBooking.instanceId, schema.classInstance.id))
      .leftJoin(schema.classCatalog, eq(schema.classInstance.classId, schema.classCatalog.id));

    if (!result) return null;

    return {
      ...result.class_booking,
      payment: result.payment,
      instance: result.class_instance,
      catalog: result.class_catalog && withPhotoUrl(result.class_catalog),
    };
  }

  async updateBooking(id: string, updates: Partial<InferInsertModel<typeof schema.classBooking>>) {
    const [booking] = await this.db
      .update(schema.classBooking)
      .set(updates)
      .where(eq(schema.classBooking.id, id))
      .returning();
    return booking;
  }

  /** Marks the reminder sent unless another sweep already did. */
  async claimReminder(bookingId: string, now: DateTime) {
    const claimed = await this.db
      .update(schema.classBooking)
      .set({ reminderSentDate: now })
      .where(
        and(eq(schema.classBooking.id, bookingId), isNull(schema.classBooking.reminderSentDate)),
      )
      .returning({ id: schema.classBooking.id });
    return claimed.length > 0;
  }

  async releaseReminder(bookingId: string) {
    await this.db
      .update(schema.classBooking)
      .set({ reminderSentDate: null })
      .where(eq(schema.classBooking.id, bookingId));
  }

  private selectBookingsWithPayment() {
    return this.db
      .select({ booking: schema.classBooking, payment: schema.payment })
      .from(schema.classBooking)
      .leftJoin(schema.payment, eq(schema.classBooking.paymentId, schema.payment.id));
  }

  async getBookingsForInstance(instanceId: string) {
    const rows = await this.selectBookingsWithPayment().where(
      eq(schema.classBooking.instanceId, instanceId),
    );
    return rows.map(({ booking, payment }) => ({ ...booking, payment }));
  }

  async getConfirmedBookingsForInstance(instanceId: string) {
    const rows = await this.selectBookingsWithPayment().where(
      and(
        eq(schema.classBooking.instanceId, instanceId),
        eq(schema.classBooking.status, CLASS_BOOKING_STATUS.CONFIRMED),
      ),
    );
    return rows.map(({ booking, payment }) => ({ ...booking, payment }));
  }

  /** Dates are YYYY-MM-DD in Central time, both ends inclusive. */
  async getReminderCandidates(fromDate: string, toDate: string) {
    return await this.db
      .select({
        booking: schema.classBooking,
        instance: schema.classInstance,
        catalog: schema.classCatalog,
      })
      .from(schema.classBooking)
      .innerJoin(schema.classInstance, eq(schema.classBooking.instanceId, schema.classInstance.id))
      .innerJoin(schema.classCatalog, eq(schema.classInstance.classId, schema.classCatalog.id))
      .where(
        and(
          eq(schema.classBooking.status, CLASS_BOOKING_STATUS.CONFIRMED),
          eq(schema.classInstance.status, CLASS_INSTANCE_STATUS.SCHEDULED),
          isNull(schema.classBooking.reminderSentDate),
          gte(schema.classInstance.date, fromDate),
          lte(schema.classInstance.date, toDate),
        ),
      );
  }

  /** Confirmed seats per instance id; instances with no bookings are left out. */
  async getConfirmedSeatCounts(instanceIds: string[]): Promise<Map<string, number>> {
    if (instanceIds.length === 0) return new Map();

    const rows = await this.db
      .select({
        instanceId: schema.classBooking.instanceId,
        total: sum(schema.classBooking.quantity),
      })
      .from(schema.classBooking)
      .where(
        and(
          inArray(schema.classBooking.instanceId, instanceIds),
          eq(schema.classBooking.status, CLASS_BOOKING_STATUS.CONFIRMED),
        ),
      )
      .groupBy(schema.classBooking.instanceId);
    return new Map(rows.map((row) => [row.instanceId, Number(row.total ?? 0)]));
  }

  async getConfirmedBookingCount(instanceId: string): Promise<number> {
    const [result] = await this.db
      .select({ total: sum(schema.classBooking.quantity) })
      .from(schema.classBooking)
      .where(
        and(
          eq(schema.classBooking.instanceId, instanceId),
          eq(schema.classBooking.status, CLASS_BOOKING_STATUS.CONFIRMED),
        ),
      );
    return Number(result?.total ?? 0);
  }

  // ── Teacher / Google Calendar ──

  async setGoogleEventId(instanceId: string, eventId: string | null) {
    await this.db
      .update(schema.classInstance)
      .set({ googleEventId: eventId })
      .where(eq(schema.classInstance.id, instanceId));
  }

  async getScheduledInstanceIdsForTeacher(teacherEmail: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: schema.classInstance.id })
      .from(schema.classInstance)
      .where(
        and(
          eq(schema.classInstance.teacherEmail, teacherEmail),
          eq(schema.classInstance.status, CLASS_INSTANCE_STATUS.SCHEDULED),
        ),
      );
    return rows.map((r) => r.id);
  }

  // ── Staff ──
}
