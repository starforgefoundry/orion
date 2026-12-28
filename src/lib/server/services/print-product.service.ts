import type {
  ArchiveProductDto,
  CreateProductDto,
  ProductView,
  SetPriceDto,
} from '$lib/remotes/dtos/print-farm.dto';
import { NotFoundError } from '$lib/errors';
import { presentPrices } from '$lib/server/repositories/print-product.repository';
import { BaseService } from '$lib/server/services/base.service';
import { staffNames } from '$lib/server/utils/job-views';
import { PRICE_KIND } from '$lib/utils/print-farm';

/** The filament products and the history of their prices. */
export class PrintProductService extends BaseService {
  async getProducts(): Promise<ProductView[]> {
    const [products, staff] = await Promise.all([
      this.printProductRepository.getAll(),
      staffNames(this),
    ]);
    return products.map(({ prices, ...product }) => {
      const { sale, purchase } = presentPrices(prices);
      return {
        ...product,
        saleCentsPerKg: sale,
        purchaseCentsPerKg: purchase,
        prices: prices.map(({ id, kind, centsPerKg, createdDate, actorEmail }) => ({
          id,
          kind,
          centsPerKg,
          createdDate,
          actor: staff(actorEmail),
        })),
      };
    });
  }

  async createProduct(dto: CreateProductDto, actorEmail: string) {
    const { saleCentsPerKg, purchaseCentsPerKg, ...product } = dto;
    await this.inTransaction(async ({ printProductRepository }) => {
      const { id: productId } = await printProductRepository.create(product);
      await printProductRepository.addPrice({
        productId,
        kind: PRICE_KIND.SALE,
        centsPerKg: saleCentsPerKg,
        actorEmail,
      });
      await printProductRepository.addPrice({
        productId,
        kind: PRICE_KIND.PURCHASE,
        centsPerKg: purchaseCentsPerKg,
        actorEmail,
      });
    });
  }

  async setArchived({ productId, archived }: ArchiveProductDto) {
    await this.printProductRepository.setArchived(productId, archived);
  }

  /** Adds a price that starts now. Plates that Orion has already keep their price. */
  async setPrice({ productId, kind, centsPerKg }: SetPriceDto, actorEmail: string) {
    if (!(await this.printProductRepository.getById(productId))) {
      throw new NotFoundError('Product not found');
    }
    await this.printProductRepository.addPrice({ productId, kind, centsPerKg, actorEmail });
  }
}

export const printProductService = new PrintProductService();
