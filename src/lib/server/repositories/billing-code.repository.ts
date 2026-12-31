import { schema, type BillingCode, type Payment } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { and, asc, eq, sql, type Column, type InferInsertModel, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

type BillingCodeColumns = InferInsertModel<typeof schema.billingCode>;
export type NewBillingCode = Pick<BillingCodeColumns, 'code' | 'description' | 'organizationId'>;
export type BillingCodeUpdates = Partial<Pick<BillingCodeColumns, 'description' | 'archived'>>;

const candidate = alias(schema.billingCode, 'candidate');

/**
 * Customers type the code by hand, so each search and each join uses this. Old codes can differ only
 * in letter case, and then one code is the answer: first the exact one, then an active one.
 */
export function isGroupCode(code: string | Column) {
  return sql`${schema.billingCode.id} = (
    select ${candidate.id} from ${schema.billingCode} "candidate"
    where upper(${candidate.code}) = upper(${code})
    order by ${candidate.code} = ${code} desc, ${candidate.archived}, ${candidate.id}
    limit 1
  )`;
}

/** An archived code gives no new payer, and a bill keeps the payer that it has. */
export function payerOf(
  code: Pick<BillingCode, 'organizationId' | 'archived'> | null,
  payment: Pick<Payment, 'organizationId'> | null,
) {
  if (code?.archived) return payment?.organizationId ?? null;
  return code?.organizationId ?? null;
}

export class BillingCodeRepository extends BaseRepository {
  async create(dto: NewBillingCode) {
    const [billingCode] = await this.db.insert(schema.billingCode).values(dto).returning();
    return billingCode;
  }

  private selectWithOrganization(where: SQL | undefined) {
    return this.db
      .select({
        billingCode: schema.billingCode,
        organization: schema.organization,
      })
      .from(schema.billingCode)
      .leftJoin(schema.organization, eq(schema.billingCode.organizationId, schema.organization.id))
      .where(where)
      .orderBy(asc(schema.billingCode.code));
  }

  async getAll() {
    return await this.selectWithOrganization(eq(schema.billingCode.archived, false));
  }

  async getByOrganization(organizationId: string) {
    return await this.selectWithOrganization(
      and(
        eq(schema.billingCode.organizationId, organizationId),
        eq(schema.billingCode.archived, false),
      ),
    );
  }

  async getByCode(code: string) {
    const [billingCode] = await this.selectWithOrganization(
      and(isGroupCode(code), eq(schema.billingCode.archived, false)),
    );
    return billingCode;
  }

  async getByCodeIncludingArchived(code: string) {
    const [billingCode] = await this.selectWithOrganization(isGroupCode(code));
    return billingCode;
  }

  async update(id: string, updates: BillingCodeUpdates) {
    const [billingCode] = await this.db
      .update(schema.billingCode)
      .set(updates)
      .where(eq(schema.billingCode.id, id))
      .returning();

    return billingCode;
  }

  async archive(id: string) {
    await this.db
      .update(schema.billingCode)
      .set({ archived: true })
      .where(eq(schema.billingCode.id, id));
  }
}
