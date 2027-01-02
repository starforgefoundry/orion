<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import OptionSelect from '$lib/frontend/components/form/OptionSelect.svelte';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import QueryState from '$lib/frontend/components/QueryState.svelte';
  import EllipsisVerticalIcon from '@lucide/svelte/icons/ellipsis-vertical';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import LightbulbIcon from '@lucide/svelte/icons/lightbulb';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import TrashIcon from '@lucide/svelte/icons/trash-2';
  import { PrintButtons } from './print-buttons.svelte';

  const controls = new PrintButtons();
  const farm = $derived(controls.farm.current);
</script>

<section class="overflow-hidden rounded-lg border">
  <div class="flex items-center justify-between border-b bg-muted/50 py-1 pr-2 pl-4">
    <h2 class="text-sm font-medium">Print buttons</h2>
    <Button size="sm" variant="outline" disabled={!farm?.online} onclick={() => controls.add()}
      ><PlusIcon />Add button</Button
    >
  </div>
  {#if farm && !farm.online}
    <p class="p-6 text-center text-sm text-muted-foreground">Farm offline</p>
  {:else}
    <QueryState query={controls.buttons} label="print buttons">
      {#snippet children(buttons)}
        <ul class="divide-y text-sm">
          {#each buttons as button (button.id)}
            <li class="flex items-center gap-2 py-2.5 pr-2 pl-4 sm:gap-3">
              <span
                class={[
                  'size-2.5 shrink-0 rounded-full',
                  controls.identifying === button.id && 'animate-ping bg-primary',
                  controls.identifying !== button.id &&
                    (button.live ? 'bg-success' : 'bg-muted-foreground/50'),
                ]}
              ></span>
              <div class="min-w-0 flex-1">
                <p class="truncate font-medium">{button.id}</p>
                <p class="truncate text-xs text-muted-foreground">
                  {button.lastContactDate?.toRelative() ?? 'No contact'}
                </p>
              </div>
              <OptionSelect
                class="w-32"
                options={controls.freePrinters(button)}
                noneLabel="No printer"
                value={button.printer?.id ?? ''}
                onValueChange={(printerId) => controls.bind(button, printerId)}
              />
              <Button
                variant="outline"
                aria-label="Identify {button.id}"
                disabled={!button.live || controls.identifying === button.id}
                onclick={() => controls.identify(button)}
                ><LightbulbIcon /><span class="max-sm:hidden">Identify</span></Button
              >
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <IconButton
                      {...props}
                      icon={EllipsisVerticalIcon}
                      aria-label="Options for {button.id}"
                      size="icon"
                      tooltip={false}
                    />
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                  <DropdownMenu.Item onSelect={() => controls.renew(button)}
                    ><KeyRoundIcon />New token</DropdownMenu.Item
                  >
                  <DropdownMenu.Item variant="destructive" onSelect={() => controls.remove(button)}
                    ><TrashIcon />Remove</DropdownMenu.Item
                  >
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            </li>
          {:else}
            <li class="p-6 text-center text-muted-foreground">No buttons</li>
          {/each}
        </ul>
      {/snippet}
    </QueryState>
  {/if}
</section>
