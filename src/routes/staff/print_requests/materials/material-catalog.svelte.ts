import { downloadFilamentCard } from './filament-card/download';
import { filterBySearch } from '$lib/frontend/search';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import {
  getMaterialTypeOrder,
  getPrintMaterials,
  updatePrintMaterial,
} from '$lib/remotes/endpoints/print-materials.remote';
import type { ProductView } from '$lib/remotes/dtos/print-farm.dto';
import { getFarmSettings } from '$lib/remotes/endpoints/farm-settings.remote';
import {
  archiveFilamentProduct,
  getFilamentProducts,
} from '$lib/remotes/endpoints/print-products.remote';
import { submitWithToast } from '$lib/frontend/form-submit';
import type { PrintMaterial } from '$lib/server/db/schema';
import { byTypeOrder, materialLabel } from '$lib/utils/print-materials';
import { productName } from './filament-editor.svelte';
import FilamentModal from './FilamentModal.svelte';
import MaterialModal from './MaterialModal.svelte';
import TypeOrderModal from './TypeOrderModal.svelte';

export type ProductGroup = { product: ProductView; materials: PrintMaterial[] };

export class MaterialCatalog {
  searchTerm = $state('');
  downloadingCardId = $state<string | null>(null);

  private materials = getPrintMaterials();
  readonly hasProducts = $derived(getFarmSettings().current?.enabled ?? false);
  private readonly products = $derived(this.hasProducts ? getFilamentProducts() : undefined);
  private readonly typeOrder = $derived(
    this.hasProducts ? getMaterialTypeOrder().current?.types : undefined,
  );

  get loading() {
    return this.materials.loading || (this.products?.loading ?? false);
  }

  get error() {
    return this.materials.error ?? this.products?.error;
  }

  get results(): PrintMaterial[] {
    return filterBySearch(this.materials.current ?? [], this.searchTerm.trim(), [
      'vendor',
      'materialType',
      'colorName',
      'tagId',
    ]);
  }

  /** The found colors below their product. A search hides the products with no color. */
  get groups(): ProductGroup[] {
    const compare = byTypeOrder(this.typeOrder ?? []);
    return (this.products?.current ?? [])
      .map((product) => ({
        product,
        materials: this.results.filter(({ productId }) => productId === product.id),
      }))
      .filter(
        ({ product, materials }) =>
          materials.length > 0 || (!product.archived && !this.searchTerm.trim()),
      )
      .toSorted((a, b) => compare(a.product.materialType, b.product.materialType));
  }

  create() {
    modalManager.show(this.hasProducts ? FilamentModal : MaterialModal);
  }

  edit(material: PrintMaterial) {
    modalManager.show(this.hasProducts ? FilamentModal : MaterialModal, { material });
  }

  editProduct(product: ProductView) {
    modalManager.show(FilamentModal, { product });
  }

  async archiveProduct(product: ProductView) {
    const confirmed = await modalManager.confirm({
      title: 'Delete Product',
      prompt: `Delete "${productName(product)}"?`,
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await submitWithToast(() => archiveFilamentProduct({ productId: product.id, archived: true }), {
      success: 'Product deleted',
      error: 'Failed to delete the product',
    });
  }

  editTypeOrder() {
    modalManager.show(TypeOrderModal, {
      types: [...new Set((this.materials.current ?? []).map((material) => material.materialType))],
    });
  }

  async setAvailability(id: string, available: boolean) {
    await updatePrintMaterial({ id, available });
  }

  async downloadCard(material: PrintMaterial) {
    if (!material.tagId) return;

    const label = `${material.materialType} ${material.colorName}`;
    this.downloadingCardId = material.id;
    try {
      await downloadFilamentCard(
        { qrData: material.tagId, label },
        `card_${label.replaceAll(' ', '-')}.3mf`,
      );
    } finally {
      this.downloadingCardId = null;
    }
  }

  async archive(material: PrintMaterial) {
    const confirmed = await modalManager.confirm({
      title: 'Delete Print Material',
      prompt: `Delete "${materialLabel(material)}"? It will no longer be offered to customers. Existing requests keep their material.`,
      confirmText: 'Delete',
      variant: 'destructive',
    });

    if (confirmed) {
      await updatePrintMaterial({ id: material.id, archived: true });
    }
  }
}
