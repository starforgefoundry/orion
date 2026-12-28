import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import type { components } from '../../lib/server/farm/farm-api.d.ts';

type Schemas = components['schemas'];
type Printer = Schemas['Printer'];
type Command = Schemas['Command'];
type Button = Schemas['Button'];
type JobRow = {
  id: string;
  name: string;
  printer_model: string;
  target_printer_id: string | null;
  planned_seconds: number;
  materials: { filament_index: number; material_ref: string; milligrams: number }[];
};
type PrintEnd = {
  state: 'finished' | 'failed' | 'cancelled';
  by: Schemas['EndedBy'];
  actor?: string;
};

const STAFF = 'staff@example.com';
const SYSTEM = 'system';
const CLEAR_SECONDS = 15;
const TRANSFER_STEP_PERCENT = 20;
const TOTAL_LAYERS = 300;
const COMPLETE_PERCENT = 100;
const LAST_CONTACT_MS = 25 * 60 * 1000;
const EXTERNAL_SLOT = { slot: 254, ams_id: 255, tray_id: 254 };

export class Refusal extends Error {
  readonly status: number;
  readonly type: Schemas['ErrorCode'];

  constructor(status: number, type: Schemas['ErrorCode'], detail: string) {
    super(detail);
    this.status = status;
    this.type = type;
  }
}

const now = () => new Date().toISOString();
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** Plays the part of OrionFarm on a development database: printers in each state, and a queue pass. */
export class FakeFarm {
  readonly printers: Printer[] = [];
  readonly buttons: Button[] = [
    { id: 'b7k2q9', printer_id: 'p1s-1', created_at: ago(9000) },
    { id: 'c3p8w4', printer_id: 'p1s-2', created_at: ago(9000) },
    { id: 'm4x8d1', printer_id: 'p1s-3', created_at: ago(9000), last_contact_at: ago(190) },
    { id: 't6r5n2', created_at: ago(30) },
  ];
  dispatch: Schemas['Dispatch'] = {
    on: true,
    reason: 'staff',
    actor: STAFF,
    changed_at: ago(2000),
  };
  private readonly clearDeadlines = new Map<string, number>();
  private taskId = 1;
  private readonly sql: postgres.Sql;

  constructor(sql: postgres.Sql) {
    this.sql = sql;
  }

  private printer(id: string, model: string, name: string, materials: (string | null)[]): Printer {
    const slots: Schemas['Slot'][] = materials.map((material_ref, slot) => ({
      slot,
      ams_id: 0,
      tray_id: slot,
      setting_written: true,
      ...(material_ref
        ? {
            state: 'assigned',
            material_ref,
            reported: { type: 'PLA', color: '898989FF', filament_id: 'GFL99' },
          }
        : { state: 'empty' }),
    }));
    const printer: Printer = {
      id,
      name,
      model,
      mode: 'control',
      mode_actor: STAFF,
      mode_changed_at: ago(3000),
      connection: 'live',
      report_age_ms: 700,
      state: 'idle',
      checks: [],
      bed: { state: 'clear', rev: 1, changed_at: ago(60), actor: STAFF },
      slots: [...slots, { ...EXTERNAL_SLOT, state: 'empty', setting_written: true }],
      errors: [],
    };
    this.printers.push(printer);
    return printer;
  }

