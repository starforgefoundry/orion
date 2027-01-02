import type {
  AssignSlotDto,
  BedDto,
  BindButtonDto,
  CameraTicket,
  CheckAnswerDto,
  CommandResult,
  ErrorActionDto,
  FarmButton,
  FarmMaterial,
  FarmView,
  MaintenanceDto,
  PrinterCommandDto,
  PrinterStatus,
  PrinterView,
  StopPrintDto,
} from '$lib/remotes/dtos/print-farm.dto';
import { PRINTER_STATUS } from '$lib/remotes/dtos/print-farm.dto';
import { ConflictError, NotFoundError } from '$lib/errors';
import {
  FarmOfflineError,
  type FarmCommand,
  type FarmPrint,
  type FarmPrinter,
} from '$lib/server/repositories/farm.repository';
import type { components } from '$lib/server/farm/farm-api';
import { BaseService } from '$lib/server/services/base.service';
import { assignSlot } from '$lib/server/utils/farm-slots';
import { JobViews, livePrinters, toFarmMaterial } from '$lib/server/utils/job-views';
import type { PlateRecord } from '$lib/server/utils/print-jobs';
import {
  changeJob,
  findJob,
  refreshOpenRequests,
  withFarmJobs,
} from '$lib/server/utils/print-plates';
import { sendStop, storeStopChoice } from '$lib/server/utils/stop-choice';
import { AFTER_STOP, STOP_REASON } from '$lib/utils/print-farm';
import { DateTime, Duration } from 'luxon';

const OFFLINE_AFTER_MS = 60_000;
const STALE_AFTER_MS = 10_000;
const BUTTON_LIVE_FOR = Duration.fromObject({ seconds: 30 });
const STOP_ACTION: components['schemas']['ErrorAction']['id'] = 'stop';

const FARM_OFF: FarmView = { enabled: false, online: false, dispatch: null, printers: [] };

const LIVE_STATUS: Partial<Record<FarmPrinter['state'], PrinterStatus>> = {
  paused: PRINTER_STATUS.PAUSED,
  printing: PRINTER_STATUS.PRINTING,
  preparing: PRINTER_STATUS.PREPARING,
};

function printerStatus(printer: FarmPrinter): PrinterStatus {
  const { connection, not_live_ms = 0, report_age_ms = Infinity, checks, errors, mode } = printer;
  if (connection !== 'live' && not_live_ms >= OFFLINE_AFTER_MS) return PRINTER_STATUS.OFFLINE;
  if (report_age_ms >= STALE_AFTER_MS) return PRINTER_STATUS.STALE;
  if (checks.length > 0) return PRINTER_STATUS.CHECK;
  if (errors.some((error) => error.level === 'stop' || error.actions.length > 0)) {
    return PRINTER_STATUS.ERROR;
  }
  if (mode === 'maintenance' && !printer.print?.job_id) return PRINTER_STATUS.MAINTENANCE;
  const live = LIVE_STATUS[printer.state];
  if (live) return live;
  if (printer.attempt) return PRINTER_STATUS.PREPARING;
  if (printer.bed.state === 'clear') return PRINTER_STATUS.IDLE;
  return printer.last_print?.job_id ? PRINTER_STATUS.ON_BED : PRINTER_STATUS.CLEAR_BED;
}

function jobIdsOf({ print, last_print, attempt, bed, checks }: FarmPrinter) {
  const jobs = [print?.job_id, last_print?.job_id, attempt?.job_id, bed.next_job_id];
  return [...jobs, ...checks.map((check) => check.job_id)].filter((id) => id !== undefined);
}

const utc = (time: string) => DateTime.fromISO(time, { zone: 'utc' });

/** Joins the live state of OrionFarm with the plates and the materials of Orion. */
class PrinterViews {
  private readonly recordOf: Map<string, PlateRecord>;

  constructor(
    records: PlateRecord[],
    private readonly views: JobViews,
    private readonly materials: Map<string, FarmMaterial>,
  ) {
    this.recordOf = new Map(
      records.flatMap((record) => record.jobs.map((job) => [job.id, record] as const)),
    );
  }

  private job(id: string | undefined) {
    const record = id && this.recordOf.get(id);
    return record ? this.views.job(record, findJob(record, id)) : null;
  }

  private lastPrint(print: FarmPrint | undefined) {
    if (!print) return null;
    return {
      name: print.name,
      job: this.job(print.job_id),
      endedDate: print.ended_at ? utc(print.ended_at) : null,
    };
  }

  private slots({ slots }: FarmPrinter): PrinterView['slots'] {
    return slots.map(
      ({ slot, ams_id, tray_id, state, material_ref, reported, setting_written }) => ({
        slot,
        amsId: ams_id,
        trayId: tray_id,
        state,
        material: (material_ref && this.materials.get(material_ref)) || null,
        reported: reported
          ? { type: reported.type, colorHex: `#${reported.color.slice(0, 6)}` }
          : null,
        settingWritten: setting_written,
      }),
    );
  }

