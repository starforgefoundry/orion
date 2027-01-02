import { schema, type PrintRequest } from '$lib/server/db/schema';
import { paginate, type PageRequest } from '$lib/server/db/pagination';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { isGroupCode, payerOf } from '$lib/server/repositories/billing-code.repository';
import { CLOSED_STATUSES, PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { and, count, desc, eq, ilike, inArray, lte, not, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DateTime } from 'luxon';

const FINISHED_STATUSES = [PRINT_REQUEST_STATUS.DONE, ...CLOSED_STATUSES];
const BOARD_CLOSED_LIMIT = 100;

const fileMaterial = alias(schema.printMaterial, 'file_material');

export type NewPrintRequest = {
  customer: { name: string; email: string };
  projectName: string;
  specialRequests?: string;
  isQuote?: boolean;
  material: string;
  billingCode?: string;
};

export type PrintRequestSearch = PageRequest & { query: string };

export class PrintRequestRepository extends BaseRepository {
  async submit(dto: NewPrintRequest) {
    const [printRequest] = await this.db
      .insert(schema.printRequest)
      .values({
        email: dto.customer.email,
        customerName: dto.customer.name,
        projectName: dto.projectName,
        specialRequests: dto.specialRequests ?? '',
        isQuote: dto.isQuote,
        status: PRINT_REQUEST_STATUS.IN_QUEUE,
        material: dto.material,
        billingCode: dto.billingCode ?? null,
      })
      .returning();
    return printRequest;
  }

  /** Every request that is not closed, and the newest closed ones. */
  async getAll() {
    const isClosed = inArray(schema.printRequest.status, CLOSED_STATUSES);
    const newestClosed = this.db
      .select({ id: schema.printRequest.id })
      .from(schema.printRequest)
      .where(isClosed)
      .orderBy(desc(schema.printRequest.submissionDate))
      .limit(BOARD_CLOSED_LIMIT);

    const results = await this.db
      .select()
      .from(schema.printRequest)
      .innerJoin(schema.printMaterial, eq(schema.printRequest.material, schema.printMaterial.id))
      .leftJoin(schema.payment, eq(schema.printRequest.paymentId, schema.payment.id))
      .where(or(not(isClosed), inArray(schema.printRequest.id, newestClosed)))
      .orderBy(desc(schema.printRequest.submissionDate));

    return results.map(({ print_request, print_material, payment }) => ({
      ...print_request,
      material: print_material,
      payment: payment,
    }));
  }

  async search(dto: PrintRequestSearch) {
    const where =
      dto.query.trim() !== ''
        ? or(
            ilike(schema.printRequest.projectName, `%${dto.query}%`),
            ilike(schema.printRequest.customerName, `%${dto.query}%`),
            ilike(schema.printRequest.email, `%${dto.query}%`),
          )
        : undefined;

    const { data, pagination } = await paginate(
      this.db
        .select({
          print_request: schema.printRequest,
          print_material: schema.printMaterial,
          payment: schema.payment,
        })
        .from(schema.printRequest)
        .innerJoin(schema.printMaterial, eq(schema.printRequest.material, schema.printMaterial.id))
        .leftJoin(schema.payment, eq(schema.printRequest.paymentId, schema.payment.id))
        .where(where)
        .orderBy(desc(schema.printRequest.submissionDate))
        .$dynamic(),
      this.db.select({ total: count() }).from(schema.printRequest).where(where),
      dto,
    );

    return {
      data: data.map(({ print_request, print_material, payment }) => ({
        ...print_request,
        material: print_material,
        payment,
      })),
      pagination,
    };
  }

  /** The newest requests that are not closed, for the send dialog. */
  async getOpen(query: string, limit: number) {
    const text = `%${query.trim()}%`;
    return await this.findOpen(
      limit,
      or(
        ilike(schema.printRequest.projectName, text),
        ilike(schema.printRequest.customerName, text),
      ),
    );
  }

  async getOpenById(id: string) {
    const [request] = await this.findOpen(1, eq(schema.printRequest.id, id));
    return request;
  }

  private async findOpen(limit: number, condition: SQL | undefined) {
    const rows = await this.db
      .select()
      .from(schema.printRequest)
      .leftJoin(schema.payment, eq(schema.printRequest.paymentId, schema.payment.id))
      .leftJoin(schema.billingCode, isGroupCode(schema.printRequest.billingCode))
      .leftJoin(schema.organization, eq(schema.billingCode.organizationId, schema.organization.id))
      .where(and(not(inArray(schema.printRequest.status, CLOSED_STATUSES)), condition))
      .orderBy(desc(schema.printRequest.submissionDate))
      .limit(limit);
    return rows.map(({ print_request, payment, organization }) => ({
      ...print_request,
      payment,
      organization,
    }));
  }

  async getIdsFinishedBefore(cutoff: DateTime) {
    const requests = await this.db
      .select({ id: schema.printRequest.id })
      .from(schema.printRequest)
      .where(
        and(
          inArray(schema.printRequest.status, FINISHED_STATUSES),
          lte(schema.printRequest.completionDate, cutoff),
        ),
      );
    return requests.map(({ id }) => id);
  }

  async getById(id: string) {
    const result = await this.db
      .select()
      .from(schema.printRequest)
      .innerJoin(schema.printMaterial, eq(schema.printRequest.material, schema.printMaterial.id))
      .leftJoin(schema.payment, eq(schema.printRequest.paymentId, schema.payment.id))
      .leftJoin(
        schema.printRequestFile,
        eq(schema.printRequest.id, schema.printRequestFile.printRequestId),
      )
      .leftJoin(fileMaterial, eq(schema.printRequestFile.materialId, fileMaterial.id))
      .leftJoin(schema.billingCode, isGroupCode(schema.printRequest.billingCode))
      .leftJoin(schema.organization, eq(schema.billingCode.organizationId, schema.organization.id))
      .where(eq(schema.printRequest.id, id));

    const [first] = result;
    if (!first) return undefined;

    return {
      ...first.print_request,
      organization: first.organization,
      organizationId: payerOf(first.billing_code, first.payment),
      payment: first.payment,
      material: first.print_material,
      files: result.flatMap((row) =>
        row.print_request_file ? [{ ...row.print_request_file, material: row.file_material }] : [],
      ),
    };
  }

  /**
   * Every change of a request, its plates or its payment takes this lock first. It also locks the
   * payment, so a card charge does not start before a new price is stored.
   */
  async lock(id: string) {
    const [request] = await this.db
      .select()
      .from(schema.printRequest)
      .where(eq(schema.printRequest.id, id))
      .for('update');
    if (!request?.paymentId) return;
    await this.db
      .select({ id: schema.payment.id })
      .from(schema.payment)
      .where(eq(schema.payment.id, request.paymentId))
      .for('update');
  }

  async getIdByPayment(paymentId: string) {
    const [request] = await this.db
      .select({ id: schema.printRequest.id })
      .from(schema.printRequest)
      .where(eq(schema.printRequest.paymentId, paymentId));
    return request?.id;
  }

  async update(id: string, updates: Partial<PrintRequest>) {
    return await this.db
      .update(schema.printRequest)
      .set(updates)
      .where(eq(schema.printRequest.id, id))
      .returning();
  }

  async updatePartQuantity(partId: string, quantity: number) {
    const result = await this.db
      .update(schema.printRequestFile)
      .set({ quantity })
      .where(eq(schema.printRequestFile.id, partId))
      .returning();

    return result;
  }
}
