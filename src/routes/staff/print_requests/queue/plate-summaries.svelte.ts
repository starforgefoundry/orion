import type { PrintRequestDto } from '$lib/remotes/dtos/print-request.dto';
import type { RequestPlateSummary } from '$lib/remotes/dtos/print-farm.dto';
import { getFarmSettings } from '$lib/remotes/endpoints/farm-settings.remote';
import { getRequestPlateSummaries } from '$lib/remotes/endpoints/print-queue.remote';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { areAllDone } from './request-plates.svelte';

/** The plates of the requests on the board or in the list. Empty while the farm is off. */
export class PlateSummaries {
  private known: Record<string, RequestPlateSummary> = {};
  readonly enabled = $derived(getFarmSettings().current?.enabled ?? false);

  private readonly query = $derived.by(() => {
    const ids = this.getRequestIds();
    return this.enabled && ids.length > 0 ? getRequestPlateSummaries(ids) : undefined;
  });

  /** The last reply stays while a new list of requests loads. */
  private readonly summaries = $derived.by(() => (this.known = this.query?.current ?? this.known));

  constructor(private readonly getRequestIds: () => string[]) {}

  of(requestId: string): RequestPlateSummary | undefined {
    return this.summaries[requestId];
  }

  needsCheck({ id, status }: Pick<PrintRequestDto, 'id' | 'status'>) {
    const statuses = this.of(id)?.statuses.map((group) => group.status) ?? [];
    return status === PRINT_REQUEST_STATUS.PRINTING && areAllDone(statuses);
  }

  async refresh() {
    await this.query?.refresh();
  }
}
