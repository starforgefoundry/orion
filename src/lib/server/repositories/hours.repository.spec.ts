import { ConflictError } from '$lib/errors';
import { HOURS_AREA } from '$lib/utils/hours';
import { describeWithDatabase, useTestDatabase } from '$test/db';
import { beforeEach, describe, expect, it } from 'vitest';
import { HoursRepository } from './hours.repository';

const STAFF_EMAIL = 'staff@starforgefoundry.com';

const christmas = {
  name: 'Christmas',
  startDate: '2026-12-24',
  endDate: '2026-12-26',
  periods: [],
  closedAreas: [HOURS_AREA.CAR_BAY],
};

describeWithDatabase(HoursRepository.name, () => {
  const database = useTestDatabase('hours');
  let repository: HoursRepository;

  beforeEach(async () => {
    repository = new HoursRepository(database.db);
    await database.insert.user({ email: STAFF_EMAIL });
  });

  describe('saveExceptionAlone', () => {
    it('rejects dates that overlap another exception', async () => {
      await repository.saveExceptionAlone(undefined, christmas, STAFF_EMAIL);

      await expect(
        repository.saveExceptionAlone(
          undefined,
          { ...christmas, name: 'Boxing Day', startDate: '2026-12-26', endDate: '2026-12-26' },
          STAFF_EMAIL,
        ),
      ).rejects.toThrow(ConflictError);
    });

    it('lets an exception keep its own dates when it is edited', async () => {
      const saved = await repository.saveExceptionAlone(undefined, christmas, STAFF_EMAIL);

      const edited = await repository.saveExceptionAlone(
        saved!.id,
        { ...christmas, name: 'Christmas Break' },
        STAFF_EMAIL,
      );

      expect(edited?.name).toBe('Christmas Break');
    });

    it('saves only one of two overlapping exceptions saved at the same time', async () => {
      const results = await Promise.allSettled([
        repository.saveExceptionAlone(undefined, christmas, STAFF_EMAIL),
        repository.saveExceptionAlone(undefined, { ...christmas, name: 'Break' }, STAFF_EMAIL),
      ]);

      expect(results.map((result) => result.status).toSorted()).toEqual(['fulfilled', 'rejected']);
      expect(await repository.getExceptionsFrom('2026-01-01')).toHaveLength(1);
    });
  });
});
