import {
  describeWithDatabase,
  runMigrationFile,
  runMigrationFiles,
  useEmptyDatabase,
} from '$test/db';
import { beforeAll, expect, it } from 'vitest';

const EARLIER_MIGRATIONS = [
  '0000_baseline',
  '0001_car_bay_booking',
  '0002_member_management',
  '0003_car_bay_closure',
  '0004_unified_payments',
  '0005_email_templates',
  '0006_booking_passes',
  '0007_remove_waiver_duplicate_visits',
  '0008_services',
  '0009_remove_payment_reminder_template',
  '0010_service_completion',
  '0011_material_from_bambuddy',
  '0012_per_part_material',
  '0013_service_payment_template',
  '0014_car_bay_customer_type',
];

describeWithDatabase('space hours migration', () => {
  const database = useEmptyDatabase('space_hours_migration');

  beforeAll(async () => {
    await runMigrationFiles(database.sql, EARLIER_MIGRATIONS);
    await database.sql`
      INSERT INTO settings (key, value) VALUES ('carBayPolicy', ${JSON.stringify({
        weekdayOpenHour: 9,
        weekdayCloseHour: 17,
        weekendOpenHour: 10,
        weekendCloseHour: 14,
      })}::jsonb)`;
    await runMigrationFile(database.sql, '0015_space_hours_and_shifts');
  });

  it('copies the car bay hours into the space hours', async () => {
    const [row] = await database.sql<
      { value: Record<string, unknown> }[]
    >`SELECT value FROM settings WHERE key = 'spaceHours'`;

    expect(row.value.MON).toEqual([{ start: '09:00', end: '17:00' }]);
    expect(row.value.FRI).toEqual([{ start: '09:00', end: '17:00' }]);
    expect(row.value.SAT).toEqual([{ start: '10:00', end: '14:00' }]);
    expect(row.value.SUN).toEqual([{ start: '10:00', end: '14:00' }]);
  });
});