  /** One printer in each state that the pages show. */
  async setUp() {
    const rows = await this.sql<{ id: string; label: string }[]>`
      select id, material_type || ' ' || color_name as label from print_material
      where archived = false and vendor = 'Generic'`;
    const id = (label: string) => rows.find((row) => row.label === label)!.id;
    const [red, blue, black, white] = ['PLA Red', 'PLA Blue', 'PLA Black', 'PETG White'].map(id);

    const printing = this.printer('p1s-1', 'P1S', 'P1S 1', [red, blue, black, white]);
    const paused = this.printer('p1s-2', 'P1S', 'P1S 2', [red, null, black, blue]);
    const finished = this.printer('p1s-3', 'P1S', 'P1S 3', [blue, red, black, white]);
    const unknown = this.printer('p1s-4', 'P1S', 'P1S 4', [red, white, black, null]);
    const failing = this.printer('p1s-5', 'P1S', 'P1S 5', [white, white, null, null]);
    const offline = this.printer('p1s-6', 'P1S', 'P1S 6', [red, blue, null, black]);
    const service = this.printer('p1s-7', 'P1S', 'P1S 7', [black, black, null, null]);
    const preparing = this.printer('h2s-1', 'H2S', 'H2S 1', [red, blue, black, white]);

    for (const id of this.printers.map((printer) => printer.id)) {
      await this.sql`insert into farm.printer (id) values (${id}) on conflict do nothing`;
    }

    await this.begin(printing, 64);
    await this.begin(paused, 38);
    paused.state = paused.print!.state = 'paused';
    this.raise(paused, '0700_8006', 'The filament ran out.', [
      { id: 'continue', label: 'Continue' },
      { id: 'stop', label: 'Stop' },
    ]);
    await this.begin(finished, 99);
    await this.end(finished, { state: 'finished', by: 'printer' });
    await this.begin(unknown, 71);
    unknown.state = unknown.print!.state = 'unknown';
    unknown.checks = [
      {
        reason: 'print_unknown',
        raised_at: ago(6),
        print_id: unknown.print!.id,
        job_id: unknown.print!.job_id,
        answers: ['printed', 'failed', 'stopped'],
      },
    ];
    this.raise(failing, '0300_8000', 'The nozzle has a clog.', [{ id: 'ok', label: 'OK' }]);
    failing.bed = { ...failing.bed, state: 'needs_clear' };
    offline.connection = 'disconnected';
    offline.not_live_ms = LAST_CONTACT_MS;
    offline.report_age_ms = LAST_CONTACT_MS;
    service.mode = 'maintenance';
    service.mode_note = 'New nozzle';
    service.print = {
      id: randomUUID(),
      printer_id: service.id,
      name: 'Flow calibration',
      state: 'printing',
      started_at: ago(4),
      end_uncertain: false,
      percent: 24,
      slot_map: [],
      use: [],
    };
    service.state = 'printing';
    service.progress = { percent: 24, layer: 6, total_layers: 25, remaining_seconds: 840 };
    await this.claim(preparing);
    return this;
  }

  private raise(printer: Printer, code: string, text: string, actions: Schemas['ErrorAction'][]) {
    printer.errors.push({
      id: randomUUID(),
      source: 'hms',
      code,
      level: 'stop',
      state: 'active',
      text,
      raised_at: ago(3),
      actions,
    });
  }

  private async waitingJobs() {
    return await this.sql<JobRow[]>`
      select id, name, printer_model, target_printer_id, planned_seconds, materials from farm.job
      where run_state = 'waiting' and not hold and not cancelled
      order by position, created_at`;
  }

  private async nextJob(printer: Printer) {
    return (await this.waitingJobs()).find(
      (job) => accepts(printer, job) && hasMaterials(printer, job),
    );
  }

  private async explainWaiting() {
    for (const job of await this.waitingJobs()) {
      const matches = this.printers.filter((printer) => accepts(printer, job));
      const ready = matches.filter((printer) => hasMaterials(printer, job));
      const reason = !ready.length
        ? 'needs_material'
        : ready.some((printer) => printer.bed.state === 'needs_clear')
          ? 'bed_not_clear'
          : 'no_free_printer';
      await this.sql`update farm.job set waiting_reason = ${reason} where id = ${job.id}`;
    }
  }

  private async claim(printer: Printer) {
    const job = await this.nextJob(printer);
    if (!job) return;
    await this.sql`
      update farm.job set run_state = 'transferring', printer_id = ${printer.id}, waiting_reason = null
      where id = ${job.id}`;
    printer.attempt = {
      task_id: this.taskId++,
      job_id: job.id,
      state: 'transferring',
      created_at: now(),
      transfer_percent: 0,
    };
    printer.bed = {
      ...printer.bed,
      state: 'occupied',
      rev: printer.bed.rev + 1,
      changed_at: now(),
    };
    printer.state = 'preparing';
  }

  private async begin(printer: Printer, percent: number) {
    if (!printer.attempt) await this.claim(printer);
    if (!printer.attempt) throw new Error(`No plate for ${printer.id}. Run the seed first.`);
    const { job_id } = printer.attempt;
    const [job] = await this.sql<JobRow[]>`
      update farm.job set run_state = 'printing' where id = ${job_id} returning *`;
    const startedAt = ago(((job.planned_seconds / 60) * percent) / COMPLETE_PERCENT);
    printer.attempt = undefined;
    printer.state = 'printing';
    printer.print = {
      id: randomUUID(),
      printer_id: printer.id,
      job_id,
      name: job.name,
      state: 'printing',
      started_at: startedAt,
      end_uncertain: false,
      percent,
      slot_map: [],
      use: job.materials.map(({ milligrams, ...material }) => ({
        ...material,
        milligrams: Math.round((milligrams * percent) / COMPLETE_PERCENT),
        source: 'percent',
      })),
    };
    this.showProgress(printer, percent, job.planned_seconds);
    await this.emit(printer, 'print.started', { started_at: startedAt });
  }

