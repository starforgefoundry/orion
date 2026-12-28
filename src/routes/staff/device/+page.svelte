<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import { formatDateTime } from '$lib/frontend/format';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CircleXIcon from '@lucide/svelte/icons/circle-x';
  import LaptopIcon from '@lucide/svelte/icons/laptop';
  import { PinInput } from 'bits-ui';
  import { CODE_LENGTH, DeviceApproval } from './device-approval.svelte';

  const GROUP_LENGTH = CODE_LENGTH / 2;
  const LETTERS = '^[a-zA-Z]+$';

  const approval = new DeviceApproval();
</script>

<svelte:head><title>OrcaSlicer sign-in | Orion</title></svelte:head>

<Card.Root size="sm" class="mx-auto mt-10 w-full max-w-sm">
  <Card.Header><h1 class="font-semibold">OrcaSlicer sign-in</h1></Card.Header>
  <Card.Content class="flex flex-col gap-5">
    {#if approval.approved !== undefined}
      <div class="flex flex-col items-center gap-3 py-4 text-center">
        {#if approval.approved}
          <CircleCheckIcon class="size-10 text-success" />
        {:else}
          <CircleXIcon class="size-10 text-destructive" />
        {/if}
        <p class="font-medium">{approval.approved ? 'Approved' : 'Denied'}</p>
        <p class="text-sm text-muted-foreground">{approval.device?.deviceName}</p>
      </div>
    {:else if approval.device}
      <div class="flex items-center gap-3 rounded-lg border p-3">
        <span class="grid size-10 shrink-0 place-items-center rounded-md bg-muted"
          ><LaptopIcon class="size-5" /></span
        >
        <div class="min-w-0">
          <p class="font-medium break-words">{approval.device.deviceName}</p>
          <p class="text-sm text-muted-foreground">
            {formatDateTime(approval.device.createdDate)}
          </p>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="lg"
          disabled={approval.busy}
          onclick={() => approval.answer(false)}>Deny</Button
        >
        <Button size="lg" disabled={approval.busy} onclick={() => approval.answer(true)}
          >Approve</Button
        >
      </div>
    {:else}
      <div class="flex flex-col gap-2">
        <label for="device-code" class="text-sm font-medium">Code</label>
        <PinInput.Root
          inputId="device-code"
          autofocus
          maxlength={CODE_LENGTH}
          inputmode="text"
          pattern={LETTERS}
          pasteTransformer={(text) => text.replace(/[^a-z]/gi, '')}
          disabled={approval.busy}
          bind:value={approval.code}
          onValueChange={(code) => code.length === CODE_LENGTH && approval.find()}
          class="flex items-center justify-between"
        >
          {#snippet children({ cells })}
            {#each cells as cell, index (index)}
              {#if index === GROUP_LENGTH}<span class="text-muted-foreground">-</span>{/if}
              <PinInput.Cell
                {cell}
                class="grid h-11 w-9 place-items-center rounded-md border font-mono text-lg font-semibold uppercase data-active:border-ring data-active:ring-3 data-active:ring-ring/50"
                >{cell.char}</PinInput.Cell
              >
            {/each}
          {/snippet}
        </PinInput.Root>
        <p class="min-h-5 text-sm text-destructive" role="alert">{approval.error}</p>
      </div>
    {/if}
  </Card.Content>
</Card.Root>
