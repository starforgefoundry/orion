import { command, query } from '$app/server';
import { budgetLimitDto, budgetResetDto } from '$lib/remotes/dtos/print-farm.dto';
import { staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { printBudgetService } from '$lib/server/services/print-budget.service';

export const getPrintBudgets = query(staffOnly(() => printBudgetService.getBudgets()));

export const setPrintBudgetLimit = command(
  budgetLimitDto,
  staffOnly(async (dto) => {
    await printBudgetService.setLimit(dto, verifyAuth().email);
    await getPrintBudgets().refresh();
  }),
);

export const resetPrintBudget = command(
  budgetResetDto,
  staffOnly(async (dto) => {
    await printBudgetService.reset(dto, verifyAuth().email);
    await getPrintBudgets().refresh();
  }),
);
