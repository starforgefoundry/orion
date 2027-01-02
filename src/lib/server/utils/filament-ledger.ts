import type { NewLedgerRow } from '$lib/server/repositories/filament-ledger.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import type { PrintJobUse } from '$lib/server/db/schema';
import type { PlateRecord } from '$lib/server/utils/print-jobs';
import { findJob } from '$lib/server/utils/print-plates';
import {
  JOB_OUTCOME,
  LEDGER_ACCOUNT,
  USE_SOURCE,
  type JobOutcome,
  type LedgerAccount,
} from '$lib/utils/print-farm';

/** Who pays for a print with this result. */
export function accountFor(
  { ownerEmail }: Pick<PlateRecord['plate'], 'ownerEmail'>,
  result: JobOutcome,
): LedgerAccount {
  if (result === JOB_OUTCOME.FAILED) return LEDGER_ACCOUNT.WASTE;
  if (ownerEmail) return LEDGER_ACCOUNT.STAFF;
  return result === JOB_OUTCOME.DONE ? LEDGER_ACCOUNT.REQUEST : LEDGER_ACCOUNT.WASTE;
}

type JobEntry = Pick<NewLedgerRow, 'materialId' | 'milligrams' | 'reason' | 'actor'> &
  Partial<Pick<NewLedgerRow, 'outboxId'>> & { jobId: string; printId: string };

export function jobLedgerRow(
  { plate, filaments }: Pick<PlateRecord, 'plate' | 'filaments'>,
  account: LedgerAccount,
  entry: JobEntry,
): NewLedgerRow {
  const filament = filaments.find((item) => item.materialId === entry.materialId);
  return {
    ...entry,
    account,
    printRequestId: plate.printRequestId,
    staffEmail: account === LEDGER_ACCOUNT.STAFF ? plate.ownerEmail : null,
    purchaseCentsPerKg: filament?.purchaseCentsPerKg ?? 0,
  };
}

/** The amounts that a job has now, after all its corrections. */
export function presentAmounts(rows: NewLedgerRow[]) {
  const groups = Map.groupBy(rows, (row) =>
    [row.materialId, row.account, row.printId, row.purchaseCentsPerKg].join(),
  );
  return [...groups.values()]
    .map((group) => ({
      ...group[0],
      milligrams: group.reduce((total, row) => total + row.milligrams, 0),
    }))
    .filter((row) => row.milligrams !== 0);
}

/** The space pays for a print that a staff member marks failed. The amount moves one time. */
export async function moveToWaste(
  repos: ServiceRepositories,
  jobId: string,
  reason: string,
  actor: string,
) {
  const rows = await repos.filamentLedgerRepository.getByJobs([jobId]);
  const moves = presentAmounts(rows)
    .filter((row) => row.account !== LEDGER_ACCOUNT.WASTE)
    .flatMap((row) => {
      const { id, createdDate, outboxId, ...amount } = row;
      return [
        { ...amount, milligrams: -row.milligrams, reason, actor },
        { ...amount, account: LEDGER_ACCOUNT.WASTE, staffEmail: null, reason, actor },
      ];
    });
  await repos.filamentLedgerRepository.add(moves);
}

/** Replaces the measured weight of one filament of a job. An observed print has no ledger row. */
export async function correctJobUse(
  repos: ServiceRepositories,
  record: PlateRecord,
  use: PrintJobUse,
  milligrams: number,
  by: { reason: string; actor: string },
) {
  const job = findJob(record, use.jobId);
  const rows = await repos.filamentLedgerRepository.getByJobs([job.id]);
  // The last row has the present account, also after "Mark failed".
  const account = rows.at(-1)?.account ?? accountFor(record.plate, job.outcome!);
  const entry = { ...by, jobId: job.id, printId: use.printId, materialId: use.materialId };

  await repos.printPlateRepository.setUse({ ...use, milligrams, source: USE_SOURCE.MANUAL });
  if (use.observed) return;
  await repos.filamentLedgerRepository.add(
    [-use.milligrams, milligrams]
      .filter((amount) => amount !== 0)
      .map((amount) => jobLedgerRow(record, account, { ...entry, milligrams: amount })),
  );
}
