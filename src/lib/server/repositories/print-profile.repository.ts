import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { asc, eq, type InferInsertModel } from 'drizzle-orm';

export type NewProfile = InferInsertModel<typeof schema.printProfile>;

export class PrintProfileRepository extends BaseRepository {
  async getAll() {
    const rows = await this.db
      .select()
      .from(schema.printProfile)
      .leftJoin(schema.printMaterial, eq(schema.printProfile.materialId, schema.printMaterial.id))
      .leftJoin(
        schema.printFilamentProduct,
        eq(schema.printMaterial.productId, schema.printFilamentProduct.id),
      )
      .orderBy(asc(schema.printProfile.kind), asc(schema.printProfile.name));
    return rows.map(({ print_profile, print_material, print_filament_product }) => ({
      ...print_profile,
      material: print_material,
      product: print_filament_product,
    }));
  }

  /** Writes over the preset with this name. */
  async save(profile: NewProfile) {
    const { name, materialId, parentName, settings, updatedDate, actorEmail } = profile;
    await this.db.insert(schema.printProfile).values(profile).onConflictDoUpdate({
      target: schema.printProfile.name,
      set: { materialId, parentName, settings, updatedDate, actorEmail },
    });
    return name;
  }
}

export type HostedProfile = Awaited<ReturnType<PrintProfileRepository['getAll']>>[number];