  private openPrint({ print, progress }: FarmPrinter): PrinterView['print'] {
    if (!print) return null;
    return {
      id: print.id,
      name: print.name,
      job: this.job(print.job_id),
      percent: progress?.percent ?? print.percent,
      layer: progress?.layer ?? null,
      totalLayers: progress?.total_layers ?? null,
      remainingSeconds: progress?.remaining_seconds ?? null,
      stage: progress?.stage ?? '',
      startedDate: utc(print.started_at),
    };
  }

  printer(printer: FarmPrinter): PrinterView {
    const { bed, attempt, print, last_print, report_age_ms } = printer;
    return {
      id: printer.id,
      name: printer.name,
      model: printer.model,
      status: printerStatus(printer),
      mode: printer.mode,
      modeActor: printer.mode_actor,
      modeNote: printer.mode_note ?? '',
      modeDate: utc(printer.mode_changed_at),
      maintenanceAfterPrint: printer.mode === 'maintenance' && !!print?.job_id,
      lastReportDate:
        report_age_ms === undefined ? null : DateTime.utc().minus({ milliseconds: report_age_ms }),
      print: this.openPrint(printer),
      transfer:
        attempt?.state === 'transferring'
          ? { job: this.job(attempt.job_id), percent: attempt.transfer_percent ?? 0 }
          : null,
      bed: {
        state: bed.state,
        rev: bed.rev,
        changedDate: utc(bed.changed_at),
        actor: bed.actor,
        clearSecondsLeft: bed.clear_seconds_left ?? null,
        nextJob: this.job(bed.next_job_id),
        lastPrint: this.lastPrint(last_print),
      },
      checks: printer.checks.map(({ reason, raised_at, job_id, print_id, answers }) => ({
        reason,
        raisedDate: utc(raised_at),
        job: this.job(job_id),
        answers,
        use: (print && print.id === print_id ? print.use : []).map((line) => ({
          filamentIndex: line.filament_index,
          milligrams: line.milligrams,
        })),
      })),
      errors: printer.errors.map(({ raised_at, id, code, level, state, text, actions }) => ({
        id,
        code,
        level,
        state,
        text,
        raisedDate: utc(raised_at),
        actions,
      })),
      slots: this.slots(printer),
    };
  }
}

/** Live state and commands of the printers. */
export class FarmService extends BaseService {
  /** With the farm off, Bambuddy can control the same printers. */
  private async requireOn() {
    const { enabled } = await this.settingsRepository.getSetting('farm');
    if (!enabled) throw new ConflictError('The farm is off');
  }

  /** Bambuddy controls the printers next, so OrionFarm must not start a plate. */
  async setEnabled(enabled: boolean, actor: string) {
    if (enabled && !(await this.farmRepository.isHealthy())) throw new FarmOfflineError();
    if (!enabled) await this.stopStarts(actor);
    await this.settingsRepository.setSetting('farm', { enabled });
  }

  /** An OrionFarm that does not answer must not keep the farm on. */
  private async stopStarts(actor: string) {
    await this.farmRepository.setDispatch(false, actor).catch((error) => {
      if (!(error instanceof FarmOfflineError)) throw error;
      console.warn('OrionFarm did not confirm the stop of the automatic starts:', error);
    });
  }

  async getFarm(): Promise<FarmView> {
    const { enabled } = await this.settingsRepository.getSetting('farm');
    if (!enabled) return FARM_OFF;
    const list = await livePrinters(this);
    if (!list) return { ...FARM_OFF, enabled };

    const { printers, dispatch } = list;
    const [records, materials] = await Promise.all([
      this.printPlateRepository
        .getByJobs([...new Set(printers.flatMap(jobIdsOf))])
        .then((plates) => withFarmJobs(this, plates)),
      this.printMaterialsRepository.getAll(),
    ]);
    const views = new PrinterViews(
      records,
      await JobViews.load(this, records, printers),
      new Map(materials.map((material) => [material.id, toFarmMaterial(material)])),
    );
    return {
      enabled,
      online: true,
      dispatch: {
        on: dispatch.on,
        reason: dispatch.reason,
        actor: dispatch.actor,
        note: dispatch.note ?? '',
        changedDate: utc(dispatch.changed_at),
      },
      printers: printers.map((printer) => views.printer(printer)),
    };
  }

  private async send(printerId: string, command: FarmCommand): Promise<CommandResult> {
    await this.requireOn();
    const { result, detail } = await this.farmRepository.command(printerId, command);
    return { result, detail: detail ?? '' };
  }

  async sendCommand({ printerId, type, printId }: PrinterCommandDto, actor: string) {
    return await this.send(printerId, { type, actor, print_id: printId });
  }

