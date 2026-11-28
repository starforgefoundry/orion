import { TAG_ID_LENGTH, randomTagId } from '$lib/utils/print-materials';
import {
  createPrintMaterial,
  getFilamentCatalog,
  updatePrintMaterial,
} from '$lib/remotes/endpoints/print-materials.remote';
import type { PrintMaterial } from '$lib/server/db/schema';
import { toast } from 'svelte-sonner';

type Color = { name: string; hex: string };

/** Creates or edits a material. Walks the vendor → material → color chain, clearing whatever a change upstream invalidates. */
export class MaterialEditor {
  available = $state(true);
  tagId = $state('');
  vendor = $state<string | null>(null);
  materialType = $state<string | null>(null);
  colorName = $state<string | null>(null);
  saving = $state(false);

  readonly isNew: boolean;

  private catalog = getFilamentCatalog();
  private original: PrintMaterial | undefined;

  constructor(material?: PrintMaterial) {
    this.isNew = !material;
    this.original = material;
    this.available = material?.available ?? true;
    this.tagId = material ? (material.tagId ?? '') : randomTagId();
    this.vendor = material?.vendor ?? null;
    this.materialType = material?.materialType ?? null;
    this.colorName = material?.colorName ?? null;
  }

  get loading() {
    return this.catalog.loading;
  }

  get error() {
    return this.catalog.error;
  }

  get tagValid() {
    return this.tagId.trim().length === 0 || this.tagId.trim().length === TAG_ID_LENGTH;
  }

  get canSave() {
    return this.tagValid && this.filament !== null && !this.saving;
  }

  get vendorOptions(): string[] {
    return (this.catalog.current ?? []).map((entry) => entry.vendor);
  }

  get materialOptions(): string[] {
    return (this.currentVendor?.materials ?? []).map((entry) => entry.material);
  }

  get colors(): Color[] {
    return (
      this.currentVendor?.materials.find((entry) => entry.material === this.materialType)?.colors ??
      []
    );
  }

  randomizeTag() {
    this.tagId = randomTagId();
  }

  selectVendor(vendor: string) {
    this.vendor = vendor;
    this.materialType = null;
    this.colorName = null;
  }

  selectMaterial(materialType: string) {
    this.materialType = materialType;
    this.colorName = null;
  }

  selectColor(colorName: string) {
    this.colorName = colorName;
  }

  async save() {
    const filament = this.filament;
    if (!this.canSave || !filament) return false;

    this.saving = true;
    try {
      const details = { available: this.available, tagId: this.tagId.trim() || null };

      if (this.original) {
        // Unchanged filaments aren't resent, so tags and availability can still be edited while Bambuddy is down.
        await updatePrintMaterial({
          id: this.original.id,
          ...details,
          ...(this.filamentChanged && { filament }),
        });
      } else {
        await createPrintMaterial({ ...details, filament });
      }

      toast.success(this.isNew ? 'Material created' : 'Material saved');
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save the material');
      return false;
    } finally {
      this.saving = false;
    }
  }

  private get filament() {
    if (!this.vendor || !this.materialType || !this.colorName) return null;

    return { vendor: this.vendor, materialType: this.materialType, colorName: this.colorName };
  }

  private get filamentChanged() {
    return (
      this.vendor !== this.original?.vendor ||
      this.materialType !== this.original?.materialType ||
      this.colorName !== this.original?.colorName
    );
  }

  private get currentVendor() {
    return (this.catalog.current ?? []).find((entry) => entry.vendor === this.vendor);
  }
}
