import { schema } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import {
  DEFAULT_CAR_BAY_POLICY,
  DEFAULT_CAR_BAY_RATES,
  type CarBayPolicy,
  type CarBayRates,
} from '$lib/utils/car-bay';
import { DEFAULT_PRINT_PRICING, type PrintPricing } from '$lib/utils/print-pricing';
import type {
  autoplateSettings,
  bambuddySettings,
  carBayAvailabilityDto,
  classSettingsDto,
  memberSquareSettingsDto,
  printRequestSettings,
  printRequestSquareSettings,
} from '$lib/remotes/dtos/settings.dto';
import type { MaterialTypeOrderDto } from '$lib/remotes/dtos/print-materials.dto';
import type { FarmSettingsDto } from '$lib/remotes/dtos/print-farm.dto';
import type { SquareHoursSyncStatus } from '$lib/remotes/dtos/hours.dto';
import { DEFAULT_SPACE_HOURS, type WeeklyHours } from '$lib/utils/hours';
import { eq, sql } from 'drizzle-orm';
import type * as v from 'valibot';

/** A Google calendar that Orion owns for everyone. Empty until someone first asks for it. */
type SharedCalendar = { calendarId: string };

export type SettingsMap = {
  printRequest: v.InferOutput<typeof printRequestSettings>;
  printRequestSquare: v.InferOutput<typeof printRequestSquareSettings>;
  printPricing: PrintPricing;
  classSettings: v.InferOutput<typeof classSettingsDto>;
  bambuddy: v.InferOutput<typeof bambuddySettings>;
  autoplate: v.InferOutput<typeof autoplateSettings>;
  carBayRates: CarBayRates;
  carBayPolicy: CarBayPolicy;
  carBayAvailability: v.InferOutput<typeof carBayAvailabilityDto>;
  memberSquare: v.InferOutput<typeof memberSquareSettingsDto>;
  kiosk: { deviceToken: string };
  printMaterialTypeOrder: MaterialTypeOrderDto;
  spaceHours: WeeklyHours;
  squareHoursSync: SquareHoursSyncStatus;
  staffScheduleCalendar: SharedCalendar;
  hoursCalendar: SharedCalendar;
  /** Off: prints go through Bambuddy as before. */
  farm: FarmSettingsDto;
  /** One row for all pods, so only one of them reports an outage. */
  farmOutage: { offline: boolean };
};

const defaults: SettingsMap = {
  printRequest: {
    isOpen: true,
    announcement: '',
    announcementUntil: '',
    maxUploadMB: 1000,
    allowedFileTypes: '.stl, .3mf, .step, .stp',
    discordWebhookUrl: '',
  },
  printRequestSquare: {
    locationId: '',
  },
  printPricing: DEFAULT_PRINT_PRICING,
  classSettings: {
    discordWebhookUrl: '',
  },
  bambuddy: {
    serverUrl: '',
    apiKey: '',
  },
  autoplate: {
    serverUrl: '',
    apiKey: '',
    notifyAfter: false,
  },
  carBayRates: DEFAULT_CAR_BAY_RATES,
  carBayPolicy: DEFAULT_CAR_BAY_POLICY,
  carBayAvailability: {
    isOpen: true,
  },
  memberSquare: {
    dayPassItemVariationIds: [],
  },
  kiosk: {
    deviceToken: '',
  },
  printMaterialTypeOrder: {
    types: [],
  },
  spaceHours: DEFAULT_SPACE_HOURS,
  squareHoursSync: { syncedAt: '', ok: true, message: '' },
  staffScheduleCalendar: { calendarId: '' },
  hoursCalendar: { calendarId: '' },
  farm: { enabled: false },
  farmOutage: { offline: false },
};

const FARM_OUTAGE_KEY = 'farmOutage' satisfies keyof SettingsMap;

export class SettingsRepository extends BaseRepository {
  /** The saved value without defaults filled in, or undefined when it was never saved. */
  async getStoredSetting(key: keyof SettingsMap) {
    const [setting] = await this.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, key));
    return setting?.value as Record<string, unknown> | undefined;
  }

  async getSetting<K extends keyof SettingsMap>(key: K) {
    const [setting] = await this.db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, key as string));

    return {
      ...defaults[key],
      ...(setting?.value as Partial<SettingsMap[K]>),
    };
  }

  async setSetting<K extends keyof SettingsMap>(
    key: K,
    value: SettingsMap[K],
  ): Promise<SettingsMap[K]> {
    const [updated] = await this.db
      .insert(schema.settings)
      .values({
        key: key as string,
        value: value,
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: {
          value: value,
        },
      })
      .returning();

    return updated.value as SettingsMap[K];
  }

  /** Returns true for the one caller that changes the state. */
  async setFarmOutage(offline: boolean) {
    const value: SettingsMap['farmOutage'] = { offline };
    const rows = await this.db
      .insert(schema.settings)
      .values({ key: FARM_OUTAGE_KEY, value })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value },
        setWhere: sql`${schema.settings.value} ->> 'offline' <> ${String(offline)}`,
      })
      .returning();
    return rows.length > 0;
  }
}
