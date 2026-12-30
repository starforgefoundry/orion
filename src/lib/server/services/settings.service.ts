import type { PublicPrintRequestFormDto } from '$lib/remotes/dtos/settings.dto';
import type { SettingsMap } from '$lib/server/repositories/settings.repository';
import {
  autoplateErrorMessage,
  isAutoplateConfigured,
} from '$lib/server/repositories/autoplate.repository';
import { BaseService } from '$lib/server/services/base.service';
import { closureMessage, HOURS_AREA } from '$lib/utils/hours';
import { spaceDate } from '$lib/utils/space';
import { DateTime } from 'luxon';
import type { CatalogObject } from 'square';

const CATALOG_DISCOUNT = 'DISCOUNT';
const CATALOG_ITEM_VARIATION = 'ITEM_VARIATION';

/** What the Square settings held before print pricing moved into Orion. */
type LegacyPrintSquareSettings = {
  memberPrintDiscountId?: string;
  additionalBuildPlateItemId?: string;
};

export class SettingsService extends BaseService {
  async getPublicPrintRequestForm(): Promise<PublicPrintRequestFormDto> {
    const [settings, materials, typeOrder, closure] = await Promise.all([
      this.settingsRepository.getSetting('printRequest'),
      this.printMaterialsRepository.getAvailable(),
      this.settingsRepository.getSetting('printMaterialTypeOrder'),
      this.hoursRepository.getAreaClosure(HOURS_AREA.PRINT_REQUESTS, spaceDate(DateTime.now())),
    ]);

    return {
      isOpen: settings.isOpen && !closure,
      closedReason: closure ? closureMessage(closure) : '',
      announcement: settings.announcement,
      announcementUntil: settings.announcementUntil,
      maxUploadMB: settings.maxUploadMB,
      allowedFileTypes: settings.allowedFileTypes,
      materials: materials.map(({ id, materialType, colorName, colorHex }) => ({
        id,
        materialType,
        colorName,
        colorHex,
      })),
      materialTypeOrder: typeOrder.types,
    };
  }

  async get<K extends keyof SettingsMap>(key: K) {
    return await this.settingsRepository.getSetting(key);
  }

  async set<K extends keyof SettingsMap>(key: K, value: SettingsMap[K]) {
    return await this.settingsRepository.setSetting(key, value);
  }

  async setPrintRequestSettings(value: SettingsMap['printRequest']) {
    const current = await this.settingsRepository.getSetting('printRequest');

    return await this.settingsRepository.setSetting('printRequest', { ...current, ...value });
  }

  async getBambuddySettings() {
    const { serverUrl, apiKey } = await this.settingsRepository.getSetting('bambuddy');

    return { serverUrl, hasApiKey: apiKey !== '' };
  }

  async setBambuddySettings(value: { serverUrl: string; apiKey: string }) {
    const current = await this.settingsRepository.getSetting('bambuddy');

    await this.settingsRepository.setSetting('bambuddy', {
      serverUrl: value.serverUrl,
      apiKey: value.apiKey === '' ? current.apiKey : value.apiKey,
    });

    return await this.getBambuddySettings();
  }

  async getBambuddyStatus() {
    const config = await this.settingsRepository.getSetting('bambuddy');

    if (!config.serverUrl || !config.apiKey) {
      return { connected: false as const, reason: 'No Bambuddy server is configured.' };
    }

    try {
      const [user, printers] = await Promise.all([
        this.bambuddyRepository.getCurrentUser(config),
        this.bambuddyRepository.listPrinters(config),
      ]);

      return { connected: true as const, username: user.username, printerCount: printers.length };
    } catch (cause) {
      return {
        connected: false as const,
        reason: cause instanceof Error ? cause.message : 'Bambuddy rejected the request.',
      };
    }
  }

  async getAutoplateSettings() {
    const { apiKey, ...settings } = await this.settingsRepository.getSetting('autoplate');

    return { ...settings, hasApiKey: apiKey !== '' };
  }

  async setAutoplateSettings(value: SettingsMap['autoplate']) {
    const current = await this.settingsRepository.getSetting('autoplate');

    await this.settingsRepository.setSetting('autoplate', {
      ...value,
      apiKey: value.apiKey || current.apiKey,
    });
  }

  async getAutoplateStatus() {
    const config = await this.settingsRepository.getSetting('autoplate');

    if (!isAutoplateConfigured(config)) {
      return { connected: false as const, reason: 'No Autoplate server is configured.' };
    }

    try {
      const { working, queued } = await this.autoplateRepository.getQueue(config);

      return { connected: true as const, working, queued };
    } catch (cause) {
      return { connected: false as const, reason: autoplateErrorMessage(cause) };
    }
  }

  /**
   * Prices used to live in Square's catalog. The first time Orion runs without its own print
   * pricing, it copies them over so billing doesn't start at zero.
   */
  async importLegacyPrintPricing() {
    if (await this.settingsRepository.getStoredSetting('printPricing')) return;

    const legacy = (await this.settingsRepository.getStoredSetting('printRequestSquare')) as
      | LegacyPrintSquareSettings
      | undefined;
    const discountId = legacy?.memberPrintDiscountId;
    const buildPlateId = legacy?.additionalBuildPlateItemId;
    const ids = [discountId, buildPlateId].filter((id): id is string => !!id);
    if (ids.length === 0) return;

    const objects = await this.squareRepository.getCatalogObjects(ids);
    const discount = objects.find(
      (object): object is CatalogObject.Discount =>
        object.type === CATALOG_DISCOUNT && object.id === discountId,
    );
    const buildPlate = objects.find(
      (object): object is CatalogObject.ItemVariation =>
        object.type === CATALOG_ITEM_VARIATION && object.id === buildPlateId,
    );

    return await this.settingsRepository.setSetting('printPricing', {
      memberDiscountPercent: Number(discount?.discountData?.percentage ?? 0),
      additionalBuildPlatePrice: Number(buildPlate?.itemVariationData?.priceMoney?.amount ?? 0),
    });
  }
}

export const settingsService = new SettingsService();
