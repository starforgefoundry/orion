<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Table from '$lib/components/ui/table';
  import Section from '$lib/frontend/components/Section.svelte';
  import { formatDate, formatIsoDate } from '$lib/frontend/format';
  import { memberHref } from '$lib/frontend/member-display';
  import type { DayPass, Member } from '$lib/server/db/schema';
  import type { MemberDetail } from './member-detail.svelte';

  type Props = {
    guestPasses: { dayPass: DayPass; guest: Member }[];
    manager: MemberDetail;
  };

  let { guestPasses, manager }: Props = $props();
</script>

<Section title="Guest Passes" class="overflow-hidden [&>div]:p-0">
  <Table.Root>
    <Table.Header class="bg-muted/50">
      <Table.Row>
        <Table.Head>Guest</Table.Head>
        <Table.Head class="hidden sm:table-cell">Issued</Table.Head>
        <Table.Head>Used</Table.Head>
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each guestPasses as { dayPass, guest } (dayPass.id)}
        <Table.Row>
          <Table.Cell>
            <a href={memberHref(guest.id)} class="font-medium hover:underline">{guest.name}</a>
            <div class="text-xs text-muted-foreground">{guest.email}</div>
          </Table.Cell>
          <Table.Cell class="hidden sm:table-cell">{formatDate(dayPass.purchasedDate)}</Table.Cell>
          <Table.Cell>
            {#if dayPass.usedDate}
              {formatIsoDate(dayPass.usedDate)}
            {:else}
              <div class="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onclick={() => manager.resendGuestPass(dayPass.id)}
                >
                  Resend
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  class="text-destructive hover:text-destructive"
                  onclick={() => manager.cancelGuestPass(dayPass.id, guest.name)}
                >
                  Cancel
                </Button>
              </div>
            {/if}
          </Table.Cell>
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
</Section>
