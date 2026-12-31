import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';

const CONTRACTS_DIR = fileURLToPath(new URL('../../../../contracts', import.meta.url));
const ROLE_TRIES = 10;

/** The contract changes the search path of its connection, and the pool uses the connection again. */
async function runContract(sql: postgres.Sql, name: string) {
  const contract = await readFile(`${CONTRACTS_DIR}/${name}`, 'utf8');
  await sql.unsafe(`${contract}\nRESET search_path;`);
}

/**
 * Makes the schema of OrionFarm from its contract, for tests and local development. In production
 * OrionFarm makes it. The roles are for the full server, so two databases can collide here.
 */
export async function createFarmSchema(sql: postgres.Sql, tries = ROLE_TRIES): Promise<void> {
  const [{ exists }] = await sql`select to_regclass('farm.job') is not null as exists`;
  if (exists) return;
  try {
    await runContract(sql, 'farm-bootstrap.sql');
  } catch (error) {
    if (tries === 0) throw error;
    return await createFarmSchema(sql, tries - 1);
  }
  await runContract(sql, 'farm-schema.sql');
}
