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
import { factory } from '../../../../test/factory';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FilamentEditor } from './filament-editor.svelte';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('$lib/remotes/endpoints/print-materials.remote', () => ({
  createPrintMaterial: vi.fn(),
  updatePrintMaterial: vi.fn(),
}));
vi.mock('$lib/remotes/endpoints/print-products.remote', () => ({
  createFilamentProduct: vi.fn(),
  getFilamentProducts: vi.fn(),
  setFilamentPrice: vi.fn(),
}));

const PRODUCT: ProductView = {
  id: 'pla',
  vendor: 'Generic',
  materialType: 'PLA',
  baseType: 'PLA',
  archived: false,
  saleCentsPerKg: 4000,
  purchaseCentsPerKg: 1100,
  prices: [],
};

describe(FilamentEditor.name, () => {
  let products: ProductView[];

  beforeEach(() => {
    products = [PRODUCT];
    vi.mocked(getFilamentProducts).mockImplementation(() => ({ current: products }) as never);
  });

  it('saves only the price that changed', async () => {
    const editor = new FilamentEditor({ product: PRODUCT });
    editor.setPrice('purchase', 1200);

    expect(await editor.save()).toBe(true);

    expect(setFilamentPrice).toHaveBeenCalledExactlyOnceWith({
      productId: 'pla',
      kind: 'purchase',
      centsPerKg: 1200,
    });
    expect(updatePrintMaterial).not.toHaveBeenCalled();
  });

  it('adds a color to a product', async () => {
    const editor = new FilamentEditor({});
    editor.selectProduct('pla');
    expect(editor.canSave).toBe(false);
    editor.colorName = ' Teal ';
    editor.colorHex = '#2a8f97';
    editor.tagId = '';

    await editor.save();

    expect(createPrintMaterial).toHaveBeenCalledWith({
      available: true,
      tagId: null,
      filament: {
        vendor: 'Generic',
        materialType: 'PLA',
        colorName: 'Teal',
        colorHex: '#2a8f97',
      },
    });
  });

  it('does not create a product again when its color failed', async () => {
    vi.mocked(createFilamentProduct).mockImplementation((async () => {
      products = [PRODUCT, { ...PRODUCT, id: 'petg', materialType: 'PETG' }];
    }) as never);
    vi.mocked(createPrintMaterial).mockRejectedValueOnce(new Error('The tag is in use'));
    const editor = new FilamentEditor({});
    Object.assign(editor, { vendor: 'Generic', materialType: 'PETG', baseType: 'PETG' });
    editor.colorName = 'White';
    editor.setPrice('sale', 4000);
    editor.setPrice('purchase', 1100);

    expect(await editor.save()).toBe(false);
    expect(await editor.save()).toBe(true);

    expect(createFilamentProduct).toHaveBeenCalledTimes(1);
  });

  it('refuses a price of zero', () => {
    const editor = new FilamentEditor({ material: factory.printMaterial({ productId: 'pla' }) });
    editor.tagId = '';
    expect(editor.canSave).toBe(true);

    editor.setPrice('sale', 0);

    expect(editor.canSave).toBe(false);
  });
});
