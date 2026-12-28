import { pollQuery } from '$lib/frontend/poll-query.svelte';
import {
  PRINTER_STATUS,
  type FarmJobView,
  type PrinterStatus,
  type PrinterView,
} from '$lib/remotes/dtos/print-farm.dto';
import { getFarm } from '$lib/remotes/endpoints/farm.remote';
import { getPlateQueue } from '$lib/remotes/endpoints/print-queue.remote';

export const FARM_POLL_MS = 3000;
const SECOND_MS = 1000;

const NOT_CONNECTED: PrinterStatus[] = [PRINTER_STATUS.OFFLINE, PRINTER_STATUS.STALE];
const STARTS_NO_PLATE: PrinterStatus[] = [...NOT_CONNECTED, PRINTER_STATUS.ERROR];

export function isConnected({ status }: PrinterView) {
  return !NOT_CONNECTED.includes(status);
}

/** Before the cutover OrionFarm only looks at a printer, and refuses commands. */
export function acceptsCommands(printer: PrinterView) {
  return isConnected(printer) && printer.mode !== 'observe';
}

export function isTargetOf({ printerModel, target }: FarmJobView, { id, model }: PrinterView) {
  return target ? target.id === id : printerModel === model;
}

export function missingMaterials({ filaments }: FarmJobView, { slots }: PrinterView) {
  const loaded = new Set(slots.map(({ state, material }) => state === 'assigned' && material?.id));
  return filaments.map(({ material }) => material).filter(({ id }) => !loaded.has(id));
}

/** The live printers and the queue. Call during component init. */
export class Farm {
  readonly query = $derived(getFarm());
  readonly queueQuery = $derived(getPlateQueue());
  private now = $state(Date.now());

  constructor() {
    pollQuery(() => this.query, { intervalMs: FARM_POLL_MS });
    pollQuery(() => this.queueQuery, { intervalMs: FARM_POLL_MS });
    $effect(() => {
      if (!this.printers.some(({ bed }) => bed.state === 'clear_pending')) return;
      const timer = setInterval(() => (this.now = Date.now()), SECOND_MS);
      return () => clearInterval(timer);
    });
  }

  get online() {
    return this.query.current?.online ?? false;
  }

  get dispatch() {
    return this.query.current?.dispatch ?? null;
  }

  get printers() {
    return this.query.current?.printers ?? [];
  }

  get queued() {
    return this.queueQuery.current?.queued ?? [];
  }

  printer(id: string) {
    return this.printers.find((printer) => printer.id === id);
  }

  /** The plate on the printer: it prints, it waits for its bed, or it transfers. */
  current({ status, print, transfer, bed, checks }: PrinterView) {
    if (status === PRINTER_STATUS.CHECK) return checks[0].job ?? print?.job ?? null;
    if (print) return print.job;
    if (transfer) return transfer.job;
    return bed.state === 'clear' ? null : (bed.lastPrint?.job ?? null);
  }

  /** The next plate of the queue that this printer can start. */
  next(printer: PrinterView) {
    if (printer.bed.nextJob) return printer.bed.nextJob;
    if (printer.mode !== 'control' || STARTS_NO_PLATE.includes(printer.status)) return undefined;
    return this.queued.find(
      (job) => isTargetOf(job, printer) && missingMaterials(job, printer).length === 0,
    );
  }

  /** The plate that waits for a filament on this printer only. */
  blocked(printer: PrinterView) {
    if (printer.mode !== 'control') return undefined;
    return this.queued.find(
      (job) => job.target?.id === printer.id && missingMaterials(job, printer).length > 0,
    );
  }

  private readonly receivedAt = $derived.by(() => {
    void this.query.current;
    return Date.now();
  });

  secondsToClear({ bed }: PrinterView) {
    if (bed.state !== 'clear_pending' || bed.clearSecondsLeft === null) return undefined;
    const passed = Math.max(0, Math.floor((this.now - this.receivedAt) / SECOND_MS));
    return Math.max(0, bed.clearSecondsLeft - passed);
  }
}
