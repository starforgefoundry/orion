import type { BudgetView } from '$lib/remotes/dtos/print-farm.dto';
import {
  getPrintBudgets,
  resetPrintBudget,
  setPrintBudgetLimit,
} from '$lib/remotes/endpoints/print-budget.remote';
import { BUDGET_KIND } from '$lib/utils/print-farm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BudgetEditor } from './budget-editor.svelte';

vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('$lib/remotes/endpoints/print-budget.remote', () => ({
  getPrintBudgets: vi.fn(),
  resetPrintBudget: vi.fn(),
  setPrintBudgetLimit: vi.fn(),
}));

const STAFF = { email: 'staff@example.com', name: 'Dev User' };
const BUDGET = { staff: STAFF, limitCents: 2500, usedCents: 600, reservedCents: 400 } as BudgetView;

describe(BudgetEditor.name, () => {
  beforeEach(() => {
    vi.mocked(getPrintBudgets).mockReturnValue({ current: [BUDGET] } as never);
  });

  function start(action: 'limit' | 'reset') {
    const editor = new BudgetEditor(STAFF.email);
    editor.start(action);
    return editor;
  }

  it('shows the money after a new limit', () => {
    const editor = start(BUDGET_KIND.LIMIT);
    editor.limitCents = 3000;
    expect(editor.usedAfter).toBe(1000);
    expect(editor.leftAfter).toBe(2000);

    editor.unlimited = true;
    expect(editor.leftAfter).toBeNull();
  });

  it('keeps the open prints after a reset', () => {
    const editor = start(BUDGET_KIND.RESET);

    expect(editor.usedAfter).toBe(400);
    expect(editor.leftAfter).toBe(2100);
  });

  it('removes the limit', async () => {
    const editor = start(BUDGET_KIND.LIMIT);
    editor.unlimited = true;
    editor.note = 'Class';

    await editor.save();

    expect(setPrintBudgetLimit).toHaveBeenCalledWith({
      staffEmail: STAFF.email,
      limitCents: null,
      note: 'Class',
    });
    expect(editor.action).toBeUndefined();
  });

  it('stays open when the server refuses the change', async () => {
    vi.mocked(resetPrintBudget).mockRejectedValue(new Error('offline') as never);
    const editor = start(BUDGET_KIND.RESET);

    await editor.save();

    expect(editor.action).toBe(BUDGET_KIND.RESET);
  });
});
