import {
  describeWithDatabase,
  runMigrationFile,
  runMigrationFiles,
  useEmptyDatabase,
} from '$test/db';
import { beforeAll, expect, it } from 'vitest';

describeWithDatabase('material from bambuddy migration', () => {
  const database = useEmptyDatabase('material_from_bambuddy_migration');

  async function material(id: string) {
    const [row] = await database.sql<
      { archived: boolean; available: boolean; color_name: string; filament_id: string }[]
    >`SELECT archived, available, color_name, filament_id FROM print_material WHERE id = ${id}`;
    return row;
  }

  beforeAll(async () => {
    await runMigrationFiles(database.sql, [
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
    ]);

    await database.sql`
      INSERT INTO print_material (id, name, tag_id, filament_id, vendor, material_type, color_name, color_hex) VALUES
        ('linked', 'PLA Black', 'TAG00001', 'GFA00', 'Bambu Lab', 'PLA Basic', 'Black', '#000000'),
        ('duplicate', 'PLA Black spare', NULL, 'GFA00', 'Bambu Lab', 'PLA Basic', 'Black', '#000000'),
        ('unlinked', 'Old Silk PLA - Gold', NULL, NULL, NULL, NULL, NULL, NULL),
        ('half-linked', 'PETG Mystery', NULL, 'GFG02', 'Bambu Lab', 'PETG HF', NULL, NULL)
    `;

    await runMigrationFile(database.sql, '0011_material_from_bambuddy');
  });

  it('keeps linked materials as they were', async () => {
    expect(await material('linked')).toEqual({
      archived: false,
      available: true,
      color_name: 'Black',
      filament_id: 'GFA00',
    });
  });

  it('archives a second active material for the same filament, keeping the tagged one', async () => {
    expect(await material('duplicate')).toMatchObject({ archived: true, available: false });
  });

  it('archives unlinked materials and keeps their old name readable', async () => {
    expect(await material('unlinked')).toMatchObject({
      archived: true,
      available: false,
      color_name: 'Old Silk PLA - Gold',
    });
  });

  it('archives a linked material missing its color instead of failing the migration', async () => {
    expect(await material('half-linked')).toEqual({
      archived: true,
      available: false,
      color_name: 'PETG Mystery',
      filament_id: 'GFG02',
    });
  });
});
