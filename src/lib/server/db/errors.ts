const UNIQUE_VIOLATION = '23505';

type PostgresError = { code?: string; constraint_name?: string };

/** Drizzle wraps the driver's error, so the Postgres details sit somewhere down the `cause` chain. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof Error)) return false;

  const { code, constraint_name } = error as PostgresError;
  if (code === UNIQUE_VIOLATION && constraint_name === constraint) return true;

  return isUniqueViolation(error.cause, constraint);
}
