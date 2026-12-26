import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { deleteDirectory, saveFile } from '$lib/server/utils/storage';
import { SERVICE_REQUEST_STATUS, storageFileName } from '$lib/utils/services';
import { and, desc, eq, inArray, isNull, lte, type InferInsertModel } from 'drizzle-orm';
import type { DateTime } from 'luxon';

const FINISHED_STATUSES = [
  SERVICE_REQUEST_STATUS.DONE,
  SERVICE_REQUEST_STATUS.PICKED_UP,
  SERVICE_REQUEST_STATUS.CANCELED,
];

export class ServiceRepository extends BaseRepository {
  // ── Catalog ──

  async create(data: InferInsertModel<typeof schema.service>) {
    const [created] = await this.db.insert(schema.service).values(data).returning();
    return created;
  }

  async update(id: string, updates: Partial<InferInsertModel<typeof schema.service>>) {
    const [updated] = await this.db
      .update(schema.service)
      .set(updates)
      .where(eq(schema.service.id, id))
      .returning();
    return updated;
  }

  async getById(id: string) {
    const [found] = await this.db.select().from(schema.service).where(eq(schema.service.id, id));
    return found;
  }

  async getAll() {
    return await this.db.select().from(schema.service).orderBy(schema.service.name);
  }

  async getEnabled() {
    return await this.db
      .select()
      .from(schema.service)
      .where(eq(schema.service.enabled, true))
      .orderBy(schema.service.name);
  }

  // ── Request ──

  async createRequest(data: InferInsertModel<typeof schema.serviceRequest>) {
    const [created] = await this.db.insert(schema.serviceRequest).values(data).returning();
    return created;
  }

  /** Each request with its service and payment, which every request has from submit. */
  private selectRequests() {
    return this.db
      .select({
        request: schema.serviceRequest,
        serviceName: schema.service.name,
        pricingMode: schema.service.pricingMode,
        payment: schema.payment,
      })
      .from(schema.serviceRequest)
      .innerJoin(schema.service, eq(schema.service.id, schema.serviceRequest.serviceId))
      .innerJoin(schema.payment, eq(schema.payment.id, schema.serviceRequest.paymentId))
      .$dynamic();
  }

  async getRequestById(id: string) {
    const [found] = await this.selectRequests().where(eq(schema.serviceRequest.id, id));
    return found;
  }

  async updateRequest(
    id: string,
    updates: Partial<InferInsertModel<typeof schema.serviceRequest>>,
  ) {
    const [updated] = await this.db
      .update(schema.serviceRequest)
      .set(updates)
      .where(eq(schema.serviceRequest.id, id))
      .returning();
    return updated;
  }

  async getRequests() {
    return await this.selectRequests().orderBy(desc(schema.serviceRequest.submissionDate));
  }

  /** Requests that have waited for pickup since before `doneBefore`, not yet reminded. */
  async getPickupReminderCandidates(doneBefore: DateTime) {
    return await this.selectRequests().where(
      and(
        eq(schema.serviceRequest.status, SERVICE_REQUEST_STATUS.DONE),
        lte(schema.serviceRequest.completionDate, doneBefore),
        isNull(schema.serviceRequest.pickupReminderSentDate),
      ),
    );
  }

  /** Marks the pickup reminder sent unless another sweep already did. */
  async claimPickupReminder(requestId: string, now: DateTime) {
    const claimed = await this.db
      .update(schema.serviceRequest)
      .set({ pickupReminderSentDate: now })
      .where(
        and(
          eq(schema.serviceRequest.id, requestId),
          isNull(schema.serviceRequest.pickupReminderSentDate),
        ),
      )
      .returning({ id: schema.serviceRequest.id });
    return claimed.length > 0;
  }

  async releasePickupReminder(requestId: string) {
    await this.db
      .update(schema.serviceRequest)
      .set({ pickupReminderSentDate: null })
      .where(eq(schema.serviceRequest.id, requestId));
  }

  async getRequestIdsFinishedBefore(cutoff: DateTime) {
    const requests = await this.db
      .select({ id: schema.serviceRequest.id })
      .from(schema.serviceRequest)
      .where(
        and(
          inArray(schema.serviceRequest.status, FINISHED_STATUSES),
          lte(schema.serviceRequest.completionDate, cutoff),
        ),
      );
    return requests.map(({ id }) => id);
  }

  async deleteRequestFiles(requestId: string) {
    return await deleteDirectory(`service_requests/${requestId}`);
  }

  async uploadRequestFile(requestId: string, fieldId: string, file: File) {
    const key = `service_requests/${requestId}/${fieldId}/${storageFileName(file.name)}`;
    return await saveFile(file, key);
  }
}
