import { ConflictError } from '$lib/errors';
import { describeWithDatabase, useTestDatabase } from '$test/db';
import { factory } from '$test/factory';
import { beforeEach, expect, it } from 'vitest';
import { PrintMaterialsRepository } from './print-materials.repository';

describeWithDatabase('PrintMaterialsRepository', () => {
  const database = useTestDatabase('print_materials');
  let repository: PrintMaterialsRepository;
  let productId: string;

  beforeEach(async () => {
    productId = (await database.insert.printFilamentProduct()).id;
    repository = new PrintMaterialsRepository(database.db);
  });

  function newMaterial(overrides: Parameters<typeof factory.printMaterial>[0] = {}) {
    const { id: _id, ...material } = factory.printMaterial({ productId, ...overrides });
    return material;
  }

  it('rejects a second active material for the same filament as a conflict', async () => {
    await repository.create(newMaterial());

    await expect(repository.create(newMaterial())).rejects.toBeInstanceOf(ConflictError);
  });

  it('rejects switching a material to a filament another one already is', async () => {
    await repository.create(newMaterial());
    const red = await repository.create(newMaterial({ colorName: 'Red' }));

    await expect(repository.update(red.id, { colorName: 'Black' })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('allows the same filament again once the first is archived', async () => {
    const first = await repository.create(newMaterial());
    await repository.update(first.id, { archived: true });

    await expect(repository.create(newMaterial())).resolves.toMatchObject({ archived: false });
  });
});