  private async findPrinter(printerId: string) {
    const { printers } = await this.farmRepository.listPrinters();
    const printer = printers.find((candidate) => candidate.id === printerId);
    if (!printer) throw new NotFoundError('Printer not found');
    return printer;
  }

  /** A plate with no end needs a choice, so this stops only the other prints. */
  async stopPrint({ printerId, printId }: StopPrintDto, actor: string) {
    const { print } = await this.findPrinter(printerId);
    const job =
      print?.id === printId && print.job_id
        ? await this.printPlateRepository.getJob(print.job_id)
        : undefined;
    if (job?.outcome === null) {
      throw new ConflictError('This print has a plate. Stop the plate.');
    }
    return await this.send(printerId, { type: 'stop', actor, print_id: printId });
  }

  async sendErrorAction({ printerId, errorId, action, printId }: ErrorActionDto, actor: string) {
    const send = () =>
      this.send(printerId, {
        type: 'error_action',
        actor,
        error_id: errorId,
        action,
        print_id: printId,
      });
    const jobId =
      action === STOP_ACTION ? (await this.findPrinter(printerId)).print?.job_id : undefined;
    if (!jobId) return await send();

    const stored = await this.inTransaction((repositories) =>
      changeJob(repositories, jobId, async ({ job }) =>
        job.outcome === null
          ? await storeStopChoice(repositories, job, {
              stopReason: STOP_REASON.FAILED,
              afterStop: AFTER_STOP.AGAIN,
            })
          : null,
      ),
    );
    return stored ? await sendStop(this, stored.stopId, send) : await send();
  }

  async clearBed({ printerId, rev }: BedDto, actor: string) {
    return await this.send(printerId, { type: 'clear_bed', actor, bed_rev: rev });
  }

  async cancelClear({ printerId, rev }: BedDto, actor: string) {
    return await this.send(printerId, { type: 'cancel_clear', actor, bed_rev: rev });
  }

  /** An answer can send a plate back to the queue, so its hold is corrected immediately. */
  async answerCheck({ printerId, check, answer, use }: CheckAnswerDto, actor: string) {
    const response = await this.send(printerId, {
      type: 'answer_check',
      actor,
      check,
      answer,
      use: use?.map(({ filamentIndex, milligrams }) => ({
        filament_index: filamentIndex,
        milligrams,
      })),
    });
    await refreshOpenRequests(this);
    return response;
  }

  async setMaintenance({ printerId, on, note }: MaintenanceDto, actor: string) {
    await this.requireOn();
    await this.farmRepository.setMode(printerId, {
      mode: on ? 'maintenance' : 'control',
      actor,
      note: note || undefined,
    });
  }

  async setDispatch(on: boolean, actor: string) {
    await this.requireOn();
    await this.farmRepository.setDispatch(on, actor);
  }

  async assignSlot({ printerId, slot, materialId }: AssignSlotDto, actor: string) {
    await this.requireOn();
    const [printer, materials] = await Promise.all([
      this.findPrinter(printerId),
      this.printMaterialsRepository.getActive(),
    ]);
    const material = materials.find((candidate) => candidate.id === materialId);
    if (!material) throw new NotFoundError('Material not found');
    await assignSlot(this, printer, slot, material, actor);
  }

  async getCameraTicket(printerId: string): Promise<CameraTicket> {
    await this.requireOn();
    const { kind, url, expires_at } = await this.farmRepository.createStreamTicket(printerId);
    return { kind, url, expiresDate: utc(expires_at) };
  }

  async getButtons(): Promise<FarmButton[]> {
    const [buttons, { printers }] = await Promise.all([
      this.farmRepository.listButtons(),
      this.farmRepository.listPrinters(),
    ]);
    const names = new Map(printers.map((printer) => [printer.id, printer.name]));
    const liveSince = DateTime.utc().minus(BUTTON_LIVE_FOR);
    return buttons.map(({ id, printer_id, last_contact_at }) => {
      const lastContactDate = last_contact_at ? utc(last_contact_at) : null;
      return {
        id,
        printer: printer_id ? { id: printer_id, name: names.get(printer_id) ?? printer_id } : null,
        lastContactDate,
        live: lastContactDate !== null && lastContactDate > liveSince,
      };
    });
  }

  async addButton() {
    const { button, token } = await this.farmRepository.createButton();
    return { id: button.id, token };
  }

  async renewButtonToken(id: string) {
    const { button, token } = await this.farmRepository.createButtonToken(id);
    return { id: button.id, token };
  }

  async bindButton({ buttonId, printerId }: BindButtonDto) {
    await this.farmRepository.bindButton(buttonId, printerId);
  }

  async removeButton(id: string) {
    await this.farmRepository.deleteButton(id);
  }

  async identifyButton(id: string) {
    await this.farmRepository.identifyButton(id);
  }
}

export const farmService = new FarmService();
