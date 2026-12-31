<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import * as Tabs from '$lib/components/ui/tabs';
  import FormField from '$lib/frontend/components/form/FormField.svelte';
  import PriceInput from '$lib/frontend/components/form/PriceInput.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import Modal from '$lib/frontend/components/Modal.svelte';
  import type { ModalProps } from '$lib/frontend/components/utils';
  import { DATE_FORMAT, formatDate } from '$lib/frontend/format';
  import type { BudgetPrint, BudgetView } from '$lib/remotes/dtos/print-farm.dto';
  import { CENTS_PER_DOLLAR, formatCents } from '$lib/utils/billing';
  import { BUDGET_KIND } from '$lib/utils/print-farm';
  import WalletIcon from '@lucide/svelte/icons/wallet';
  import { untrack } from 'svelte';
  import { formatGrams } from '../print_requests/farm/farm-display';
  import PlatePicture from '../print_requests/farm/PlatePicture.svelte';
  import Amount from './Amount.svelte';
  import { BudgetEditor, budgetUse } from './budget-editor.svelte';

  type Props = ModalProps & { staffEmail: string };

  let { staffEmail, onClose }: Props = $props();

  const formId = $props.id();
  const editor = new BudgetEditor(untrack(() => staffEmail));
  const budget = $derived(editor.budget);

  function printDetails({ job }: BudgetPrint) {
    const types = [...new Set(job.filaments.map(({ material }) => material.materialType))];
    const milligrams = job.filaments.reduce(
      (total, { used, milligrams }) => total + (used?.milligrams ?? milligrams),
      0,
    );
    const date = job.endedDate ?? job.startedDate;
    return [types.join(', '), formatGrams(milligrams), date?.toFormat(DATE_FORMAT.MONTH_DAY)]
      .filter(Boolean)
      .join(' · ');
  }

  function changeText({ kind, limitCents }: BudgetView['changes'][number]) {
    if (kind === BUDGET_KIND.RESET) return 'Reset';
    return limitCents === null ? 'No limit' : `Limit ${formatCents(limitCents)}`;
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    void editor.save();
  }
</script>

{#snippet stat(label: string, cents: number | null, empty = '—')}
  <div class="flex-1 px-4 py-3">
    <p class="text-xs text-muted-foreground">{label}</p>
    <p class="text-lg font-semibold">
      {#if cents === null}{empty}{:else}<Amount {cents} />{/if}
    </p>
  </div>
{/snippet}

{#snippet prints(items: BudgetPrint[])}
  <ul class="divide-y">
    {#each items as item (item.job.id)}
      <li class="flex items-center gap-3 py-2.5">
        <PlatePicture url={item.job.pictureUrl} class="size-11" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium">{item.job.plateName}</p>
          <p class="text-xs text-muted-foreground">{printDetails(item)}</p>
        </div>
        {#if item.failedBy}
          <span class="text-xs text-red-700 dark:text-red-300">Failed · {item.failedBy.name}</span>
        {:else if item.reserved}
          <span class="text-xs text-muted-foreground">Queued</span>
        {/if}
        <span class="w-14 text-right tabular-nums">{formatCents(item.cents)}</span>
      </li>
    {/each}
  </ul>
{/snippet}

{#if budget}
  <Modal title={budget.staff.name} icon={WalletIcon} {onClose} class="text-sm">
    <div class="flex divide-x rounded-lg border">
      {@render stat('Left', budget.remainderCents)}
      {@render stat('Used', budgetUse(budget))}
      {@render stat('Limit', budget.limitCents, 'None')}
    </div>
    {#if editor.action}
      <form id={formId} class="mt-5 flex flex-col gap-4" onsubmit={submit}>
        {#if editor.action === BUDGET_KIND.LIMIT}
          <FormField label="Limit">
            <PriceInput
              bind:value={editor.limitCents}
              multiplier={CENTS_PER_DOLLAR}
              disabled={editor.unlimited}
            />
          </FormField>
          <label class="flex w-fit cursor-pointer items-center gap-2"
            ><Checkbox bind:checked={editor.unlimited} />No limit</label
          >
        {/if}
        <FormField label="Note" for="budget-note">
          <TextInput id="budget-note" bind:value={editor.note} />
        </FormField>
        <ul class="flex flex-col gap-2 border-t pt-3">
          <li class="flex justify-between">
            <span>Used after</span><Amount cents={editor.usedAfter} />
          </li>
          <li class="flex justify-between font-medium">
            <span>Left after</span>
            {#if editor.leftAfter === null}—{:else}<Amount cents={editor.leftAfter} />{/if}
          </li>
        </ul>
      </form>
    {:else}
      <Tabs.Root value="prints" class="mt-5">
        <Tabs.List class="w-full">
          <Tabs.Trigger value="prints">Prints</Tabs.Trigger>
          <Tabs.Trigger value="history">History</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="prints" class="min-h-56">
          {@render prints(budget.prints)}
          {#if budget.prints.length === 0}
            <p class="py-8 text-center text-muted-foreground">No prints</p>
          {/if}
          {#if budget.earlierPrints.length > 0}
            <h3 class="mt-3 border-b pb-2 text-xs font-medium text-muted-foreground">
              Before last reset
            </h3>
            <div class="opacity-60">{@render prints(budget.earlierPrints)}</div>
          {/if}
        </Tabs.Content>
        <Tabs.Content value="history" class="min-h-56">
          <ul class="divide-y">
            {#each budget.changes as change (change.id)}
              <li class="flex items-start justify-between gap-3 py-3">
                <div>
                  <p class="font-medium">{changeText(change)}</p>
                  <p class="text-xs text-muted-foreground">
                    {[change.actor.name, change.note].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <span class="text-muted-foreground">{formatDate(change.createdDate)}</span>
              </li>
            {:else}
              <li class="py-8 text-center text-muted-foreground">No changes</li>
            {/each}
          </ul>
        </Tabs.Content>
      </Tabs.Root>
    {/if}
    {#snippet footer()}
      {#if editor.action}
        <Button variant="outline" onclick={() => editor.back()}>Back</Button>
        <Button type="submit" form={formId} disabled={editor.saving}
          >{editor.action === BUDGET_KIND.LIMIT ? editor.limitAction : 'Reset'}</Button
        >
      {:else}
        <Button variant="outline" onclick={() => editor.start(BUDGET_KIND.RESET)}>Reset</Button>
        <Button variant="outline" onclick={() => editor.start(BUDGET_KIND.LIMIT)}
          >{editor.limitAction}</Button
        >
      {/if}
    {/snippet}
  </Modal>
{/if}
