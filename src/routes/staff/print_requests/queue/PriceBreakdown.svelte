<script lang="ts">
  import { cleanPriceText, priceFromText } from '$lib/frontend/price-text';
  import type { RequestBill } from '$lib/remotes/dtos/print-farm.dto';
  import { CENTS_PER_DOLLAR, centsToDollars, formatCents } from '$lib/utils/billing';
  import { ADDITIONAL_FEES_LINE_ITEM } from '$lib/utils/print-pricing';
  import PencilIcon from '@lucide/svelte/icons/pencil';
  import { tick } from 'svelte';
  import Breakdown from './Breakdown.svelte';
  import BreakdownLine from './BreakdownLine.svelte';

  type Props = {
    bill: RequestBill;
    editable: boolean;
    saveFee: (cents: number) => Promise<unknown>;
  };

  let { bill, editable, saveFee }: Props = $props();

  let feeText = $state<string>();
  let feeButton = $state<HTMLElement>();

  function edit() {
    feeText = centsToDollars(bill.additionalFeeCents);
  }

  function save() {
    if (feeText === undefined) return;
    const cents = priceFromText(feeText, CENTS_PER_DOLLAR);
    feeText = undefined;
    if (cents !== bill.additionalFeeCents) void saveFee(cents);
  }

  async function finish(change: () => void) {
    change();
    await tick();
    feeButton?.focus();
  }

  function escape(event: KeyboardEvent) {
    if (feeText === undefined) return;
    event.preventDefault();
    void finish(() => (feeText = undefined));
  }
</script>

<Breakdown label="Price" total={bill.totalCents} onEscape={escape}>
  {#each bill.lines as item, index (index)}
    <BreakdownLine
      name={item.name}
      amount={formatCents(item.quantity * item.unitAmount)}
      detail={item.quantity > 1
        ? `${item.quantity} × ${formatCents(item.unitAmount)}`
        : item.description}
    />
  {/each}
  {#each bill.discounts as discount (discount.name)}
    <BreakdownLine name={discount.name} amount="−{formatCents(discount.amount)}" />
  {/each}
  {#if feeText !== undefined}
    <li>
      <label class="flex min-h-5 cursor-text items-center justify-between gap-4">
        {ADDITIONAL_FEES_LINE_ITEM}
        <span class="flex tabular-nums"
          >$<!-- svelte-ignore a11y_autofocus -->
          <input
            autofocus
            inputmode="decimal"
            class="border-0 bg-transparent p-0 text-right text-base leading-5 shadow-[0_1px_var(--primary)] outline-none sm:text-sm"
            style:width="{Math.max(feeText.length, 1)}ch"
            value={feeText}
            onfocus={(event) => event.currentTarget.select()}
            oninput={(event) =>
              (feeText = event.currentTarget.value = cleanPriceText(event.currentTarget.value))}
            onblur={save}
            onkeydown={(event) => event.key === 'Enter' && finish(save)}
          /></span
        >
      </label>
    </li>
  {:else if editable}
    <li>
      <button
        bind:this={feeButton}
        type="button"
        class="-mx-2 -my-1 flex w-[calc(100%+1rem)] cursor-text items-center gap-1.5 rounded-sm px-2 py-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        onclick={edit}
        >{ADDITIONAL_FEES_LINE_ITEM}<PencilIcon class="size-3 text-muted-foreground" /><span
          class="ml-auto tabular-nums">{formatCents(bill.additionalFeeCents)}</span
        ></button
      >
    </li>
  {:else if bill.additionalFeeCents}
    <BreakdownLine name={ADDITIONAL_FEES_LINE_ITEM} amount={formatCents(bill.additionalFeeCents)} />
  {/if}
</Breakdown>
