import type { Transaction } from '$lib/server/db';
import { BaseRepository } from '$lib/server/repositories/base.repository';

export class TransactionRepository extends BaseRepository {
  async run<T>(work: (tx: Transaction) => Promise<T>) {
    return await this.db.transaction(work);
  }
}
