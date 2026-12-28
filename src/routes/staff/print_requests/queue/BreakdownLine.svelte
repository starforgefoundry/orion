<script lang="ts">
  let { name, amount, detail }: { name: string; amount: string; detail?: string } = $props();
</script>

<li class="flex min-h-5 items-start justify-between gap-4">
  <div>
    {name}
    {#if detail}<p class="text-xs text-muted-foreground">{detail}</p>{/if}
  </div>
  <span class="tabular-nums">{amount}</span>
</li>
