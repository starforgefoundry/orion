import { BillingCodeRepository } from '$lib/server/repositories/billing-code.repository';
import {
  BillingCodeService,
  BillingCodeTakenError,
} from '$lib/server/services/billing-code.service';
import { describeWithDatabase, useTestDatabase } from '$test/db';
import { newTestService } from '$test/utils';
import { expect, it } from 'vitest';

describeWithDatabase(BillingCodeRepository.name, () => {
  const database = useTestDatabase('billing_code');

  it('refuses a new code that differs from an old one only in letter case', async () => {
    const billingCodeRepository = new BillingCodeRepository(database.db);
    const service = new BillingCodeService({
      ...newTestService(BillingCodeService).mocks,
      billingCodeRepository,
    });
    const { id: organizationId } = await database.insert.organization();
    const create = (code: string) =>
      service.createBillingCode({ code, description: '', organizationId });
    await create('Acme');

    await expect(create('ACME')).rejects.toThrow(BillingCodeTakenError);
  });
});
