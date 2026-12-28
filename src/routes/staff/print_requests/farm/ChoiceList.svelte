<script lang="ts" generics="Value extends string">
  import type { Snippet } from 'svelte';

  type Choice = { value: Value; label: string; disabled?: boolean };
  type Props = {
    label: string;
    choices: Choice[];
    value: Value | undefined;
    detail?: Snippet<[Value]>;
  };

  let { label, choices, value = $bindable(), detail }: Props = $props();

  const name = $props.id();
</script>

<fieldset class="divide-y rounded-md border text-sm">
  <legend class="sr-only">{label}</legend>
  {#each choices as choice (choice.value)}
    <div
      class={[
        'flex min-h-11 items-center gap-3 pr-3 has-checked:bg-primary/5',
        choice.disabled && 'opacity-50',
      ]}
    >
      <label
        class={['flex flex-1 items-center gap-3 py-2.5 pl-3', !choice.disabled && 'cursor-pointer']}
      >
        <input
          type="radio"
          {name}
          class="size-4 accent-primary"
          bind:group={value}
          value={choice.value}
          disabled={choice.disabled}
        />{choice.label}
      </label>
      {@render detail?.(choice.value)}
    </div>
  {/each}
</fieldset>
