<script lang="ts">
  import * as Item from '$lib/components/ui/item';
  import { cn } from '$lib/frontend/cn';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import { formatDate } from '$lib/frontend/format';
  import { paymentStatusDisplay } from '$lib/frontend/payment-status';
  import type { RequestBill } from '$lib/remotes/dtos/print-farm.dto';
  import { formatCents } from '$lib/utils/billing';
  import { materialLabel } from '$lib/utils/print-materials';
  import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
  import LinkIcon from '@lucide/svelte/icons/link';
  import TagIcon from '@lucide/svelte/icons/tag';
  import UserPenIcon from '@lucide/svelte/icons/user-pen';
  import { plateCount } from '../farm/farm-display';
  import FilamentBreakdown from './FilamentBreakdown.svelte';
  import PriceBreakdown from './PriceBreakdown.svelte';
  import StatusIndicator from './StatusIndicator.svelte';
  import type { PrintRequestDetail, RequestDetail } from './request-detail.svelte';

  const FACT_CLASS = 'flex-nowrap rounded-none border-0 border-border py-1.5 pr-1.5 pl-3';
  const MAX_NAMES = 2;

  type Props = { detail: RequestDetail; request: PrintRequestDetail };

  let { detail, request }: Props = $props();

  const plates = $derived(detail.plates);
  const materials = $derived.by(() => {
    const used = plates.plates.flatMap(({ filaments }) =>
      filaments.map(({ material }) => material),
    );
    if (used.length === 0) return [request.material];
    return [...new Map(used.map((material) => [material.id, material])).values()];
  });
  const materialNames = $derived(
    materials.length > MAX_NAMES
      ? `${materials.length} filaments`
      : materials.map(materialLabel).join(', '),
  );
  const swatch = $derived.by(() => {
    const share = 100 / materials.length;
    const parts = materials.map(
      ({ colorHex }, index) => `${colorHex} ${index * share}% ${(index + 1) * share}%`,
    );
    return `linear-gradient(90deg, ${parts.join(', ')})`;
  });
</script>

{#snippet price(bill: RequestBill)}
  <PriceBreakdown {bill} editable={detail.canSendBill} saveFee={(cents) => plates.saveFee(cents)} />
{/snippet}

<Item.Group class="grid gap-0 rounded-lg border has-data-[size=xs]:gap-0 sm:grid-cols-2">
  <Item.Root size="xs" class={cn(FACT_CLASS, 'border-b sm:col-span-2')}>
    <Item.Content class="min-w-0 gap-0">
      <Item.Title class="max-w-full truncate">{request.customerName}</Item.Title>
      <Item.Description class="truncate text-xs [&>a]:no-underline">
        <a href={`mailto:${request.email}`} class="text-primary hover:underline">
          {request.email}
        </a>
        {#if request.organization}· {request.organization.name}{/if}
      </Item.Description>
    </Item.Content>
    <Item.Actions class="flex-col items-end gap-0 text-right">
      <span class="text-sm">{formatDate(request.submissionDate)}</span>
      <span class="text-xs text-muted-foreground">{request.submissionDate.toRelative()}</span>
    </Item.Actions>
    <Item.Actions>
      <IconButton
        icon={UserPenIcon}
        aria-label="Edit customer"
        onclick={() => detail.editCustomer()}
      />
    </Item.Actions>
  </Item.Root>

  <Item.Root size="xs" class={cn(FACT_CLASS, 'border-b sm:border-r sm:border-b-0')}>
    <span class="size-5 shrink-0 rounded-full border" style:background={swatch}></span>
    <Item.Content class="min-w-0 gap-0">
      <Item.Title class="max-w-full truncate">{materialNames}</Item.Title>
      {#if plates.exist && plates.data}
        <div class="text-xs leading-normal text-muted-foreground">
          Filament cost <FilamentBreakdown cost={plates.data.filamentCost} /> · {plateCount(
            plates.plates.length,
          )}
        </div>
      {:else if request.materialCost && request.materialCost >= 0}
        <Item.Description class="text-xs">
          {formatCents(request.materialCost)} material · {request.buildplateCount}
          {request.buildplateCount === 1 ? 'plate' : 'plates'}
        </Item.Description>
      {/if}
    </Item.Content>
  </Item.Root>

  <Item.Root size="xs" class={FACT_CLASS}>
    <Item.Content class="min-w-0 gap-0">
      {#if plates.data?.bill && !request.payment}
        <Item.Title class="overflow-visible">
          {@render price(plates.data.bill)}
        </Item.Title>
        <Item.Description class="text-xs">{detail.billingType} not sent</Item.Description>
      {:else if request.payment}
        <Item.Title class="overflow-visible">
          {#if plates.data?.bill}{@render price(plates.data.bill)}{:else}
            <span class="tabular-nums">{formatCents(request.payment.total)}</span>
          {/if}
          <StatusIndicator display={paymentStatusDisplay(request.payment)} />
        </Item.Title>
        <Item.Description class="truncate text-xs [&>a]:no-underline">
          {detail.billingType} issued {formatDate(request.payment.issuedDate)}
          {#if request.billingCode}· <span class="font-mono">{request.billingCode}</span>{/if}
        </Item.Description>
      {:else}
        <Item.Title class="text-muted-foreground"
          >No {detail.billingType.toLowerCase()} yet</Item.Title
        >
        {#if request.billingCode}
          <Item.Description class="font-mono text-xs">{request.billingCode}</Item.Description>
        {/if}
      {/if}
    </Item.Content>
    <Item.Actions class="gap-0.5">
      {#if detail.canEditPayment || detail.canSendBill}
        <IconButton
          icon={TagIcon}
          aria-label="Edit group code"
          onclick={() => detail.editDiscountCode()}
        />
      {/if}
      <IconButton
        icon={LinkIcon}
        aria-label="Open customer status page"
        href={detail.statusPageUrl}
        target="_blank"
      />
      {#if detail.squareInvoiceUrl}
        <IconButton
          icon={ExternalLinkIcon}
          aria-label="View invoice in Square"
          href={detail.squareInvoiceUrl}
          target="_blank"
        />
      {/if}
    </Item.Actions>
  </Item.Root>
</Item.Group>

{#if request.specialRequests}
  <p class="rounded-lg bg-muted/60 px-3 py-2 text-sm whitespace-pre-line">
    {request.specialRequests}
  </p>
{/if}
