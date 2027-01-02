import type { PublishPresetDto } from '$lib/remotes/dtos/plugin.dto';
import { describeWithDatabase } from '$test/db';
import { PRINTER, STAFF, useFarm, type TestFarm } from '$test/farm';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrintMaterialsService } from './print-materials.service';
import { PrintProductService } from './print-product.service';
import { PrintProfileService } from './print-profile.service';

describeWithDatabase('PrintProfileService', () => {
  const current = useFarm('print_profile_service');
  let farm: TestFarm;
  let sut: PrintProfileService;

  beforeEach(() => {
    ({ farm } = current);
    sut = farm.service(PrintProfileService);
  });

  function preset(overrides: Partial<PublishPresetDto> = {}): PublishPresetDto {
    return {
      kind: 'process',
      printer_model: 'P1S',
      inherits: '0.20mm Standard @BBL X1C',
      settings: { brim_type: 'no_brim' },
      confirm_brim: false,
      ...overrides,
    };
  }

  const contentOf = async (name: string) =>
    (await sut.getBundle()).bundle.presets.find((item) => item.name === name)?.content;

  it('asks before it publishes a process with a brim', async () => {
    const withBrim = preset({ settings: { brim_type: 'auto_brim' } });

    await expect(sut.publish(withBrim, STAFF)).rejects.toMatchObject({ code: 'brim_on' });
    await expect(sut.publish(preset({ settings: {} }), STAFF)).rejects.toMatchObject({
      code: 'brim_on',
    });
    expect(await sut.publish({ ...withBrim, confirm_brim: true }, STAFF)).toEqual({
      names: ['Farm P1S Process'],
    });
  });

  it('adds no machine cost to a process', async () => {
    await sut.publish(preset(), STAFF);

    expect(await contentOf('Farm P1S Process')).toMatchObject({
      time_cost: '0',
      inherits: '0.20mm Standard @BBL X1C',
      print_settings_id: 'Farm P1S Process',
    });
  });

  it('names the plugin in a machine, so that OrcaSlicer prints through it', async () => {
    const settings = { machine_start_gcode: 'G28', printer_agent: 'bambuddy' };
    await sut.publish(
      preset({ kind: 'machine', inherits: 'Bambu Lab P1S 0.4 nozzle', settings }),
      STAFF,
    );

    expect(await contentOf('Farm P1S Printer')).toMatchObject({
      machine_start_gcode: 'G28',
      printer_agent: 'orion',
      print_host: 'https://orion.example.com',
      bbl_use_printhost: '0',
    });
  });

  describe('a filament preset', () => {
    const filament = (productId: string) =>
      preset({
        kind: 'filament',
        product_id: productId,
        inherits: 'Bambu PLA Basic @BBL P1S',
        settings: { filament_type: ['PLA'], filament_flow_ratio: ['0.98'] },
      });

    it('is published for each color, and keeps the names', async () => {
      const { productId, vendor, materialType, colorName } = farm.material;
      await farm.database.insert.printMaterial({
        productId,
        vendor,
        materialType,
        colorName: 'Blue/Green',
        colorHex: '#0000FF',
      });

      const { names } = await sut.publish(filament(productId), STAFF);

      const name = (color: string) => `${vendor} ${materialType} ${color} ${PRINTER.model}`;
      expect(names.toSorted()).toEqual([name('Blue-Green'), name(colorName)]);
      expect(await contentOf(name('Blue-Green'))).toMatchObject({
        filament_flow_ratio: ['0.98'],
        default_filament_colour: ['#0000FF'],
      });
    });

    it('is refused for a product that does not exist', async () => {
      await expect(sut.publish(filament('unknown'), STAFF)).rejects.toMatchObject({
        code: 'product_not_found',
      });
    });
  });

  it('gives a new color of a product its presets', async () => {
    const { vendor, materialType } = farm.material;

    const added = await farm.service(PrintMaterialsService).createMaterial({
      available: true,
      tagId: null,
      filament: { vendor, materialType, colorName: 'White', colorHex: '#FFFFFF' },
    });

    expect(await contentOf(`${vendor} ${materialType} White P1S`)).toMatchObject({
      inherits: 'Generic PLA @BBL P1P',
      default_filament_colour: ['#FFFFFF'],
    });
    expect(added.productId).toBe(farm.material.productId);
  });

  it('leaves the preset of a renamed material with it when a new one takes the name', async () => {
    const materials = farm.service(PrintMaterialsService);
    const { id, vendor, materialType, colorName, colorHex } = farm.material;
    const filament = { vendor, materialType, colorHex };
    await materials.updateMaterial({ id, filament: { ...filament, colorName: 'Crimson' } });

    const added = await materials.createMaterial({
      available: true,
      tagId: null,
      filament: { ...filament, colorName, colorHex: '#00FF00' },
    });

    const name = `${vendor} ${materialType} ${colorName} P1S`;
    const presets = (await sut.getProfiles()).map((profile) => [
      profile.name,
      profile.material?.id,
    ]);
    expect(presets).toEqual([
      [name, id],
      [`${name} 2`, added.id],
    ]);
  });

  it('keeps each price of a product, the newest first', async () => {
    const products = farm.service(PrintProductService);
    await products.createProduct(
      {
        vendor: 'Polymaker',
        materialType: 'PolyTerra',
        baseType: 'PLA',
        saleCentsPerKg: 4000,
        purchaseCentsPerKg: 1500,
      },
      STAFF,
    );
    const find = async () =>
      (await products.getProducts()).find((product) => product.vendor === 'Polymaker')!;

    await products.setPrice(
      { productId: (await find()).id, kind: 'sale', centsPerKg: 4500 },
      STAFF,
    );

    const product = await find();
    expect(product).toMatchObject({ saleCentsPerKg: 4500, purchaseCentsPerKg: 1500 });
    const sales = product.prices.filter((price) => price.kind === 'sale');
    expect(sales.map((price) => price.centsPerKg)).toEqual([4500, 4000]);
  });
});
