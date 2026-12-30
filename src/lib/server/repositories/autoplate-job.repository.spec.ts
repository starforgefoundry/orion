import { AUTOPLATE_STATUS } from '$lib/utils/autoplate';
import { describeWithDatabase, useTestDatabase } from '$test/db';
import { expect, it } from 'vitest';
import { AutoplateJobRepository } from './autoplate-job.repository';

describeWithDatabase(AutoplateJobRepository.name, () => {
  const database = useTestDatabase('autoplate_job');

  it('does not change a job that ended', async () => {
    const repository = new AutoplateJobRepository(database.db);
    const material = await database.insert.printMaterial();
    const { id } = await database.insert.printRequest({ material: material.id });
    await repository.start(id, { notifyStaff: true });

    expect(await repository.updateWorking(id, { status: AUTOPLATE_STATUS.CANCELED })).toBe(true);
    expect(await repository.updateWorking(id, { status: AUTOPLATE_STATUS.READY })).toBe(false);

    expect(await repository.getForRequest(id)).toMatchObject({ status: AUTOPLATE_STATUS.CANCELED });
    expect(await repository.getWorking()).toEqual([]);
  });
});
