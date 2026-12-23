import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import type { DateTime } from 'luxon';

export class DayPassRepository extends BaseRepository {
  async existsForOrder(squareOrderId: string) {
    const [pass] = await this.db
      .select({ id: schema.dayPass.id })
      .from(schema.dayPass)
      .where(eq(schema.dayPass.squareOrderId, squareOrderId))
      .limit(1);
    return pass !== undefined;
  }

  async createForOrder(
    memberId: string,
    squareOrderId: string,
    purchasedDate: DateTime,
    quantity: number,
  ) {
    // Ids derived from the order make a replayed or concurrent webhook a no-op.
    const rows = Array.from({ length: quantity }, (_, index) => ({
      id: `${squareOrderId}:${index}`,
      memberId,
      squareOrderId,
      purchasedDate,
    }));
    return await this.db.insert(schema.dayPass).values(rows).onConflictDoNothing().returning();
  }

  /** Returns undefined when `canGiveGuestPass` is false. */
  async createForGuest(
    guestId: string,
    hostMemberId: string,
    hostCycleEndDate: string,
    now: DateTime,
  ) {
    const [pass] = await this.db
      .insert(schema.dayPass)
      .values({
        memberId: guestId,
        hostMemberId,
        hostCycleEndDate,
        purchasedDate: now,
      })
      .onConflictDoNothing()
      .returning();
    return pass;
  }

  /** One guest pass per paid cycle, and only after the last one was used. */
  async canGiveGuestPass(hostMemberId: string, hostCycleEndDate: string) {
    const [blocking] = await this.db
      .select({ id: schema.dayPass.id })
      .from(schema.dayPass)
      .where(
        and(
          eq(schema.dayPass.hostMemberId, hostMemberId),
          or(
            eq(schema.dayPass.hostCycleEndDate, hostCycleEndDate),
            isNull(schema.dayPass.usedDate),
          ),
        ),
      )
      .limit(1);
    return blocking === undefined;
  }

  async listGivenByMember(hostMemberId: string) {
    return await this.db
      .select({ dayPass: schema.dayPass, guest: schema.member })
      .from(schema.dayPass)
      .innerJoin(schema.member, eq(schema.member.id, schema.dayPass.memberId))
      .where(eq(schema.dayPass.hostMemberId, hostMemberId))
      .orderBy(desc(schema.dayPass.purchasedDate));
  }

  async deleteUnused(id: string) {
    await this.db
      .delete(schema.dayPass)
      .where(and(eq(schema.dayPass.id, id), isNull(schema.dayPass.usedDate)));
  }

  async listByMember(memberId: string) {
    return await this.db
      .select()
      .from(schema.dayPass)
      .where(eq(schema.dayPass.memberId, memberId))
      .orderBy(desc(schema.dayPass.purchasedDate));
  }
}
