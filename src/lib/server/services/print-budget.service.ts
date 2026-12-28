import type {
  BudgetLimitDto,
  BudgetPrint,
  BudgetResetDto,
  BudgetView,
} from '$lib/remotes/dtos/print-farm.dto';
import { NotFoundError } from '$lib/errors';
import { BaseService } from '$lib/server/services/base.service';
import { JobViews, staffNames } from '$lib/server/utils/job-views';
import {
  budgetState,
  estimateCents,
  ledgerCents,
  newestReset,
  rowsAfterReset,
} from '$lib/server/utils/print-budget';
import type { JobRecord, PlateRecord } from '$lib/server/utils/print-jobs';
import { withFarmJobs } from '$lib/server/utils/print-plates';
import { BUDGET_KIND, JOB_OUTCOME, OUTCOME_SOURCE } from '$lib/utils/print-farm';

type OwnedJob = { record: PlateRecord; job: JobRecord };

function newestFirst(a: OwnedJob, b: OwnedJob) {
  const time = ({ job }: OwnedJob) => (job.endedDate ?? job.createdDate).toMillis();
  return time(b) - time(a);
}

/** The filament that staff print for themselves. */
export class PrintBudgetService extends BaseService {
  async getBudgets(): Promise<BudgetView[]> {
    const [users, stored, staff] = await Promise.all([
      this.userRepository.getAll(),
      this.printPlateRepository.getByOwner(),
      staffNames(this),
    ]);
    const records = await withFarmJobs(this, stored);
    const views = await JobViews.load(this, records);
    const recordsOf = Map.groupBy(records, ({ plate }) => plate.ownerEmail!);
    const emails = new Set([...users.map((user) => user.email), ...recordsOf.keys()]);

    const budgets = await Promise.all(
      [...emails].map((email) => this.getBudget(email, recordsOf.get(email) ?? [], views)),
    );
    return budgets
      .map(({ email, ...budget }) => ({
        ...budget,
        staff: staff(email),
        changes: budget.changes.map(({ actorEmail, ...change }) => ({
          ...change,
          actor: staff(actorEmail),
        })),
      }))
      .toSorted((a, b) => a.staff.name.localeCompare(b.staff.name));
  }

  private async getBudget(email: string, records: PlateRecord[], views: JobViews) {
    const [changes, ledger] = await Promise.all([
      this.printBudgetRepository.getChanges(email),
      this.filamentLedgerRepository.getByStaff(email),
    ]);
    const reset = newestReset(changes);
    const paidAfterReset = new Set(rowsAfterReset(ledger, reset).map((row) => row.jobId));
    const paid = Map.groupBy(ledger, (row) => row.jobId);

    const jobs = records
      .flatMap((record) => record.jobs.map((job) => ({ record, job })))
      .filter(({ job }) => job.outcome !== JOB_OUTCOME.CANCELED || paid.has(job.id))
      .toSorted(newestFirst);
    const isCurrent = ({ job }: OwnedJob) =>
      paid.has(job.id)
        ? paidAfterReset.has(job.id)
        : !job.endedDate || !reset || job.endedDate > reset;
    const toPrint = ({ record, job }: OwnedJob): BudgetPrint => {
      const view = views.job(record, job);
      const reserved = job.outcome === null;
      return {
        job: view,
        cents: reserved ? estimateCents(record.filaments) : ledgerCents(paid.get(job.id) ?? []),
        reserved,
        failedBy:
          job.outcome === JOB_OUTCOME.FAILED &&
          job.outcomeSource === OUTCOME_SOURCE.STAFF &&
          job.outcomeActor
            ? views.staffMember(job.outcomeActor)
            : null,
      };
    };
    const prints = jobs.filter(isCurrent).map(toPrint);
    const reservedCents = prints
      .filter((print) => print.reserved)
      .reduce((total, print) => total + print.cents, 0);
    return {
      email,
      ...budgetState(changes, ledger, reservedCents),
      changes: changes.map(({ id, kind, limitCents, note, actorEmail, createdDate }) => ({
        id,
        kind,
        limitCents,
        note,
        actorEmail,
        createdDate,
      })),
      prints,
      earlierPrints: jobs.filter((job) => !isCurrent(job)).map(toPrint),
    };
  }

  async setLimit({ staffEmail, limitCents, note }: BudgetLimitDto, actorEmail: string) {
    await this.requireStaff(staffEmail);
    await this.printBudgetRepository.add({
      staffEmail,
      kind: BUDGET_KIND.LIMIT,
      limitCents,
      note,
      actorEmail,
    });
  }

  /** The used amount starts at zero again. The limit stays. */
  async reset({ staffEmail, note }: BudgetResetDto, actorEmail: string) {
    await this.requireStaff(staffEmail);
    await this.printBudgetRepository.add({
      staffEmail,
      kind: BUDGET_KIND.RESET,
      note,
      actorEmail,
    });
  }

  private async requireStaff(email: string) {
    if (!(await this.userRepository.getByEmail(email))) {
      throw new NotFoundError('Staff member not found');
    }
  }
}

export const printBudgetService = new PrintBudgetService();
