import { submitWithToast } from '$lib/frontend/form-submit';
import type { BudgetView } from '$lib/remotes/dtos/print-farm.dto';
import {
  getPrintBudgets,
  resetPrintBudget,
  setPrintBudgetLimit,
} from '$lib/remotes/endpoints/print-budget.remote';
import { BUDGET_KIND, type BudgetKind } from '$lib/utils/print-farm';

/** The prints that have no end yet count with their estimate. */
export function budgetUse({ usedCents, reservedCents }: BudgetView) {
  return usedCents + reservedCents;
}

/** Changes the limit of a staff member, or resets the use. */
export class BudgetEditor {
  /** Empty while staff only look at the budget. */
  action = $state<BudgetKind>();
  limitCents = $state(0);
  unlimited = $state(false);
  note = $state('');
  saving = $state(false);

  constructor(private readonly staffEmail: string) {}

  get budget() {
    return getPrintBudgets().current?.find(({ staff }) => staff.email === this.staffEmail);
  }

  get limitAction() {
    return this.budget?.limitCents === null ? 'Set Limit' : 'Change Limit';
  }

  /** A reset keeps the prints that have no end yet. */
  get usedAfter() {
    const budget = this.budget!;
    return this.action === BUDGET_KIND.RESET ? budget.reservedCents : budgetUse(budget);
  }

  get leftAfter() {
    const limit = this.limitAfter;
    return limit === null ? null : limit - this.usedAfter;
  }

  private get limitAfter() {
    if (this.action !== BUDGET_KIND.LIMIT) return this.budget!.limitCents;
    return this.unlimited ? null : this.limitCents;
  }

  start(action: BudgetKind) {
    this.action = action;
    this.limitCents = this.budget?.limitCents ?? 0;
    this.unlimited = false;
    this.note = '';
  }

  back() {
    this.action = undefined;
  }

  async save() {
    const { staffEmail, note } = this;
    this.saving = true;
    const saved = await submitWithToast(
      () =>
        this.action === BUDGET_KIND.LIMIT
          ? setPrintBudgetLimit({ staffEmail, limitCents: this.limitAfter, note })
          : resetPrintBudget({ staffEmail, note }),
      { success: 'Budget saved', error: 'Failed to save the budget' },
    );
    this.saving = false;
    if (saved) this.back();
  }
}
