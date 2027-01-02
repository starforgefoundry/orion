import { PRINTER_STATUS, type PrinterView } from '$lib/remotes/dtos/print-farm.dto';
import { PLATE_STATUS } from '$lib/utils/print-farm';
import { farmCommands } from './farm-commands.svelte';
import { acceptsCommands, isConnected, type Farm } from './farm.svelte';

// The plate has its own "Stop", which asks what happens to it.
const STOP_ACTION = 'stop';

/** What a printer card shows and permits now. */
export class PrinterCardState {
  readonly printer = $derived.by(() => this.getPrinter());
  readonly controlled = $derived(this.printer.mode !== 'observe');
  readonly connected = $derived(isConnected(this.printer));
  readonly job = $derived.by(() => this.farm.current(this.printer));
  readonly next = $derived.by(() => this.farm.next(this.printer));
  readonly blocked = $derived.by(() => (this.next ? undefined : this.farm.blocked(this.printer)));
  readonly secondsToClear = $derived.by(() => this.farm.secondsToClear(this.printer));
  readonly off = $derived(!acceptsCommands(this.printer) || farmCommands.isBusy(this.printer.id));
  readonly error = $derived(this.printer.errors.at(0));
  readonly check = $derived(this.controlled ? this.printer.checks.at(0) : undefined);

  constructor(
    private readonly farm: Farm,
    private readonly getPrinter: () => PrinterView,
  ) {}

  get errorActions() {
    const { printer, error } = this;
    if (!error || !this.connected) return [];
    return error.actions.filter(({ id }) => !printer.print || id !== STOP_ACTION);
  }

  get pauseAction() {
    const { print, status } = this.printer;
    if (!print || this.error) return undefined;
    if (status === PRINTER_STATUS.PRINTING) return { type: 'pause', label: 'Pause' } as const;
    if (status === PRINTER_STATUS.PAUSED) return { type: 'resume', label: 'Resume' } as const;
    return undefined;
  }

  get canClearBed() {
    const { status, bed } = this.printer;
    const isWaiting = bed.state === 'needs_clear' || bed.state === 'clear_pending';
    return isWaiting && status !== PRINTER_STATUS.MAINTENANCE && !this.printer.print;
  }

  /** No plate asks what happens to it after the stop: a print from the screen, or a canceled plate. */
  get stopsWithoutChoice() {
    const { print } = this.printer;
    return !!print && (!print.job || print.job.status === PLATE_STATUS.CANCELED);
  }

  /** A print from the printer screen runs in maintenance mode, and the mode cannot end. */
  get printsFromScreen() {
    return this.printer.mode === 'maintenance' && !!this.printer.print && !this.printer.print.job;
  }

  get title() {
    const { printer } = this;
    if (printer.print) return printer.print.name;
    if (!this.connected) return 'Last known AMS';
    if (printer.bed.state === 'clear') return 'No active plate';
    return printer.bed.lastPrint?.name ?? 'Bed occupied';
  }

  get progress() {
    const { print, bed, status } = this.printer;
    if (this.check) return undefined;
    if (print) {
      const tone = status === PRINTER_STATUS.PRINTING ? 'bg-info' : 'bg-warning';
      return { percent: print.percent, layer: print.layer, totalLayers: print.totalLayers, tone };
    }
    const ended = bed.state === 'clear' ? null : bed.lastPrint?.job;
    if (!ended?.percent) return undefined;
    const tone = ended.outcome === 'done' ? 'bg-success' : 'bg-warning';
    return { percent: ended.percent, layer: null, totalLayers: null, tone };
  }
}
