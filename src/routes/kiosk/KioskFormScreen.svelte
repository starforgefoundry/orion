<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { cn } from '$lib/frontend/cn';
  import type { Snippet } from 'svelte';
  import type { KioskSession } from './kiosk-session.svelte';

  interface Props {
    kiosk: KioskSession;
    title: string;
    description: string;
    class?: string;
    children: Snippet;
  }

  let { kiosk, title, description, class: className, children }: Props = $props();
</script>

<div class="h-full overflow-y-auto" onpointerdown={() => kiosk.keepFormOpen()} role="presentation">
  <div class={cn('mx-auto flex max-w-3xl flex-col gap-6 p-8', className)}>
    <header class="flex items-start justify-between gap-6">
      <div>
        <h1 class="text-4xl font-semibold">{title}</h1>
        <p class="mt-2 text-xl text-muted-foreground">{description}</p>
      </div>
      <Button variant="outline" class="h-14 px-8 text-lg" onclick={() => kiosk.reset()}>
        Cancel
      </Button>
    </header>

    {@render children()}
  </div>
</div>
