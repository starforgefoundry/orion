import type { PublishPresetDto } from '$lib/remotes/dtos/plugin.dto';
import type { ProfileView } from '$lib/remotes/dtos/print-farm.dto';
import type { components } from '$lib/server/farm/plugin-api';
import { BaseService, type ServiceRepositories } from '$lib/server/services/base.service';
import { staffNames, toFarmMaterial } from '$lib/server/utils/job-views';
import { PluginError } from '$lib/server/utils/plugin-error';
import {
  BUNDLE_ID,
  BUNDLE_NAME,
  filamentProfiles,
  filamentTypeOf,
  presetContent,
  presetNameFor,
} from '$lib/server/utils/print-profiles';
import { PRESET_KIND } from '$lib/utils/print-farm';
import { DateTime } from 'luxon';
import { createHash } from 'node:crypto';

type Schemas = components['schemas'];

const NO_BRIM = 'no_brim';
const PRESET_LABEL = { machine: 'Printer', process: 'Process', filament: 'Filament' } as const;

/** The OrcaSlicer presets that all staff use. */
export class PrintProfileService extends BaseService {
  async getProfiles(): Promise<ProfileView[]> {
    const [profiles, staff] = await Promise.all([
      this.printProfileRepository.getAll(),
      staffNames(this),
    ]);
    return profiles.map(({ id, kind, name, printerModel, material, updatedDate, actorEmail }) => ({
      id,
      kind,
      name,
      printerModel,
      material: material && toFarmMaterial(material),
      updatedDate,
      updatedBy: staff(actorEmail),
    }));
  }

  /** The bundle and its hash, which changes with a preset or a sale price. */
  async getBundle(): Promise<{ bundle: Schemas['Bundle']; etag: string }> {
    const [profiles, products] = await Promise.all([
      this.printProfileRepository.getAll(),
      this.printProductRepository.getAll(),
    ]);
    const filaments = filamentProfiles(profiles);
    const shown = [
      ...profiles.filter((profile) => profile.kind !== PRESET_KIND.FILAMENT),
      ...filaments,
    ];
    const prices = await this.printProductRepository.getPrices(products.map(({ id }) => id));
    const bundle: Schemas['Bundle'] = {
      bundle_id: BUNDLE_ID,
      name: BUNDLE_NAME,
      products: products
        .filter((product) => !product.archived)
        .map(({ id, vendor, materialType }) => {
          const published = filaments.find(({ product }) => product.id === id);
          return {
            id,
            vendor,
            material_type: materialType,
            filament_type: published && filamentTypeOf(published),
          };
        }),
      presets: shown.map((profile) => ({
        kind: profile.kind,
        name: profile.name,
        printer_model: profile.printerModel,
        material_id: profile.material?.id,
        content: presetContent(
          profile,
          profile.material ? prices.get(profile.material.productId) : undefined,
        ),
      })),
    };
    const hash = createHash('sha256').update(JSON.stringify(bundle)).digest('hex');
    return { bundle, etag: `"${hash}"` };
  }

  async publish(dto: PublishPresetDto, actorEmail: string): Promise<Schemas['PublishResult']> {
    const { kind, printer_model: printerModel } = dto;
    const brim = dto.settings.brim_type;
    if (kind === PRESET_KIND.PROCESS && brim !== NO_BRIM && !dto.confirm_brim) {
      throw new PluginError('brim_on', 'This process preset has a brim.');
    }
    const preset = {
      kind,
      printerModel,
      parentName: dto.inherits,
      settings: dto.settings,
      actorEmail,
      updatedDate: DateTime.now(),
    };
    return await this.inTransaction(async (repositories) => {
      const { printProfileRepository } = repositories;
      const materials =
        kind === PRESET_KIND.FILAMENT ? await publishedColors(repositories, dto) : [null];
      const names: string[] = [];
      for (const material of materials) {
        const name = material
          ? presetNameFor(material, printerModel, await printProfileRepository.getAll())
          : `Farm ${printerModel} ${PRESET_LABEL[kind]}`;
        names.push(
          await printProfileRepository.save({ ...preset, name, materialId: material?.id ?? null }),
        );
      }
      return { names };
    });
  }
}

/** Each color of a product gets a preset. */
async function publishedColors(
  { printProductRepository, printMaterialsRepository }: ServiceRepositories,
  { product_id: productId }: PublishPresetDto,
) {
  if (!productId || !(await printProductRepository.getById(productId))) {
    throw new PluginError('product_not_found', 'The product does not exist.');
  }
  const price = (await printProductRepository.getPrices([productId])).get(productId);
  if (price?.sale == null || price.purchase == null) {
    throw new PluginError('invalid_request', 'The product has no price.');
  }
  const colors = (await printMaterialsRepository.getActive()).filter(
    (material) => material.productId === productId,
  );
  if (colors.length === 0) throw new PluginError('invalid_request', 'The product has no color.');
  return colors;
}

export const printProfileService = new PrintProfileService();
