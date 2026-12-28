import {
  describeWithDatabase,
  runMigrationFile,
  runMigrationFiles,
  useEmptyDatabase,
} from '$test/db';
import { beforeAll, expect, it } from 'vitest';
import journal from './meta/_journal.json';

const TAG = '0018_print_farm';
const EARLIER_MIGRATIONS = journal.entries
  .map((entry) => entry.tag)
  .slice(
    0,
    journal.entries.findIndex((entry) => entry.tag === TAG),
  );

const MATERIALS = [
  ['pla-black', 'Bambu Lab', 'PLA Basic', 'Black'],
  ['pla-red', 'Bambu Lab', 'PLA Basic', 'Red'],
  ['petg', 'Bambu Lab', 'PETG HF', 'Black'],
  ['tpu', 'Bambu Lab', 'TPU 95A HF', 'Black'],
  ['asa', 'Polymaker', 'ASA', 'Black'],
];

describeWithDatabase('print farm migration', () => {
  const database = useEmptyDatabase('print_farm_migration');

  beforeAll(async () => {
    const { sql } = database;
    await runMigrationFiles(sql, EARLIER_MIGRATIONS);
    for (const [id, vendor, type, color] of MATERIALS) {
      await sql`
        insert into print_material (id, available, archived, filament_id, vendor, material_type, color_name, color_hex)
        values (${id}, true, false, 'GFA00', ${vendor}, ${type}, ${color}, '#000000')`;
    }
    await sql`
      insert into payment (id, type, status, issued_date, customer_name, customer_email, line_items, discounts, total)
      values ('old', 'print_request', 'quote', now(), 'Jane', 'jane@example.com', '[]', '[]', 0)`;
    await runMigrationFile(sql, TAG);
  });

  it('gives each material a product with the first prices', async () => {
    const rows = await database.sql<{ id: string; cents: number[] }[]>`
      select material.id, array_agg(price.cents_per_kg order by price.kind desc) as cents
      from print_material as material
      join print_filament_price as price on price.product_id = material.product_id
      group by material.id`;

    expect(Object.fromEntries(rows.map((row) => [row.id, row.cents]))).toEqual({
      'pla-black': [4000, 1100],
      'pla-red': [4000, 1100],
      petg: [4000, 1100],
      tpu: [8000, 2000],
      asa: [6500, 1900],
    });
  });

  it('makes one product for the colors of one type', async () => {
    const rows = await database.sql`select id from print_filament_product`;

    expect(rows).toHaveLength(4);
  });

  it('keeps the present payments payable', async () => {
    const [payment] = await database.sql`select quote_version from payment`;

    expect(payment.quote_version).toBe(1);
  });

  it('gives a product to a material that the earlier version of Orion writes', async () => {
    const { sql } = database;
    await sql`
      insert into print_material (id, available, archived, filament_id, vendor, material_type, color_name, color_hex)
      values ('old-version', true, false, 'GFG00', 'Prusament', 'PETG', 'Orange', '#FF8800')`;
    const productOf = async () => {
      const [row] = await sql`
        select product.vendor, product.material_type, product.base_type
        from print_material as material
        join print_filament_product as product on product.id = material.product_id
        where material.id = 'old-version'`;
      return Object.values(row);
    };
    expect(await productOf()).toEqual(['Prusament', 'PETG', 'PETG']);

    await sql`
      update print_material set vendor = 'Bambu Lab', material_type = 'PLA Basic'
      where id = 'old-version'`;
    expect(await productOf()).toEqual(['Bambu Lab', 'PLA Basic', 'PLA']);
  });
});
