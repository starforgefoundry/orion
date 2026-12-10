<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import { Switch } from '$lib/components/ui/switch';
  import Section from '$lib/frontend/components/Section.svelte';
  import { WEEKDAY_NAMES, type WeeklyHours } from '$lib/utils/hours';
  import { untrack } from 'svelte';
  import PeriodsEditor from './PeriodsEditor.svelte';
  import { WeeklyHoursEditor } from './weekly-hours-editor.svelte';

  interface Props {
    initial: WeeklyHours;
  }

  let { initial }: Props = $props();

  const editor = untrack(() => new WeeklyHoursEditor(initial));
</script>

<Section title="Regular Hours">
  {#snippet actions()}
    {#if editor.isDirty}
      <Button variant="ghost" size="sm" onclick={() => editor.reset()}>Discard</Button>
    {/if}
    <Button
      size="sm"
      disabled={!editor.isDirty || !editor.isValid || editor.saving}
      onclick={() => editor.save()}
    >
      Save
    </Button>
  {/snippet}
  <div class="flex flex-col divide-y">
    {#each editor.weekdays as day (day)}
      <div class="flex flex-wrap items-start gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0">
        <label class="flex w-36 items-center gap-2 pt-1.5 text-sm font-medium">
          <Switch
            checked={editor.isOpen(day)}
            onCheckedChange={(open) => editor.setOpen(day, open)}
          />
          {WEEKDAY_NAMES[day]}
        </label>
        {#if editor.isOpen(day)}
          <PeriodsEditor
            periods={editor.periods(day)}
            label={WEEKDAY_NAMES[day]}
            onAdd={() => editor.addPeriod(day)}
            onRemove={(index) => editor.removePeriod(day, index)}
          />
        {:else}
          <span class="pt-1.5 text-sm text-muted-foreground">Closed</span>
        {/if}
      </div>
    {/each}
  </div>
</Section>
