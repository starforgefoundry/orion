import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { DEVICE_GRANT_STATUS } from '$lib/utils/print-farm';
import { and, count, desc, eq, gt, isNull, lt, or, type InferInsertModel, lte } from 'drizzle-orm';
import { DateTime, type Duration } from 'luxon';

/** Device sign-ins and API tokens of the plugin. It gets and stores only hashes. */
export class PluginAuthRepository extends BaseRepository {
  async createGrant(grant: InferInsertModel<typeof schema.deviceGrant>) {
    await this.db.insert(schema.deviceGrant).values(grant);
  }

  async deleteGrantsExpiredBefore(cutoff: DateTime) {
    await this.db.delete(schema.deviceGrant).where(lt(schema.deviceGrant.expiresDate, cutoff));
  }

  async getGrantByDeviceCode(deviceCodeHash: string) {
    const [grant] = await this.db
      .select()
      .from(schema.deviceGrant)
      .where(eq(schema.deviceGrant.deviceCodeHash, deviceCodeHash));
    return grant;
  }

  async getPendingGrant(userCodeHash: string) {
    const [grant] = await this.db
      .select()
      .from(schema.deviceGrant)
      .where(and(eq(schema.deviceGrant.userCodeHash, userCodeHash), this.isPending()));
    return grant;
  }

  /** Two answers together change the grant one time. */
  async answerGrant(
    userCodeHash: string,
    status: typeof DEVICE_GRANT_STATUS.APPROVED | typeof DEVICE_GRANT_STATUS.DENIED,
    staffEmail: string,
  ) {
    const [grant] = await this.db
      .update(schema.deviceGrant)
      .set({ status, staffEmail })
      .where(and(eq(schema.deviceGrant.userCodeHash, userCodeHash), this.isPending()))
      .returning();
    return grant;
  }

  /** Records a poll. Returns false when the last poll was less than `interval` ago. */
  async recordPoll(id: string, interval: Duration) {
    const now = DateTime.now();
    const rows = await this.db
      .update(schema.deviceGrant)
      .set({ lastPollDate: now })
      .where(
        and(
          eq(schema.deviceGrant.id, id),
          or(
            isNull(schema.deviceGrant.lastPollDate),
            lte(schema.deviceGrant.lastPollDate, now.minus(interval)),
          ),
        ),
      )
      .returning({ id: schema.deviceGrant.id });
    return rows.length > 0;
  }

  /** The plugin gets its token one time, also when two pods get the poll. */
  async consumeGrant(id: string) {
    const [grant] = await this.db
      .update(schema.deviceGrant)
      .set({ status: DEVICE_GRANT_STATUS.CONSUMED })
      .where(
        and(
          eq(schema.deviceGrant.id, id),
          eq(schema.deviceGrant.status, DEVICE_GRANT_STATUS.APPROVED),
          gt(schema.deviceGrant.expiresDate, DateTime.now()),
        ),
      )
      .returning();
    return grant;
  }

  private isPending() {
    return and(
      eq(schema.deviceGrant.status, DEVICE_GRANT_STATUS.PENDING),
      gt(schema.deviceGrant.expiresDate, DateTime.now()),
    );
  }

  async addMiss(staffEmail: string) {
    await this.db.insert(schema.deviceCodeMiss).values({ staffEmail });
  }

  async countMissesSince(staffEmail: string, since: DateTime) {
    const [row] = await this.db
      .select({ misses: count() })
      .from(schema.deviceCodeMiss)
      .where(
        and(
          eq(schema.deviceCodeMiss.staffEmail, staffEmail),
          gt(schema.deviceCodeMiss.createdDate, since),
        ),
      );
    return row.misses;
  }

  async createToken(token: InferInsertModel<typeof schema.apiToken>) {
    await this.db.insert(schema.apiToken).values(token);
  }

  /** Finds a valid token and moves its last use to now. */
  async useToken(tokenHash: string, unusedSince: DateTime) {
    const [token] = await this.db
      .update(schema.apiToken)
      .set({ lastUsedDate: DateTime.now() })
      .where(
        and(
          eq(schema.apiToken.tokenHash, tokenHash),
          isNull(schema.apiToken.revokedDate),
          gt(schema.apiToken.lastUsedDate, unusedSince),
        ),
      )
      .returning();
    return token;
  }

  async getTokens(unusedSince: DateTime) {
    return await this.db
      .select()
      .from(schema.apiToken)
      .where(
        and(isNull(schema.apiToken.revokedDate), gt(schema.apiToken.lastUsedDate, unusedSince)),
      )
      .orderBy(desc(schema.apiToken.lastUsedDate));
  }

  async revokeToken(id: string) {
    await this.db
      .update(schema.apiToken)
      .set({ revokedDate: DateTime.now() })
      .where(eq(schema.apiToken.id, id));
  }
}
