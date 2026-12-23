import { schema } from '$lib/server/db/schema';
import { describeWithDatabase, useTestDatabase } from '$test/db';
import { DateTime } from 'luxon';
import { beforeEach, expect, it } from 'vitest';
import { DayPassRepository } from './day-pass.repository';

const OCTOBER = '2026-10-14';
const NOVEMBER = '2026-11-14';

describeWithDatabase(DayPassRepository.name, () => {
  const database = useTestDatabase('day_pass');
  let repository: DayPassRepository;

  beforeEach(() => {
    repository = new DayPassRepository(database.db);
  });

  it('gives a member one guest pass per paid cycle, once the last one is used', async () => {
    const host = await database.insert.member();
    const guest = await database.insert.member();
    const give = (cycle: string) =>
      repository.createForGuest(guest.id, host.id, cycle, DateTime.now());

    expect(await give(OCTOBER)).toMatchObject({ memberId: guest.id, hostMemberId: host.id });

    for (const cycle of [OCTOBER, NOVEMBER]) {
      expect(await repository.canGiveGuestPass(host.id, cycle)).toBe(false);
      expect(await give(cycle)).toBeUndefined();
    }

    await database.db.update(schema.dayPass).set({ usedDate: '2026-10-10' });

    expect(await repository.canGiveGuestPass(host.id, OCTOBER)).toBe(false);
    expect(await give(OCTOBER)).toBeUndefined();
    expect(await repository.canGiveGuestPass(host.id, NOVEMBER)).toBe(true);
    expect(await give(NOVEMBER)).toBeDefined();
  });

  it('deletes only an unused guest pass', async () => {
    const host = await database.insert.member();
    const guest = await database.insert.member();
    const pass = { memberId: guest.id, hostMemberId: host.id };
    const used = await database.insert.dayPass({ ...pass, usedDate: '2026-10-10' });
    const unused = await database.insert.dayPass(pass);

    await repository.deleteUnused(used.id);
    await repository.deleteUnused(unused.id);

    expect(await repository.listGivenByMember(host.id)).toMatchObject([
      { dayPass: { id: used.id }, guest: { id: guest.id } },
    ]);
  });
});
