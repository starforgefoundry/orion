<script lang="ts">
  import * as Table from '$lib/components/ui/table';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import { modalManager } from '$lib/frontend/modal-manager.svelte';
  import { getPrintBudgets } from '$lib/remotes/endpoints/print-budget.remote';
  import Amount from './Amount.svelte';
  import { budgetUse } from './budget-editor.svelte';
  import BudgetDialog from './BudgetDialog.svelte';
</script>

<QueryState query={getPrintBudgets()} label="budgets">
  {#snippet children(budgets)}
    <div class="overflow-hidden rounded-lg border">
      <Table.Root
        class="[&_td]:py-3 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4"
      >
        <Table.Header class="bg-muted/50">
          <Table.Row>
            <Table.Head>Staff</Table.Head>
            <Table.Head class="text-right max-sm:hidden">Used</Table.Head>
            <Table.Head class="text-right">Limit</Table.Head>
            <Table.Head class="text-right">Left</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each budgets as budget (budget.staff.email)}
            {@const { staff, limitCents, remainderCents } = budget}
            <Table.Row class="relative">
              <Table.Cell class="font-medium">
                <button
                  type="button"
                  class="cursor-pointer after:absolute after:inset-0"
                  onclick={() => modalManager.show(BudgetDialog, { staffEmail: staff.email })}
                  >{staff.name}</button
                >
              </Table.Cell>
              <Table.Cell class="text-right max-sm:hidden"
                ><Amount cents={budgetUse(budget)} /></Table.Cell
              >
              <Table.Cell class="text-right">
                {#if limitCents === null}<span class="text-muted-foreground">No limit</span
                  >{:else}<Amount cents={limitCents} />{/if}
              </Table.Cell>
              <Table.Cell class="text-right font-medium">
                {#if remainderCents === null}—{:else}<Amount cents={remainderCents} />{/if}
              </Table.Cell>
            </Table.Row>
          {:else}
            <Table.Row>
              <Table.Cell colspan={4} class="h-24 text-center text-muted-foreground"
                >No staff</Table.Cell
              >
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  {/snippet}
</QueryState>
