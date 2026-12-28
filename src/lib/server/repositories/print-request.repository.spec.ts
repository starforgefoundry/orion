import { schema, type PrintRequest } from '$lib/server/db/schema';
import { describeWithDatabase, useTestDatabase } from '$test/db';
import { factory } from '$test/factory';
import { DateTime } from 'luxon';
import { beforeEach, expect, it } from 'vitest';
import { PrintRequestRepository } from './print-request.repository';

describeWithDatabase('PrintRequestRepository.search', () => {
  const database = useTestDatabase('print_request');
  let repository: PrintRequestRepository;
  let material: string;

  beforeEach(async () => {
    repository = new PrintRequestRepository(database.db);
    ({ id: material } = await database.insert.printMaterial());
  });

  async function addRequest(projectName: string, customerName: string, daysAgo: number) {
    return await database.insert.printRequest({
      material,
      projectName,
      customerName,
      email: `${customerName.toLowerCase()}@example.com`,
      submissionDate: DateTime.now().minus({ days: daysAgo }),
    });
  }

  it('matches the project, customer name or email without regard to case', async () => {
    const byProject = await addRequest('Robot Arm', 'Ada', 1);
    const byName = await addRequest('Bracket', 'Robin', 2);
    await addRequest('Vase', 'Grace', 3);

    const { data } = await repository.search({ query: 'rob', page: 1, pageSize: 25 });

    expect(data.map(({ id }) => id)).toEqual([byProject.id, byName.id]);
  });

  it('lists everything newest first for an empty query', async () => {
    const older = await addRequest('Vase', 'Grace', 3);
    const newer = await addRequest('Robot Arm', 'Ada', 1);

    const { data } = await repository.search({ query: '  ', page: 1, pageSize: 25 });

    expect(data.map(({ id }) => id)).toEqual([newer.id, older.id]);
  });

  it('pages the results and counts every match', async () => {
    await addRequest('One', 'Ada', 1);
    const second = await addRequest('Two', 'Ada', 2);
    await addRequest('Three', 'Ada', 3);

    const { data, pagination } = await repository.search({ query: '', page: 2, pageSize: 1 });

    expect(data.map(({ id }) => id)).toEqual([second.id]);
    expect(pagination).toEqual({ total: 3, page: 2, pageSize: 1, totalPages: 3 });
  });
});

describeWithDatabase('PrintRequestRepository.getById', () => {
  const database = useTestDatabase('print_request');
  let repository: PrintRequestRepository;

  beforeEach(() => {
    repository = new PrintRequestRepository(database.db);
  });

  it('returns nothing for an unknown request', async () => {
    expect(await repository.getById(crypto.randomUUID())).toBeUndefined();
  });

  it('returns the request with its material', async () => {
    const { id: material } = await database.insert.printMaterial();
    const request = await database.insert.printRequest({ material });

    expect(await repository.getById(request.id)).toMatchObject({
      id: request.id,
      material: { id: material },
      files: [],
    });
  });

  it('returns each part with the material picked for it, if any', async () => {
    const project = await database.insert.printMaterial();
    const gasket = await database.insert.printMaterial({ materialType: 'TPU 95A HF' });
    const request = await database.insert.printRequest({ material: project.id });
    const body = await database.insert.printRequestFile({ printRequestId: request.id });
    const seal = await database.insert.printRequestFile({
      printRequestId: request.id,
      materialId: gasket.id,
    });

    const { files } = (await repository.getById(request.id))!;

    expect(files.find((file) => file.id === body.id)?.material).toBeNull();
    expect(files.find((file) => file.id === seal.id)?.material).toMatchObject({ id: gasket.id });
  });
});

describeWithDatabase('PrintRequestRepository.getIdsFinishedBefore', () => {
  const database = useTestDatabase('print_request_finished');
  const CUTOFF = DateTime.fromISO('2026-11-26T09:00Z');
  const BEFORE = CUTOFF.minus({ hours: 1 });
  const AFTER = CUTOFF.plus({ hours: 1 });

  it('finds requests that finished by the cutoff', async () => {
    const { id: material } = await database.insert.printMaterial();
    const add = async (overrides: Partial<PrintRequest>) =>
      (await database.insert.printRequest({ material, submissionDate: BEFORE, ...overrides })).id;

    const expired = [
      await add({ status: 'done', completionDate: BEFORE }),
      await add({ status: 'picked_up', completionDate: BEFORE }),
      await add({ status: 'canceled', completionDate: BEFORE }),
    ];
    await add({ status: 'done', completionDate: AFTER });
    await add({ status: 'picked_up', completionDate: null });
    await add({ status: 'in_queue', completionDate: null });
    await add({ status: 'printing', completionDate: BEFORE });

    const ids = await new PrintRequestRepository(database.db).getIdsFinishedBefore(CUTOFF);

    expect(ids.sort()).toEqual(expired.sort());
  });
});

describeWithDatabase('PrintRequestRepository.getAll', () => {
  const database = useTestDatabase('print_request');

  it('has every open request, also behind 100 newer closed ones', async () => {
    const { id: material } = await database.insert.printMaterial();
    const submitted = (daysAgo: number) => DateTime.now().minus({ days: daysAgo });
    const open = await database.insert.printRequest({ material, submissionDate: submitted(365) });
    const closed = Array.from({ length: 101 }, (_, index) =>
      factory.printRequest({
        material,
        status: 'picked_up',
        submissionDate: submitted(index),
      }),
    );
    await database.db.insert(schema.printRequest).values(closed);

    const ids = (await new PrintRequestRepository(database.db).getAll()).map(({ id }) => id);

    expect(ids).toEqual([...closed.slice(0, 100).map(({ id }) => id), open.id]);
  });
});
