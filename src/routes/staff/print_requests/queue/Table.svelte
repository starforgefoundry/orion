<script lang="ts">
  import { formatCents } from '$lib/utils/billing';
  import * as Table from '$lib/components/ui/table';
  import Pagination from '$lib/frontend/components/Pagination.svelte';
  import StatusIndicator from './StatusIndicator.svelte';
  import TextInput from '$lib/frontend/components/form/TextInput.svelte';
  import { DebouncedSearch } from '$lib/frontend/debounced-search.svelte';
  import { pollQuery } from '$lib/frontend/poll-query.svelte';
  import { searchPrintRequests } from '$lib/remotes/endpoints/print-request.remote';
  import SearchIcon from '@lucide/svelte/icons/search';
  import { CHECK_PARTS } from '../farm/farm-display';
  import { openRequest } from './open-request';
  import { paymentStatusDisplay } from '$lib/frontend/payment-status';
  import { PlateSummaries } from './plate-summaries.svelte';
  import PlateStatuses from './PlateStatuses.svelte';
  import { REQUEST_STATUS_DISPLAY } from './utils';

  let page = $state(1);
  const search = new DebouncedSearch(() => (page = 1));
  let printsRequest = $derived(searchPrintRequests({ query: search.query, page }));

  let prints = $derived(printsRequest.current?.data || []);
  let pagination = $derived(printsRequest.current?.pagination);

  const plates = new PlateSummaries(() => prints.map((print) => print.id));

  pollQuery(() => printsRequest);
  pollQuery(() => plates);

  function handleRowKeydown(event: KeyboardEvent, requestId: string) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openRequest(requestId);
  }
</script>

<TextInput
  icon={SearchIcon}
  placeholder="Search print requests"
  class="mb-3 sm:max-w-xs"
  bind:value={search.term}
  onkeydown={(e) => e.key === 'Enter' && search.commit()}
/>

<div class="overflow-hidden rounded-lg border">
  <Table.Root>
    <Table.Header class="bg-muted/50">
      <Table.Row>
        <Table.Head>Request</Table.Head>
        <Table.Head class="hidden md:table-cell">Customer</Table.Head>
        <Table.Head>Status</Table.Head>
        {#if plates.enabled}
          <Table.Head class="hidden lg:table-cell">Plates</Table.Head>
        {/if}
        <Table.Head class="hidden sm:table-cell">Payment</Table.Head>
        <Table.Head class="text-right">Price</Table.Head>
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each prints as print (print.id)}
        {@const summary = plates.of(print.id)}
        <Table.Row
          class="cursor-pointer"
          tabindex={0}
          onclick={() => openRequest(print.id)}
          onkeydown={(e) => handleRowKeydown(e, print.id)}
        >
          <Table.Cell class="max-w-48">
            <div class="truncate font-medium">{print.projectName}</div>
            <div class="truncate text-xs text-muted-foreground md:hidden">
              {print.customerName}
            </div>
            {#if summary}<div class="mt-2 lg:hidden"><PlateStatuses {summary} /></div>{/if}
          </Table.Cell>
          <Table.Cell class="hidden max-w-48 truncate md:table-cell"
            >{print.customerName}</Table.Cell
          >
          <Table.Cell>
            <StatusIndicator
              display={plates.needsCheck(print)
                ? CHECK_PARTS
                : REQUEST_STATUS_DISPLAY[print.status]}
            />
          </Table.Cell>
          {#if plates.enabled}
            <Table.Cell class="hidden lg:table-cell">
              {#if summary}<PlateStatuses {summary} />{:else}<span class="text-muted-foreground"
                  >—</span
                >{/if}
            </Table.Cell>
          {/if}
          <Table.Cell class="hidden sm:table-cell">
            {#if print.payment}
              <StatusIndicator display={paymentStatusDisplay(print.payment)} />
            {:else}
              <span class="text-muted-foreground">—</span>
            {/if}
          </Table.Cell>
          <Table.Cell class="text-right tabular-nums">
            {#if print.payment?.total}
              {formatCents(print.payment.total)}
            {:else}
              <span class="text-muted-foreground">—</span>
            {/if}
          </Table.Cell>
        </Table.Row>
      {:else}
        <Table.Row>
          <Table.Cell
            colspan={plates.enabled ? 6 : 5}
            class="h-20 text-center text-muted-foreground"
          >
            No print requests found.
          </Table.Cell>
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
</div>

{#if pagination}
  <Pagination
    currentPage={pagination.page}
    totalPages={pagination.totalPages}
    onPageChange={(newPage) => (page = newPage)}
  />
{/if}
