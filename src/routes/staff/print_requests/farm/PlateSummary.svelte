<script lang="ts">
  import type { FarmJobView } from '$lib/remotes/dtos/print-farm.dto';
  import { materialLabel } from '$lib/utils/print-materials';
  import { formatDuration, PLATE_DISPLAY, printerText } from './farm-display';
  import PlatePicture from './PlatePicture.svelte';
  import StatusMark from './StatusMark.svelte';

  let { job }: { job: FarmJobView } = $props();

  const owner = $derived(
    job.owner.kind === 'request' ? job.owner.projectName : job.owner.staff.name,
  );
</script>

<div class="flex items-center gap-3 text-sm">
  <PlatePicture url={job.pictureUrl} class="size-20" />
  <div class="min-w-0 flex-1">
    <div class="flex items-center justify-between gap-2">
      <strong class="truncate">{job.plateName}</strong>
      <StatusMark display={PLATE_DISPLAY[job.status]} />
    </div>
    <p class="truncate">{owner} · {printerText(job)}</p>
    <p class="text-xs text-muted-foreground">
      {job.filaments.map(({ material }) => materialLabel(material)).join(', ')} · {formatDuration(
        job.plannedSeconds,
      )}
    </p>
  </div>
</div>
