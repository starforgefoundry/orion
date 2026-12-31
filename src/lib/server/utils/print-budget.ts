import type { FilamentLedgerRow, StaffPrintBudget } from '$lib/server/db/schema';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import type { PlateFilament } from '$lib/server/utils/print-jobs';
import { BUDGET_KIND, filamentCents, LEDGER_ACCOUNT } from '$lib/utils/print-farm';
import type { DateTime } from 'luxon';

type LedgerCost = Pick<FilamentLedgerRow, 'milligrams' | 'purchaseCentsPerKg'>;

export function ledgerCents(rows: LedgerCost[]) {
  return rows.reduce((sum, row) => sum + filamentCents(row.milligrams, row.purchaseCentsPerKg), 0);
}

/** The purchase cost of one copy, from the grams of the slicer. */
export function estimateCents(
  filaments: Pick<PlateFilament, 'milligrams' | 'purchaseCentsPerKg'>[],
) {
  return ledgerCents(filaments);
}

export type BudgetState = {
  limitCents: number | null;
  usedCents: number;
  reservedCents: number;
  remainderCents: number | null;
};

export function newestReset(changes: StaffPrintBudget[]): DateTime | null {
  return changes.find((change) => change.kind === BUDGET_KIND.RESET)?.createdDate ?? null;
}

/**
 * The rows that count after a reset. A correction belongs to the print that it corrects, so a
 * print from before the reset never gives money back after it.
 */
export function rowsAfterReset(rows: FilamentLedgerRow[], reset: DateTime | null) {
  const staffRows = rows.filter((row) => row.account === LEDGER_ACCOUNT.STAFF);
  if (!reset) return staffRows;
  const byJob = Map.groupBy(staffRows, (row) => row.jobId);
  return [...byJob.values()].filter(([first]) => first.createdDate > reset).flat();
}

/** `changes` has the newest first, and `ledger` the oldest first. */
export function budgetState(
  changes: StaffPrintBudget[],
  ledger: FilamentLedgerRow[],
  reservedCents: number,
): BudgetState {
  const limitCents =
    changes.find((change) => change.kind === BUDGET_KIND.LIMIT)?.limitCents ?? null;
  const usedCents = ledgerCents(rowsAfterReset(ledger, newestReset(changes)));
  return {
    limitCents,
    usedCents,
    reservedCents,
    remainderCents: limitCents === null ? null : limitCents - usedCents - reservedCents,
  };
}

export async function getBudget(repos: ServiceRepositories, staffEmail: string) {
  const [changes, ledger, plates] = await Promise.all([
    repos.printBudgetRepository.getChanges(staffEmail),
    repos.filamentLedgerRepository.getByStaff(staffEmail),
    repos.printPlateRepository.getByOwner(staffEmail),
  ]);
  const reserved = plates.reduce((total, { jobs, filaments }) => {
    const open = jobs.filter((job) => job.outcome === null).length;
    return total + open * estimateCents(filaments);
  }, 0);
  return budgetState(changes, ledger, reserved);
}