  private showProgress(printer: Printer, percent: number, seconds: number) {
    printer.progress = {
      percent,
      layer: Math.round((TOTAL_LAYERS * percent) / COMPLETE_PERCENT),
      total_layers: TOTAL_LAYERS,
      remaining_seconds: Math.round(seconds * (1 - percent / COMPLETE_PERCENT)),
    };
  }

  private async end(printer: Printer, { state, by, actor }: PrintEnd) {
    const print = printer.print!;
    const percent = state === 'finished' ? COMPLETE_PERCENT : print.percent;
    printer.last_print = { ...print, state, percent, ended_at: now(), ended_by: by };
    printer.print = undefined;
    printer.progress = undefined;
    printer.checks = [];
    printer.errors = [];
    printer.state = state === 'finished' ? 'finished' : 'failed';
    printer.bed = {
      ...printer.bed,
      state: 'needs_clear',
      rev: printer.bed.rev + 1,
      changed_at: now(),
    };
    if (!print.job_id) return;
    await this.sql`update farm.job set run_state = 'ended' where id = ${print.job_id}`;
    await this.emit(
      printer,
      'print.ended',
      {
        started_at: print.started_at,
        ended_at: now(),
        outcome: state,
        ended_by: by,
        ...(actor && { ended_actor: actor }),
        percent,
        use: print.use,
      },
      print,
    );
  }

  private async emit(
    printer: Printer,
    type: string,
    payload: Record<string, unknown>,
    print = printer.print!,
  ) {
    const event = {
      printer_id: printer.id,
      printer_name: printer.name,
      printer_mode: printer.mode,
      job_id: print.job_id,
      print_id: print.id,
      name: print.name,
      ...payload,
    };
    await this.sql`
      insert into farm.outbox (type, job_id, payload)
      values (${type}, ${print.job_id ?? null}, ${this.sql.json(event as postgres.JSONValue)})`;
  }

  /** One second of the farm: transfers, countdowns, and starts on free printers. */
  async tick() {
    for (const printer of this.printers) {
      if (printer.attempt) await this.transfer(printer);
      else if (printer.bed.state === 'clear_pending') await this.countDown(printer);
      else if (this.dispatch.on && isFree(printer)) await this.claim(printer);
    }
    await this.explainWaiting();
    for (const button of this.buttons.slice(0, 2)) button.last_contact_at = now();
  }

  private async transfer(printer: Printer) {
    const attempt = printer.attempt!;
    attempt.transfer_percent = (attempt.transfer_percent ?? 0) + TRANSFER_STEP_PERCENT;
    if (attempt.transfer_percent > COMPLETE_PERCENT) await this.begin(printer, 1);
  }

  private async countDown(printer: Printer) {
    const left = Math.ceil((this.clearDeadlines.get(printer.id)! - Date.now()) / 1000);
    if (left > 0) {
      printer.bed.clear_seconds_left = left;
      return;
    }
    this.setBed(printer, 'clear', SYSTEM);
    printer.state = 'idle';
  }

  private setBed(printer: Printer, state: Schemas['BedState'], actor: string) {
    printer.bed = { state, rev: printer.bed.rev + 1, changed_at: now(), actor };
  }

  find(id: string) {
    const printer = this.printers.find((candidate) => candidate.id === id);
    if (!printer) throw new Refusal(404, 'printer_not_found', `No printer has the id ${id}.`);
    return printer;
  }

  async command(printer: Printer, command: Command): Promise<Schemas['CommandReply']> {
    const { print } = printer;
    const needsPrint = ['pause', 'resume', 'stop'].includes(command.type);
    if (needsPrint && !print)
      throw new Refusal(409, 'no_open_print', 'The printer does not print.');
    if (needsPrint && print!.id !== command.print_id) {
      throw new Refusal(409, 'print_mismatch', 'A different print is open.');
    }
    if (command.type.endsWith('clear') || command.type === 'clear_bed') {
      if (command.bed_rev !== printer.bed.rev) {
        throw new Refusal(409, 'stale_bed_rev', 'The bed state changed.');
      }
    }
    await this.apply(printer, command);
    return { result: 'acknowledged', printer };
  }

