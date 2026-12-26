/**
 * Usage: pnpm db:verify-files
 *
 * Checks that every file key stored in Postgres exists under STORAGE_DIR.
 * Files of finished print requests are skipped, because they are deleted after a while.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

const OPEN_PRINT_REQUESTS = `SELECT id FROM print_request WHERE status IN ('in_queue', 'printing')`;

const FILE_COLUMNS = [
  {
    table: 'print_request_file',
    column: 'file_url',
    where: `print_request_id IN (${OPEN_PRINT_REQUESTS})`,
  },
  {
    table: 'print_request_comment_file',
    column: 'file_url',
    where: `comment_id IN (
      SELECT id FROM print_request_comment WHERE print_request_id IN (${OPEN_PRINT_REQUESTS})
    )`,
  },
  { table: 'inventory_item', column: 'image_url' },
  { table: 'waiver', column: 'signature_url' },
  { table: 'class_catalog', column: 'photo_url' },
];

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
if (!process.env.STORAGE_DIR) throw new Error('STORAGE_DIR is not set');

const storageDir = process.env.STORAGE_DIR;
const sql = postgres(process.env.DATABASE_URL, { max: 1 });

try {
  const missing = [];
  for (const { table, column, where = 'true' } of FILE_COLUMNS) {
    const rows = await sql<{ key: string }[]>`
      SELECT ${sql(column)} AS key FROM ${sql(table)} WHERE ${sql(column)} IS NOT NULL AND ${sql.unsafe(where)}
    `;
    for (const { key } of rows) {
      if (!existsSync(join(storageDir, key))) missing.push(`${table}.${column}: ${key}`);
    }
    console.log(`${table}.${column}: checked ${rows.length}`);
  }

  if (missing.length > 0) throw new Error(`Missing files\n${missing.join('\n')}`);
  console.log('All files present');
} finally {
  await sql.end();
}
