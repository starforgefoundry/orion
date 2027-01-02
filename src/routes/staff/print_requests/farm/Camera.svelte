<script lang="ts">
  import { Spinner } from '$lib/components/ui/spinner';
  import { cn } from '$lib/frontend/cn';
  import type { PrinterView } from '$lib/remotes/dtos/print-farm.dto';
  import { untrack } from 'svelte';
  import { CameraStream } from './camera-stream.svelte';
  import { isConnected } from './farm.svelte';
  import { mseStream } from './mse-player';

  let { printer, class: className }: { printer: PrinterView; class?: string } = $props();

  const stream = new CameraStream(untrack(() => printer.id));
  const connected = $derived(isConnected(printer));

  $effect(() => {
    if (connected) return untrack(() => stream.watch());
  });
</script>

<div
  class={cn('grid aspect-video w-full place-items-center bg-black text-sm text-white', className)}
>
  {#if !connected || stream.failed}
    No signal
  {:else if !stream.ticket}
    <Spinner class="size-6" />
  {:else if stream.ticket.kind === 'mjpeg'}
    <img
      class="size-full object-contain"
      src={stream.ticket.url}
      alt="Camera of {printer.name}"
      onerror={() => stream.fail()}
    />
  {:else}
    <video
      class="size-full object-contain"
      autoplay
      muted
      playsinline
      aria-label="Camera of {printer.name}"
      {@attach mseStream(stream.ticket.url, () => stream.fail())}
    ></video>
  {/if}
</div>
