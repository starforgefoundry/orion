import { errorDescription } from '$lib/frontend/form-submit';
import type { ProductView } from '$lib/remotes/dtos/print-farm.dto';
import {
  createPrintMaterial,
  updatePrintMaterial,
} from '$lib/remotes/endpoints/print-materials.remote';
import {
  createFilamentProduct,
  getFilamentProducts,
  setFilamentPrice,
} from '$lib/remotes/endpoints/print-products.remote';
import type { PrintMaterial } from '$lib/server/db/schema';
import { formatCents } from '$lib/utils/billing';
import { PRICE_KIND, type PriceKind } from '$lib/utils/print-farm';
import { randomTagId, TAG_ID_LENGTH } from '$lib/utils/print-materials';
import { toast } from 'svelte-sonner';

export const PRICE_LABEL: Record<PriceKind, string> = {
  [PRICE_KIND.SALE]: 'Sale price',
  [PRICE_KIND.PURCHASE]: 'Purchase cost',
};
export const PRICE_KINDS = Object.values(PRICE_KIND);

const DEFAULT_COLOR = '#000000';

export function productName({
  vendor,
  materialType,
}: Pick<ProductView, 'vendor' | 'materialType'>) {
  return `${vendor} ${materialType}`;
}

export function productPrice(product: ProductView | undefined, kind: PriceKind) {
  if (!product) return null;
  return kind === PRICE_KIND.SALE ? product.saleCentsPerKg : product.purchaseCentsPerKg;
}

export function perKg(cents: number | null) {
  return cents === null ? '—' : `${formatCents(cents)} / kg`;
}

export type FilamentSubject = { material?: PrintMaterial; product?: ProductView };

/** Creates or edits a color of a product, and the prices of the product. */
export class FilamentEditor {
  /** Empty: the product is new. */
  productId = $state('');
  vendor = $state('');
  materialType = $state('');
  baseType = $state('');
  colorName = $state('');
  colorHex = $state(DEFAULT_COLOR);
  tagId = $state('');
  available = $state(true);
  saving = $state(false);
  private typedPrices = $state<Partial<Record<PriceKind, number>>>({});
  private readonly products = $derived(getFilamentProducts().current ?? []);

  constructor(readonly subject: FilamentSubject) {
    const { material, product } = subject;
    this.productId = product?.id ?? material?.productId ?? '';
    this.colorName = material?.colorName ?? '';
    this.colorHex = material?.colorHex ?? DEFAULT_COLOR;
    this.tagId = material ? (material.tagId ?? '') : randomTagId();
    this.available = material?.available ?? true;
  }

  get product() {
    return this.products.find(({ id }) => id === this.productId);
  }

  get productOptions() {
    return this.products
      .filter(({ id, archived }) => !archived || id === this.productId)
      .map((product) => ({ value: product.id, label: productName(product) }));
  }

  get tagValid() {
    return [0, TAG_ID_LENGTH].includes(this.tagId.trim().length);
  }

  get canSave() {
    const pricesValid = PRICE_KINDS.every((kind) => this.price(kind) > 0);
    const productValid =
      !!this.product ||
      [this.vendor, this.materialType, this.baseType].every((text) => text.trim());
    const colorValid = !!this.subject.product || (!!this.colorName.trim() && this.tagValid);
    return pricesValid && productValid && colorValid && !this.saving;
  }

  selectProduct(productId: string) {
    this.productId = productId;
    this.typedPrices = {};
  }

  price(kind: PriceKind) {
    return this.typedPrices[kind] ?? productPrice(this.product, kind) ?? 0;
  }

  setPrice(kind: PriceKind, cents: number) {
    this.typedPrices[kind] = cents;
  }

  randomizeTag() {
    this.tagId = randomTagId();
  }

  async save() {
    if (!this.canSave) return false;
    this.saving = true;
    try {
      const product = await this.saveProduct();
      if (!this.subject.product) await this.saveMaterial(product);
      toast.success(this.subject.product ? `${productName(product)} saved` : 'Material saved');
      return true;
    } catch (error) {
      toast.error('Failed to save', { description: errorDescription(error) });
      return false;
    } finally {
      this.saving = false;
    }
  }

  private async saveProduct() {
    const { product } = this;
    if (!product) return await this.createProduct();

    for (const kind of PRICE_KINDS) {
      const centsPerKg = this.price(kind);
      if (centsPerKg !== productPrice(product, kind)) {
        await setFilamentPrice({ productId: product.id, kind, centsPerKg });
      }
    }
    return product;
  }

  private async createProduct() {
    const product = {
      vendor: this.vendor.trim(),
      materialType: this.materialType.trim(),
      baseType: this.baseType,
    };
    await createFilamentProduct({
      ...product,
      saleCentsPerKg: this.price(PRICE_KIND.SALE),
      purchaseCentsPerKg: this.price(PRICE_KIND.PURCHASE),
    });
    // The product exists now, so a second try after a failed material must not create it again.
    this.productId =
      this.products.find((candidate) => productName(candidate) === productName(product))?.id ?? '';
    return product;
  }

  private async saveMaterial({
    vendor,
    materialType,
  }: Pick<ProductView, 'vendor' | 'materialType'>) {
    const { material } = this.subject;
    const filament = {
      vendor,
      materialType,
      colorName: this.colorName.trim(),
      colorHex: this.colorHex,
    };
    const details = { available: this.available, tagId: this.tagId.trim() || null };
    if (material) await updatePrintMaterial({ id: material.id, ...details, filament });
    else await createPrintMaterial({ ...details, filament });
  }
}
