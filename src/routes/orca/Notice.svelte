<script lang="ts">
  import { Button } from '$lib/components/ui/button';

  let { text, onclose }: { text: string; onclose?: () => void } = $props();
</script>

<div class="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
  <p class="text-sm font-semibold">{text}</p>
  {#if onclose}<Button variant="outline" onclick={onclose}>Close</Button>{/if}
</div>
