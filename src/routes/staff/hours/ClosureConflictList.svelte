<script lang="ts">
  import CarIcon from '@lucide/svelte/icons/car';
  import GraduationCapIcon from '@lucide/svelte/icons/graduation-cap';
  import UserRoundIcon from '@lucide/svelte/icons/user-round';
  import type { Component } from 'svelte';
  import type { ClosureConflicts, ContactPerson } from '$lib/remotes/dtos/hours.dto';

  interface Props {
    conflicts: ClosureConflicts;
    showShifts?: boolean;
  }

  let { conflicts, showShifts = true }: Props = $props();
</script>

{#snippet contact(person: ContactPerson)}
  <span class="text-muted-foreground">
    <a class="hover:underline" href="tel:{person.phone}">{person.phone}</a>
    ·
    <a class="hover:underline" href="mailto:{person.email}">{person.email}</a>
  </span>
{/snippet}

{#snippet heading(title: string, count: number, Icon: Component)}
  <h4 class="flex items-center gap-2 text-sm font-medium">
    <Icon class="size-4 text-muted-foreground" />
    {title}
    <span class="text-muted-foreground">({count})</span>
  </h4>
{/snippet}

<div class="flex flex-col gap-4">
  {#if conflicts.carBay.length > 0}
    <section class="flex flex-col gap-2">
      {@render heading('Car bay bookings', conflicts.carBay.length, CarIcon)}
      <ul class="flex flex-col divide-y rounded-md border text-sm">
        {#each conflicts.carBay as booking (booking.id)}
          <li class="flex flex-col gap-0.5 px-3 py-2">
            <span class="flex justify-between gap-2">
              <span class="font-medium">{booking.name}</span>
              <span class="text-muted-foreground">{booking.tier}</span>
            </span>
            <span>{booking.when}</span>
            {@render contact(booking)}
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if conflicts.classes.length > 0}
    <section class="flex flex-col gap-2">
      {@render heading('Classes', conflicts.classes.length, GraduationCapIcon)}
      <ul class="flex flex-col divide-y rounded-md border text-sm">
        {#each conflicts.classes as session (session.id)}
          <li class="flex flex-col gap-1 px-3 py-2">
            <span class="flex justify-between gap-2">
              <span class="font-medium">{session.name}</span>
              <span class="text-muted-foreground">{session.when}</span>
            </span>
            <ul class="flex flex-col gap-1 border-l-2 pl-3">
              {#each session.attendees as attendee (attendee.email)}
                <li class="flex flex-col">
                  <span>
                    {attendee.name}{attendee.quantity > 1 ? ` (x${attendee.quantity})` : ''}
                  </span>
                  {@render contact(attendee)}
                </li>
              {/each}
            </ul>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if showShifts && conflicts.shifts.length > 0}
    <section class="flex flex-col gap-2">
      {@render heading('Staff shifts', conflicts.shifts.length, UserRoundIcon)}
      <ul class="flex flex-col divide-y rounded-md border text-sm">
        {#each conflicts.shifts as shift (shift.id)}
          <li class="flex justify-between gap-2 px-3 py-2">
            <span class="font-medium">{shift.staffName}</span>
            <span class="text-muted-foreground">{shift.when}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>
