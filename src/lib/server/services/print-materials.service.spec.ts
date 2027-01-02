import type { FilamentVendorDto } from '$lib/remotes/dtos/print-materials.dto';
import { factory } from '$test/factory';
import { newTestService, stubSettings, type ServiceMocks } from '$test/utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrintMaterialsService } from './print-materials.service';

const CATALOG: FilamentVendorDto[] = [
  {
    vendor: 'Bambu Lab',
    materials: [
      {
        material: 'PLA Basic',
        filamentId: 'GFA00',
        colors: [
          { name: 'Black', hex: '#000000' },
          { name: 'Red', hex: '#C12E1F' },
        ],
      },
    ],
  },
];

const BLACK_PLA = { vendor: 'Bambu Lab', materialType: 'PLA Basic', colorName: 'Black' };
const PRODUCT_ID = 'product-1';
const RED_PLA = { ...BLACK_PLA, colorName: 'Red' };

describe(PrintMaterialsService.name, () => {
  let sut: PrintMaterialsService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(PrintMaterialsService));
    vi.spyOn(sut, 'getFilamentCatalog').mockResolvedValue(CATALOG);
    stubSettings(mocks.settingsRepository, { farm: { enabled: false } });
    mocks.printProductRepository.findOrCreate.mockImplementation(async (product) =>
      factory.printFilamentProduct({ ...product, id: PRODUCT_ID }),
    );
    mocks.printMaterialsRepository.getAll.mockResolvedValue([]);
    mocks.printMaterialsRepository.getActive.mockResolvedValue([]);
    mocks.printMaterialsRepository.create.mockImplementation(async (row) =>
      factory.printMaterial(row),
    );
    mocks.printMaterialsRepository.update.mockImplementation(async (id, updates) =>
      factory.printMaterial({ id, ...updates }),
    );
  });

  describe('getMaterials', () => {
    it('should return every material that is not archived', async () => {
      const materials = [factory.printMaterial(), factory.printMaterial({ colorName: 'Red' })];
      mocks.printMaterialsRepository.getActive.mockResolvedValue(materials);

      const result = await sut.getMaterials();

      expect(result).toEqual(materials);
    });
  });

  describe('createMaterial', () => {
    it('should store the filament with its color and filament id from the catalog', async () => {
      await sut.createMaterial({ available: true, tagId: 'A1B2C3D4', filament: RED_PLA });

      expect(mocks.printMaterialsRepository.create).toHaveBeenCalledWith({
        available: true,
        tagId: 'A1B2C3D4',
        ...RED_PLA,
        colorHex: '#C12E1F',
        filamentId: 'GFA00',
        productId: PRODUCT_ID,
      });
    });

    it('should reject a filament Bambuddy does not have', async () => {
      const filament = { ...BLACK_PLA, colorName: 'Plaid' };

      await expect(sut.createMaterial({ available: true, tagId: null, filament })).rejects.toThrow(
        'Bambuddy has no PLA Basic · Plaid',
      );
    });

    it('should reject a second active material for the same filament', async () => {
      mocks.printMaterialsRepository.getActive.mockResolvedValue([factory.printMaterial()]);

      await expect(
        sut.createMaterial({ available: true, tagId: null, filament: BLACK_PLA }),
      ).rejects.toThrow('PLA Basic · Black is already a material');
    });

    it('should reject a tag ID another material uses', async () => {
      mocks.printMaterialsRepository.getAll.mockResolvedValue([
        factory.printMaterial({ tagId: 'A1B2C3D4' }),
      ]);

      await expect(
        sut.createMaterial({ available: true, tagId: 'A1B2C3D4', filament: RED_PLA }),
      ).rejects.toThrow('PLA Basic · Black already uses tag ID A1B2C3D4');
    });

    it('should reject the empty slot tag ID', async () => {
      await expect(
        sut.createMaterial({ available: true, tagId: 'EMPTY---', filament: RED_PLA }),
      ).rejects.toThrow('reserved for the empty slot card');
    });
  });

  describe('updateMaterial', () => {
    it('should only change the fields given', async () => {
      await sut.updateMaterial({ id: 'mat-1', available: false });

      expect(mocks.printMaterialsRepository.update).toHaveBeenCalledWith('mat-1', {
        available: false,
      });
      expect(sut.getFilamentCatalog).not.toHaveBeenCalled();
    });

    it('should let a material keep its own filament and tag', async () => {
      const material = factory.printMaterial({ id: 'mat-1', tagId: 'A1B2C3D4' });
      mocks.printMaterialsRepository.getAll.mockResolvedValue([material]);
      mocks.printMaterialsRepository.getActive.mockResolvedValue([material]);

      await sut.updateMaterial({ id: 'mat-1', tagId: 'A1B2C3D4', filament: BLACK_PLA });

      expect(mocks.printMaterialsRepository.update).toHaveBeenCalledWith('mat-1', {
        tagId: 'A1B2C3D4',
        ...BLACK_PLA,
        colorHex: '#000000',
        filamentId: 'GFA00',
        productId: PRODUCT_ID,
      });
    });

    it('should clear the tag ID when given null', async () => {
      await sut.updateMaterial({ id: 'mat-1', tagId: null });

      expect(mocks.printMaterialsRepository.update).toHaveBeenCalledWith('mat-1', {
        tagId: null,
      });
    });

    it('should reject switching to a filament another material already is', async () => {
      mocks.printMaterialsRepository.getActive.mockResolvedValue([
        factory.printMaterial({ id: 'other', colorName: 'Red' }),
      ]);

      await expect(sut.updateMaterial({ id: 'mat-1', filament: RED_PLA })).rejects.toThrow(
        'is already a material',
      );
    });
  });

  describe('material type order', () => {
    it('should save the order to settings', async () => {
      mocks.settingsRepository.setSetting.mockImplementation(async (_key, value) => value);

      await sut.setMaterialTypeOrder({ types: ['PLA Basic', 'PETG HF'] });

      expect(mocks.settingsRepository.setSetting).toHaveBeenCalledWith('printMaterialTypeOrder', {
        types: ['PLA Basic', 'PETG HF'],
      });
    });
  });

  describe('updateAMS', () => {
    it('should reset slots scanned with the empty slot card', async () => {
      stubSettings(mocks.settingsRepository, {
        farm: { enabled: false },
        bambuddy: { serverUrl: 'http://bambuddy', apiKey: 'key' },
      });
      mocks.bambuddyRepository.findPrinterByLabel.mockResolvedValue({
        id: 7,
        name: 'SF 01',
        model: 'X1C',
        is_active: true,
      });
      mocks.bambuddyRepository.listAmsSlots.mockResolvedValue([
        { amsId: 0, trayId: 0 },
        { amsId: 0, trayId: 1 },
      ]);
      mocks.bambuddyRepository.configureAmsSlot.mockResolvedValue(undefined);
      mocks.bambuddyRepository.resetAmsSlot.mockResolvedValue(undefined);
      mocks.printMaterialsRepository.getActive.mockResolvedValue([
        factory.printMaterial({ tagId: 'A1B2C3D4' }),
      ]);

      await sut.updateAMS('SF-01', { filaments: ['EMPTY---', 'A1B2C3D4'] }, 'kiosk');

      expect(mocks.bambuddyRepository.findPrinterByLabel).toHaveBeenCalledWith(
        expect.anything(),
        'SF-01',
      );
      expect(mocks.bambuddyRepository.resetAmsSlot).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        7,
        { amsId: 0, trayId: 0 },
      );
      expect(mocks.bambuddyRepository.configureAmsSlot).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        7,
        { amsId: 0, trayId: 1 },
        expect.objectContaining({ tray_info_idx: 'GFA00' }),
      );
    });
  });
});
