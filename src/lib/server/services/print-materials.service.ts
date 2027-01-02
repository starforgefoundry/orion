import type {
  CreatePrintMaterialDto,
  MaterialFilamentDto,
  MaterialTypeOrderDto,
  UpdatePrintMaterialDto,
} from '$lib/remotes/dtos/print-materials.dto';
import { EMPTY_SLOT_TAG_ID, materialLabel } from '$lib/utils/print-materials';
import { ConflictError, NotFoundError, UserError } from '$lib/errors';
import type { PrintMaterial } from '$lib/server/db/schema';
import { BaseService } from '$lib/server/services/base.service';
import { genericFilamentId } from '$lib/server/utils/bambu-filament';
import { assignSlot, printerForLabel } from '$lib/server/utils/farm-slots';
import { addMaterialPresets } from '$lib/server/utils/print-profiles';

/** A slot scanned with the empty slot card. */
const EMPTY_SLOT = null;
type ScannedSlot = PrintMaterial | typeof EMPTY_SLOT;

const EXTERNAL_SPOOL_AMS_ID = 255;

function requireSlots(printerName: string, slots: unknown[], scanned: ScannedSlot[]) {
  if (slots.length < scanned.length) {
    throw new UserError(
      `${printerName} does not have a slot for each card (slots: ${slots.length}, cards: ${scanned.length})`,
    );
  }
}

function isRecognized(slot: ScannedSlot | undefined): slot is ScannedSlot {
  return slot !== undefined;
}

export class PrintMaterialsService extends BaseService {
  async getMaterials() {
    return await this.printMaterialsRepository.getActive();
  }

  async createMaterial({ available, tagId, filament }: CreatePrintMaterialDto) {
    await this.assertTagFree(tagId);
    const resolved = await this.resolveProductColor(filament);
    await this.assertFilamentFree(resolved);

    const material = await this.printMaterialsRepository.create({ available, tagId, ...resolved });
    await addMaterialPresets(this, material);
    return material;
  }

  async updateMaterial({ id, tagId, filament, ...flags }: UpdatePrintMaterialDto) {
    if (tagId !== undefined) await this.assertTagFree(tagId, id);

    const resolved = filament && (await this.resolveProductColor(filament));
    if (resolved) await this.assertFilamentFree(resolved, id);

    const material = await this.printMaterialsRepository.update(id, {
      ...flags,
      ...(tagId !== undefined && { tagId }),
      ...resolved,
    });
    if (resolved) await addMaterialPresets(this, material);
    return material;
  }

  async getMaterialTypeOrder() {
    return await this.settingsRepository.getSetting('printMaterialTypeOrder');
  }

  async setMaterialTypeOrder(order: MaterialTypeOrderDto) {
    return await this.settingsRepository.setSetting('printMaterialTypeOrder', order);
  }

  private async assertTagFree(tagId: string | null, materialId?: string) {
    if (!tagId) return;

    if (tagId === EMPTY_SLOT_TAG_ID) {
      throw new UserError(`${EMPTY_SLOT_TAG_ID} is reserved for the empty slot card`);
    }

    const clash = (await this.printMaterialsRepository.getAll()).find(
      (material) => material.tagId === tagId && material.id !== materialId,
    );
    if (clash) throw new ConflictError(`${materialLabel(clash)} already uses tag ID ${tagId}`);
  }

  private async assertFilamentFree(filament: MaterialFilamentDto, materialId?: string) {
    const clash = (await this.printMaterialsRepository.getActive()).find(
      (material) =>
        material.id !== materialId &&
        material.vendor === filament.vendor &&
        material.materialType === filament.materialType &&
        material.colorName === filament.colorName,
    );
    if (clash) throw new ConflictError(`${materialLabel(clash)} is already a material`);
  }

  private async resolveProductColor(filament: MaterialFilamentDto) {
    const { vendor, materialType, colorName, colorHex } = filament;
    const product = (await this.printProductRepository.getAll()).find(
      (candidate) => candidate.vendor === vendor && candidate.materialType === materialType,
    );
    if (!product) throw new NotFoundError(`Add the product ${vendor} ${materialType} first`);

    const sameProduct = (await this.printMaterialsRepository.getAll()).find(
      (material) => material.productId === product.id,
    );
    return {
      filamentId: sameProduct?.filamentId ?? genericFilamentId(product.baseType),
      vendor,
      materialType,
      colorName,
      colorHex,
      productId: product.id,
    };
  }

  async updateAMS(printerLabel: string, updates: { filaments: string[] }, actor: string) {
    const materials = await this.getMaterials();
    const scanned = updates.filaments.map((tagId) =>
      tagId === EMPTY_SLOT_TAG_ID
        ? EMPTY_SLOT
        : materials.find((material) => material.tagId === tagId),
    );
    if (!scanned.every(isRecognized)) {
      throw new UserError('One or more scanned tags do not match a print material');
    }

    await this.updateFarmSlots(printerLabel, scanned, actor);
  }

  /** OrionFarm sees an empty slot itself, so the empty slot card changes nothing there. */
  private async updateFarmSlots(printerLabel: string, scanned: ScannedSlot[], actor: string) {
    const { printers } = await this.farmRepository.listPrinters();
    const printer = printerForLabel(printers, printerLabel);
    if (!printer) throw new NotFoundError(`Printer with ID ${printerLabel} not found`);

    const slots = printer.slots.filter((slot) => slot.ams_id !== EXTERNAL_SPOOL_AMS_ID);
    requireSlots(printer.name, slots, scanned);
    for (const [index, material] of scanned.entries()) {
      if (material !== EMPTY_SLOT) {
        await assignSlot(this, printer, slots[index].slot, material, actor);
      }
    }
  }
}

export const printMaterialsService = new PrintMaterialsService();
