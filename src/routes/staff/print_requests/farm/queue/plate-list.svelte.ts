import { pollQuery } from '$lib/frontend/poll-query.svelte';
import type {
  FarmJobView,
  PlateQueue,
  PrintHistory,
  PrinterView,
} from '$lib/remotes/dtos/print-farm.dto';
import { getPlateQueue, getPrintHistory, moveJob } from '$lib/remotes/endpoints/print-queue.remote';
import type { EnumValue } from '$lib/utils/enum';
import { materialLabel } from '$lib/utils/print-materials';
import type { DateTime } from 'luxon';
import { farmCommands } from '../farm-commands.svelte';
import { anyPrinter, PLATE_DISPLAY, printerText } from '../farm-display';
import type { Farm } from '../farm.svelte';
import { QueueDrag } from './queue-drag.svelte';

export const PLATE_FILTER = {
  ALL: 'all',
  ACTIVE: 'active',
  QUEUED: 'queued',
  HELD: 'held',
  HISTORY: 'history',
} as const;
export type PlateFilter = EnumValue<typeof PLATE_FILTER>;

type HistoryRow = PrintHistory['rows'][number];

const endOf = (row: HistoryRow) => (row.kind === 'job' ? row.job.endedDate! : row.print.endedDate);

function ownerText({ owner }: FarmJobView) {
  return owner.kind === 'request'
    ? `${owner.projectName} ${owner.customerName}`
    : `${owner.staff.name} Personal`;
}

/** The queue after a move, which the page shows before the server replies. */
export function moveInQueue(queue: PlateQueue, jobId: string, afterJobId: string | null) {
  const moved = queue.queued.find((job) => job.id === jobId);
  if (!moved) return queue;
  const others = queue.queued.filter((job) => job.id !== jobId);
  const place = others.findIndex((job) => job.id === afterJobId) + 1;
  return { ...queue, queued: others.toSpliced(place, 0, moved) };
}

/** The rows of the Plate Queue tab: the open plates in their groups, and the history in pages. */
export class PlateList {
  filter = $state<PlateFilter>(PLATE_FILTER.ALL);
  search = $state('');
  /** The end of each loaded history page. The pages of a different printer have different ends. */
  private loaded = $state.raw<{ printerId?: string; pageEnds: DateTime[] }>({ pageEnds: [] });
  readonly drag: QueueDrag;

  constructor(
    private readonly farm: Farm,
    private readonly getPrinterFilter: () => string | null,
  ) {
    this.drag = new QueueDrag(
      () => this.farm.queued.map((job) => job.id),
      () => this.queued.map((job) => job.id),
      (jobId, afterJobId) => this.move(jobId, afterJobId),
    );
    pollQuery(() => ({ refresh: () => this.refreshHistory() }));
  }

  /** A printer, "Any P1S" for the plates with no printer, or each plate. */
  readonly printer = $derived.by<PrinterView | undefined>(() => {
    const id = this.getPrinterFilter();
    return id ? this.farm.printer(id) : undefined;
  });

  get printerLabel() {
    return this.printer?.name ?? this.getPrinterFilter() ?? 'All printers';
  }

  get showsHistory() {
    return this.filter === PLATE_FILTER.HISTORY || this.isSearching;
  }

  get isSearching() {
    return this.search.trim() !== '';
  }

  private matchesSearch(...texts: string[]) {
    return texts.join(' ').toLowerCase().includes(this.search.trim().toLowerCase());
  }

  private matchesPrinter(job: FarmJobView) {
    const filter = this.getPrinterFilter();
    if (!filter) return true;
    const { printer } = this;
    if (!printer) return printerText(job) === filter;
    const place = job.printer ?? job.target;
    return place ? place.id === printer.id : job.printerModel === printer.model;
  }

  private matches(job: FarmJobView) {
    return (
      this.matchesPrinter(job) &&
      this.matchesSearch(
        job.plateName,
        ownerText(job),
        printerText(job),
        PLATE_DISPLAY[job.status].label,
        ...job.filaments.map(({ material }) => materialLabel(material)),
      )
    );
  }

  private rows(group: keyof PlateQueue) {
    return (this.farm.queueQuery.current?.[group] ?? []).filter((job) => this.matches(job));
  }

  readonly queued = $derived.by(() => this.rows('queued'));

  /** The groups of open plates that the filter shows. */
  readonly groups = $derived.by(() =>
    [
      { id: PLATE_FILTER.ACTIVE, title: 'In progress', jobs: this.rows('active') },
      { id: PLATE_FILTER.QUEUED, title: 'Queued', jobs: this.queued },
      { id: PLATE_FILTER.HELD, title: 'Held', jobs: this.rows('held') },
    ].filter(
      ({ id, jobs }) => jobs.length > 0 && (this.filter === PLATE_FILTER.ALL || this.filter === id),
    ),
  );

  private readonly pageEnds = $derived(
    this.loaded.printerId === this.printer?.id ? this.loaded.pageEnds : [],
  );

  private readonly pages = $derived.by(() => {
    if (!this.showsHistory) return [];
    const printerId = this.printer?.id;
    return [undefined, ...this.pageEnds].map((before) => getPrintHistory({ before, printerId }));
  });

  readonly history = $derived.by(() =>
    this.pages
      .flatMap((page) => page.current?.rows ?? [])
      .filter((row) =>
        row.kind === 'job'
          ? this.matches(row.job)
          : (!this.getPrinterFilter() || this.printer) &&
            this.matchesSearch(row.print.name, row.print.printer.name),
      ),
  );

  get hasMore() {
    return this.pages.at(-1)?.current?.hasMore ?? false;
  }

  get loadingHistory() {
    return this.pages.some((page) => page.current === undefined && !page.error);
  }

  loadMore() {
    const last = this.pages.at(-1)?.current?.rows.at(-1);
    if (!last) return;
    this.loaded = { printerId: this.printer?.id, pageEnds: [...this.pageEnds, endOf(last)] };
  }

  async refreshHistory() {
    await Promise.all(this.pages.map((page) => page.refresh()));
  }

  rank(job: FarmJobView) {
    return this.farm.queued.findIndex((queued) => queued.id === job.id) + 1;
  }

  /** The filters of the printer menu: each printer model, then each printer. */
  get printerFilters() {
    const { printers } = this.farm;
    const models = [...new Set(printers.map(({ model }) => model))];
    return [
      ...models.map((model) => ({
        value: anyPrinter(model),
        label: anyPrinter(model),
        status: undefined,
      })),
      ...printers.map((printer) => ({
        value: printer.id,
        label: printer.name,
        status: printer.status,
      })),
    ];
  }

  private async move(jobId: string, afterJobId: string | null) {
    await farmCommands.run(jobId, () =>
      moveJob({ jobId, afterJobId }).updates(
        getPlateQueue().withOverride((queue) => moveInQueue(queue, jobId, afterJobId)),
      ),
    );
  }
}
