import type {
  CreatePrintMaterialDto,
  FilamentVendorDto,
  MaterialFilamentDto,
  MaterialTypeOrderDto,
  UpdatePrintMaterialDto,
} from '$lib/remotes/dtos/print-materials.dto';
import { EMPTY_SLOT_TAG_ID, filamentLabel } from '$lib/utils/print-materials';
import { ConflictError, NotFoundError, UserError } from '$lib/errors';
import type { PrintMaterial } from '$lib/server/db/schema';
import type {
  BambuddyColor,
  BambuddyConfig,
  BambuddySlotFilament,
} from '$lib/server/repositories/bambuddy.repository';
import { BaseService } from '$lib/server/services/base.service';
import {
  baseMaterial,
  genericFilamentId,
  nozzleTemps,
  toTrayColor,
} from '$lib/server/utils/bambu-filament';
import { byChromaticOrder } from '$lib/utils/color-order';

// Bambuddy's colour inventory says "Bambu Lab" where its filament table says "Bambu".
const VENDOR_ALIASES: Record<string, string> = { 'Bambu Lab': 'Bambu' };

function filamentName(vendor: string, material: string) {
  return `${VENDOR_ALIASES[vendor] ?? vendor} ${material}`;
}

/** A slot scanned with the empty slot card. */
const EMPTY_SLOT = null;
type ScannedSlot = PrintMaterial | typeof EMPTY_SLOT;

function isRecognized(slot: ScannedSlot | undefined): slot is ScannedSlot {
  return slot !== undefined;
}

export class PrintMaterialsService extends BaseService {
  async getMaterials() {
    return await this.printMaterialsRepository.getActive();
  }

  async createMaterial({ available, tagId, filament }: CreatePrintMaterialDto) {
    await this.assertTagFree(tagId);
    const resolved = await this.resolveFilament(filament);
    await this.assertFilamentFree(resolved);

    return await this.printMaterialsRepository.create({ available, tagId, ...resolved });
  }

  async updateMaterial({ id, tagId, filament, ...flags }: UpdatePrintMaterialDto) {
    if (tagId !== undefined) await this.assertTagFree(tagId, id);

    const resolved = filament && (await this.resolveFilament(filament));
    if (resolved) await this.assertFilamentFree(resolved, id);

    return await this.printMaterialsRepository.update(id, {
      ...flags,
      ...(tagId !== undefined && { tagId }),
      ...resolved,
    });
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
    if (clash) throw new ConflictError(`${filamentLabel(clash)} already uses tag ID ${tagId}`);
  }

  private async assertFilamentFree(filament: MaterialFilamentDto, materialId?: string) {
    const clash = (await this.printMaterialsRepository.getActive()).find(
      (material) =>
        material.id !== materialId &&
        material.vendor === filament.vendor &&
        material.materialType === filament.materialType &&
        material.colorName === filament.colorName,
    );
    if (clash) throw new ConflictError(`${filamentLabel(clash)} is already a material`);
  }

  private async resolveFilament({ vendor, materialType, colorName }: MaterialFilamentDto) {
    const material = (await this.getFilamentCatalog())
      .find((entry) => entry.vendor === vendor)
      ?.materials.find((entry) => entry.material === materialType);
    const color = material?.colors.find((entry) => entry.name === colorName);

    if (!material || !color) {
      throw new UserError(`Bambuddy has no ${filamentLabel({ vendor, materialType, colorName })}`);
    }

    return {
      filamentId: material.filamentId,
      vendor,
      materialType,
      colorName,
      colorHex: color.hex,
    };
  }

  /**
   * Bambuddy keeps vendors, materials and colours in one flat colour list and its printable
   * filaments in another. Only combinations that resolve to a filament the printer recognises are
   * offered, because the rest cannot be loaded into a slot.
   */
  async getFilamentCatalog(): Promise<FilamentVendorDto[]> {
    const config = await this.bambuddyConfig();

    const [colors, builtin] = await Promise.all([
      this.bambuddyRepository.listColors(config),
      this.bambuddyRepository.listBuiltinFilaments(config),
    ]);

    const builtinIds = new Map(builtin.map((filament) => [filament.name, filament.filament_id]));
    const vendors = new Map<string, Map<string, { filamentId: string; colors: BambuddyColor[] }>>();

    for (const color of colors) {
      const base = baseMaterial(color.material);
      const filamentId =
        builtinIds.get(filamentName(color.manufacturer, color.material)) ??
        (base ? genericFilamentId(base) : '');

      if (!filamentId) continue;

      const materials = vendors.get(color.manufacturer) ?? new Map();
      vendors.set(color.manufacturer, materials);

      const material = materials.get(color.material) ?? { filamentId, colors: [] };
      materials.set(color.material, material);
      material.colors.push(color);
    }

    return [...vendors]
      .map(([vendor, materials]) => ({
        vendor,
        materials: [...materials]
          .map(([material, { filamentId, colors: entries }]) => ({
            material,
            filamentId,
            colors: entries
              .map((entry) => ({ name: entry.color_name, hex: entry.hex_color }))
              .toSorted(byChromaticOrder),
          }))
          .toSorted((a, b) => a.material.localeCompare(b.material)),
      }))
      .toSorted((a, b) => a.vendor.localeCompare(b.vendor));
  }

  async updateAMS(printerId: string, updates: { filaments: string[] }) {
    const config = await this.bambuddyConfig();
    const printer = await this.bambuddyRepository.findPrinterByLabel(config, printerId);
    if (!printer) {
      throw new NotFoundError(`Printer with ID ${printerId} not found on the Bambuddy server`);
    }

    const materials = await this.getMaterials();
    const scanned = updates.filaments.map((tagId) =>
      tagId === EMPTY_SLOT_TAG_ID
        ? EMPTY_SLOT
        : materials.find((material) => material.tagId === tagId),
    );
    if (!scanned.every(isRecognized)) {
      throw new UserError('One or more scanned tags do not match a print material');
    }

    const slots = await this.bambuddyRepository.listAmsSlots(config, printer.id);

    if (slots.length < scanned.length) {
      throw new UserError(
        `${printer.name} has ${slots.length} AMS slots but ${scanned.length} filaments were scanned`,
      );
    }

    for (const [index, material] of scanned.entries()) {
      if (material === EMPTY_SLOT) {
        await this.bambuddyRepository.resetAmsSlot(config, printer.id, slots[index]);
        continue;
      }

      await this.bambuddyRepository.configureAmsSlot(
        config,
        printer.id,
        slots[index],
        toSlotFilament(material),
      );
    }
  }

  private async bambuddyConfig(): Promise<BambuddyConfig> {
    const config = await this.settingsRepository.getSetting('bambuddy');

    if (!config.serverUrl || !config.apiKey) {
      throw new UserError('Bambuddy server URL or API key not set in settings');
    }

    return config;
  }
}

function toSlotFilament(material: PrintMaterial): BambuddySlotFilament {
  const type = baseMaterial(material.materialType) ?? 'PLA';
  const temps = nozzleTemps(type);

  return {
    tray_info_idx: material.filamentId,
    tray_type: type,
    tray_sub_brands: filamentName(material.vendor, material.materialType),
    tray_color: toTrayColor(material.colorHex),
    nozzle_temp_min: temps.min,
    nozzle_temp_max: temps.max,
    // The filament id already identifies a stock filament, and a setting id the slicer cannot
    // resolve makes it fall back to the generic filament instead.
    setting_id: '',
  };
}

export const printMaterialsService = new PrintMaterialsService();