  private async apply(printer: Printer, command: Command) {
    switch (command.type) {
      case 'pause':
      case 'resume': {
        const state = command.type === 'pause' ? 'paused' : 'printing';
        printer.state = printer.print!.state = state;
        return;
      }
      case 'stop':
        return await this.end(printer, { state: 'cancelled', by: 'command', actor: command.actor });
      case 'error_action':
        if (command.action === 'stop') {
          return await this.end(printer, {
            state: 'cancelled',
            by: 'command',
            actor: command.actor,
          });
        }
        printer.errors = printer.errors.filter((error) => error.id !== command.error_id);
        if (printer.print) printer.state = printer.print.state = 'printing';
        return;
      case 'clear_bed':
        this.setBed(printer, 'clear_pending', command.actor);
        this.clearDeadlines.set(printer.id, Date.now() + CLEAR_SECONDS * 1000);
        printer.bed.clear_seconds_left = CLEAR_SECONDS;
        printer.bed.next_job_id = (await this.nextJob(printer))?.id;
        return;
      case 'cancel_clear':
        return this.setBed(printer, 'needs_clear', command.actor);
      case 'answer_check':
        return await this.answer(printer, command);
    }
  }

  private async answer(printer: Printer, { answer, use, actor }: Command) {
    for (const line of printer.print?.use ?? []) {
      const manual = use?.find((item) => item.filament_index === line.filament_index);
      if (manual) Object.assign(line, { milligrams: manual.milligrams, source: 'manual' });
    }
    if (answer === 'keep' || answer === 'checked') {
      printer.checks = [];
      return;
    }
    const state =
      answer === 'printed' ? 'finished' : answer === 'failed' ? 'failed' : ('cancelled' as const);
    await this.end(printer, { state, by: 'answer', actor });
  }

  setMode(printer: Printer, { mode, actor, note }: Schemas['ModeChange']) {
    const isLocalPrint = printer.print && !printer.print.job_id;
    if (printer.mode === 'maintenance' && isLocalPrint) {
      throw new Refusal(409, 'print_from_screen_runs', 'A print from the screen continues.');
    }
    if (printer.mode === 'maintenance') this.setBed(printer, 'needs_clear', actor);
    Object.assign(printer, { mode, mode_actor: actor, mode_note: note, mode_changed_at: now() });
    return printer;
  }

  setSlot(printer: Printer, number: number, { material_ref, setting }: Schemas['SlotAssignment']) {
    const slot = printer.slots.find((candidate) => candidate.slot === number);
    if (!slot) throw new Refusal(404, 'slot_not_found', 'This printer does not have the slot.');
    const { type, color, filament_id } = setting;
    return Object.assign(slot, {
      state: 'assigned',
      material_ref,
      reported: { type, color, filament_id },
    });
  }

  setDispatch({ on, actor }: Schemas['DispatchChange']) {
    this.dispatch = { on, actor, reason: 'staff', changed_at: now() };
    return this.dispatch;
  }

  findButton(id: string) {
    const button = this.buttons.find((candidate) => candidate.id === id);
    if (!button) throw new Refusal(404, 'button_not_found', `No button has the id ${id}.`);
    return button;
  }

  addButton() {
    const id = randomUUID().slice(0, 6);
    this.buttons.push({ id, created_at: now() });
    return this.findButton(id);
  }

  bindButton(button: Button, printerId: string | undefined) {
    if (printerId && this.buttons.some((b) => b !== button && b.printer_id === printerId)) {
      throw new Refusal(409, 'printer_has_button', 'The printer has a different button.');
    }
    button.printer_id = printerId;
    return button;
  }

  removeButton(button: Button) {
    this.buttons.splice(this.buttons.indexOf(button), 1);
  }

  screenPrints(printerId: string | undefined): Schemas['Print'][] {
    const print = (
      name: string,
      printer_id: string,
      hours: number,
      state: 'finished' | 'cancelled',
    ) => ({
      id: `00000000-0000-4000-9000-${String(hours).padStart(12, '0')}`,
      printer_id,
      name,
      state,
      started_at: ago(hours * 60 + 70),
      ended_at: ago(hours * 60),
      end_uncertain: false,
      ended_by: 'printer' as const,
      percent: state === 'finished' ? COMPLETE_PERCENT : 40,
      slot_map: [],
      use: [],
    });
    return [
      print('Bed level test.3mf', 'p1s-2', 7, 'finished'),
      print('Scraper holder.3mf', 'h2s-1', 30, 'cancelled'),
    ].filter((item) => !printerId || item.printer_id === printerId);
  }
}

function accepts(printer: Printer, { printer_model, target_printer_id }: JobRow) {
  return (
    printer.model === printer_model && (!target_printer_id || target_printer_id === printer.id)
  );
}

function hasMaterials(printer: Printer, { materials }: JobRow) {
  const loaded = new Set(printer.slots.map((slot) => slot.material_ref));
  return materials.every((material) => loaded.has(material.material_ref));
}

function isFree({ mode, connection, state, bed, checks, errors, print }: Printer) {
  return (
    mode === 'control' &&
    connection === 'live' &&
    state === 'idle' &&
    bed.state === 'clear' &&
    checks.length + errors.length === 0 &&
    !print
  );
}
