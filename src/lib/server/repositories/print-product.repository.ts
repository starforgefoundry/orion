import { ConflictError } from '$lib/errors';
import { isUniqueViolation } from '$lib/server/db/errors';
import { schema, type PrintFilamentPrice } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { PRICE_KIND, type PriceKind } from '$lib/utils/print-farm';
import { asc, desc, eq, inArray, type InferInsertModel } from 'drizzle-orm';

const PRODUCT_NAME_INDEX = 'print_filament_product_name_idx';

export type ProductPrices = { sale: number | null; purchase: number | null };

/** The newest row of each kind. `rows` has the newest first. */
export function presentPrices(
  rows: Pick<PrintFilamentPrice, 'kind' | 'centsPerKg'>[],
): ProductPrices {
  const price = (kind: PriceKind) => rows.find((row) => row.kind === kind)?.centsPerKg ?? null;
  return { sale: price(PRICE_KIND.SALE), purchase: price(PRICE_KIND.PURCHASE) };
}

export class PrintProductRepository extends BaseRepository {
  async getAll() {
    const [products, prices] = await Promise.all([
      this.db
        .select()
        .from(schema.printFilamentProduct)
        .orderBy(
          asc(schema.printFilamentProduct.vendor),
          asc(schema.printFilamentProduct.materialType),
        ),
      this.db
        .select()
        .from(schema.printFilamentPrice)
        .orderBy(desc(schema.printFilamentPrice.createdDate)),
    ]);
    const pricesOf = Map.groupBy(prices, (price) => price.productId);
    return products.map((product) => ({ ...product, prices: pricesOf.get(product.id) ?? [] }));
  }

  async getById(id: string) {
    const [product] = await this.db
      .select()
      .from(schema.printFilamentProduct)
      .where(eq(schema.printFilamentProduct.id, id));
    return product;
  }

  /** The product of a material from the Bambuddy catalog, made on first use. */
  async findOrCreate(product: Omit<InferInsertModel<typeof schema.printFilamentProduct>, 'id'>) {
    const [row] = await this.db
      .insert(schema.printFilamentProduct)
      .values(product)
      .onConflictDoUpdate({
        target: [schema.printFilamentProduct.vendor, schema.printFilamentProduct.materialType],
        set: { vendor: product.vendor },
      })
      .returning();
    return row;
  }

  async create(product: InferInsertModel<typeof schema.printFilamentProduct>) {
    try {
      const [row] = await this.db.insert(schema.printFilamentProduct).values(product).returning();
      return row;
    } catch (error) {
      if (isUniqueViolation(error, PRODUCT_NAME_INDEX)) {
        throw new ConflictError('That product already exists');
      }
      throw error;
    }
  }

  async setArchived(id: string, archived: boolean) {
    await this.db
      .update(schema.printFilamentProduct)
      .set({ archived })
      .where(eq(schema.printFilamentProduct.id, id));
  }

  async addPrice(price: InferInsertModel<typeof schema.printFilamentPrice>) {
    await this.db.insert(schema.printFilamentPrice).values(price);
  }

  async getPrices(productIds: string[]) {
    if (productIds.length === 0) return new Map<string, ProductPrices>();
    const rows = await this.db
      .select()
      .from(schema.printFilamentPrice)
      .where(inArray(schema.printFilamentPrice.productId, productIds))
      .orderBy(desc(schema.printFilamentPrice.createdDate));
    const byProduct = Map.groupBy(rows, (row) => row.productId);
    return new Map(productIds.map((id) => [id, presentPrices(byProduct.get(id) ?? [])]));
  }
}
