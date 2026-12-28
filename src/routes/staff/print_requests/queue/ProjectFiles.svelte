<script lang="ts">
  import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
  import IconButton from '$lib/frontend/components/IconButton.svelte';
  import Section from '$lib/frontend/components/Section.svelte';
  import { formatDate } from '$lib/frontend/format';
  import type { ProjectFileView } from '$lib/remotes/dtos/print-farm.dto';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import FileBoxIcon from '@lucide/svelte/icons/file-box';
  import HistoryIcon from '@lucide/svelte/icons/history';
  import MonitorUpIcon from '@lucide/svelte/icons/monitor-up';
  import { orcaSlicerUrl } from './orca-slicer';
  import type { RequestPlates } from './request-plates.svelte';

  let { plates }: { plates: RequestPlates } = $props();

  const details = ({ uploadedBy, uploadedDate }: ProjectFileView) =>
    [uploadedBy?.name, formatDate(uploadedDate)].filter(Boolean).join(' · ');
</script>

{#if plates.files.length > 0}
  <Section title="Project files">
    <ul class="-my-1 divide-y">
      {#each plates.files as { newest, earlier } (newest.printerModel)}
        <li class="flex min-h-12 items-center gap-3 py-2 text-base">
          <FileBoxIcon class="size-5 shrink-0 text-muted-foreground" />
          <div class="min-w-0 flex-1">
            <p class="flex items-center gap-2">
              <span class="truncate">{newest.name}</span>
              <span class="shrink-0 rounded-md bg-muted px-1.5 text-xs font-semibold"
                >v{newest.version}</span
              >
            </p>
            <p class="truncate text-xs text-muted-foreground">
              {newest.printerModel} · {details(newest)}
            </p>
          </div>
          <div class="flex items-center gap-0.5">
            {#if earlier.length > 0}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <IconButton
                      {...props}
                      icon={HistoryIcon}
                      aria-label="Older versions for {newest.printerModel}"
                      tooltip={false}
                    />
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end" class="w-64">
                  {#each earlier as file (file.id)}
                    <DropdownMenu.Item disabled={!file.url}>
                      {#snippet child({ props })}
                        <a {...props} href={file.url}
                          ><DownloadIcon />v{file.version}<span
                            class="ml-auto text-xs text-muted-foreground">{details(file)}</span
                          ></a
                        >
                      {/snippet}
                    </DropdownMenu.Item>
                  {/each}
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            {/if}
            <IconButton
              icon={DownloadIcon}
              aria-label="Download {newest.printerModel} file"
              href={newest.url ?? undefined}
              disabled={!newest.url}
            />
            <IconButton
              icon={MonitorUpIcon}
              aria-label="Open in OrcaSlicer"
              href={newest.url ? orcaSlicerUrl(newest.url) : undefined}
              disabled={!newest.url}
              class="bg-success/15 text-success hover:bg-success/25 hover:text-success dark:hover:bg-success/25"
            />
          </div>
        </li>
      {/each}
    </ul>
  </Section>
{/if}
