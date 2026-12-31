import { PRINTER_STATUS } from '$lib/remotes/dtos/print-farm.dto';
import type { FarmPrint, FarmPrinter } from '$lib/server/repositories/farm.repository';
import { FarmOfflineError } from '$lib/server/repositories/farm.repository';
import { AFTER_STOP, PLATE_STATUS, STOP_REASON } from '$lib/utils/print-farm';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { describeWithDatabase } from '$test/db';
import { farmPrinter, PRINTER, STAFF, useFarm, type TestFarm } from '$test/farm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FarmService } from './farm.service';
import { PrintMaterialsService } from './print-materials.service';
import { PrintQueueService } from './print-queue.service';
import { PrintRequestService } from './print-request.service';

const AT = '2026-12-26T10:00:00Z';
const bed = (state: FarmPrinter['bed']['state']) => ({
  state,
  rev: 3,
  changed_at: AT,
  actor: STAFF,
});

function print(overrides: Partial<FarmPrint> = {}): FarmPrint {
  return {
    id: 'print-1',
    printer_id: PRINTER.id,
    name: 'Bracket',
    state: 'printing',
    started_at: AT,
    end_uncertain: false,
    percent: 40,
    slot_map: [],
    use: [],
    ...overrides,
  };
}

function slot(index: number, materialRef?: string): FarmPrinter['slots'][number] {
  return {
    slot: index,
    ams_id: index === 254 ? 255 : 0,
    tray_id: index,
    state: materialRef ? 'assigned' : 'loaded_unknown',
    material_ref: materialRef,
    setting_written: true,
  };
}

const ERROR: FarmPrinter['errors'][number] = {
  id: 'error-1',
  source: 'hms',
  code: '0300_0100',
  level: 'stop',
  state: 'active',
  text: 'Heatbed error',
  raised_at: AT,
  actions: [{ id: 'stop', label: 'Stop' }],
};

describeWithDatabase('FarmService', () => {
  const current = useFarm('farm_service');
  let farm: TestFarm;
  let sut: FarmService;

  beforeEach(() => {
    ({ farm } = current);
    sut = farm.service(FarmService);
    farm.mocks.farmRepository.setSlot.mockResolvedValue({} as never);
  });

  it.each<[string, Partial<FarmPrinter>]>([
    [PRINTER_STATUS.IDLE, {}],
    [PRINTER_STATUS.PRINTING, { state: 'printing', print: print() }],
    [PRINTER_STATUS.PAUSED, { state: 'paused', print: print({ state: 'paused' }) }],
    [PRINTER_STATUS.CLEAR_BED, { bed: bed('needs_clear') }],
    [PRINTER_STATUS.ON_BED, { bed: bed('occupied'), last_print: print({ job_id: 'job-1' }) }],
    [PRINTER_STATUS.MAINTENANCE, { mode: 'maintenance' }],
    [PRINTER_STATUS.ERROR, { errors: [ERROR], state: 'paused' }],
    [
      PRINTER_STATUS.CHECK,
      {
        checks: [{ reason: 'print_unknown', raised_at: AT, answers: ['failed'] }],
        errors: [ERROR],
      },
    ],
    [PRINTER_STATUS.STALE, { report_age_ms: 10_000 }],
    [PRINTER_STATUS.OFFLINE, { connection: 'disconnected', not_live_ms: 60_000 }],
  ])('shows the status %s', async (status, printer) => {
    farm.showPrinters(farmPrinter(printer));

    const { printers } = await sut.getFarm();

    expect(printers[0].status).toBe(status);
  });

  it('sends no command while the farm is off', async () => {
    await farm.repositories.settingsRepository.setSetting('farm', { enabled: false });

    await expect(sut.setDispatch(true, STAFF)).rejects.toThrow('The farm is off');
    await expect(sut.clearBed({ printerId: PRINTER.id, rev: 3 }, STAFF)).rejects.toThrow(
      'The farm is off',
    );
    expect(farm.mocks.farmRepository.command).not.toHaveBeenCalled();
  });

  it('turns the farm on only when OrionFarm answers', async () => {
    const enabled = async () =>
      (await farm.repositories.settingsRepository.getSetting('farm')).enabled;
    farm.mocks.farmRepository.setDispatch.mockResolvedValue(undefined as never);
    await sut.setEnabled(false, STAFF);

    farm.mocks.farmRepository.isHealthy.mockResolvedValue(false);
    await expect(sut.setEnabled(true, STAFF)).rejects.toThrow(FarmOfflineError);
    expect(await enabled()).toBe(false);

    farm.mocks.farmRepository.isHealthy.mockResolvedValue(true);
    await sut.setEnabled(true, STAFF);
    expect(await enabled()).toBe(true);

    farm.mocks.farmRepository.setDispatch.mockRejectedValue(new FarmOfflineError());
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await sut.setEnabled(false, STAFF);
    expect(farm.mocks.farmRepository.setDispatch).toHaveBeenLastCalledWith(false, STAFF);
    expect(await enabled()).toBe(false);
  });

  it('shows that OrionFarm does not answer', async () => {
    farm.mocks.farmRepository.listPrinters.mockRejectedValue(new FarmOfflineError());

    expect(await sut.getFarm()).toMatchObject({ enabled: true, online: false, printers: [] });
  });

  it('joins the print on a printer with its plate', async () => {
    const job = await farm.sendJob();
    await farm.start(job.id);
    const { printId } = await farm.getJob(job.id);
    farm.showPrinters(
      farmPrinter({
        state: 'paused',
        print: print({ id: printId!, job_id: job.id, state: 'paused' }),
      }),
    );

    const { printers } = await sut.getFarm();

    expect(printers[0].print?.job).toMatchObject({
      id: job.id,
      status: PLATE_STATUS.PAUSED,
      percent: 40,
      owner: { kind: 'staff', staff: { email: STAFF } },
    });
  });

  it('shows the materials that no printer has', async () => {
    const job = await farm.sendJob();
    await farm.database.sql`update farm.job set waiting_reason = 'needs_material'`;
    farm.showPrinters(farmPrinter({ slots: [slot(0)] }));

    const { queued } = await farm.service(PrintQueueService).getQueue();

    expect(queued).toMatchObject([
      { id: job.id, waiting: { reason: 'needs_material', missing: [{ id: farm.material.id }] } },
    ]);
  });

  it('prints the plate again after "Stop" on an error', async () => {
    const job = await farm.sendJob();
    await farm.start(job.id);
    const { printId } = await farm.getJob(job.id);
    farm.showPrinters(
      farmPrinter({ print: print({ id: printId!, job_id: job.id }), errors: [ERROR] }),
    );

    await sut.sendErrorAction(
      { printerId: PRINTER.id, errorId: 'error-1', action: 'stop', printId: printId! },
      STAFF,
    );

    expect(await farm.getJob(job.id)).toMatchObject({
      stopReason: STOP_REASON.FAILED,
      afterStop: AFTER_STOP.AGAIN,
    });
  });

  it('does not stop a print of a plate with no choice', async () => {
    const job = await farm.sendJob();
    await farm.start(job.id);
    const { printId } = await farm.getJob(job.id);
    farm.showPrinters(farmPrinter({ print: print({ id: printId!, job_id: job.id }) }));

    await expect(
      sut.stopPrint({ printerId: PRINTER.id, printId: printId! }, STAFF),
    ).rejects.toThrow('has a plate');
  });

  it('stops a print whose job staff canceled before the printer showed it', async () => {
    const { id } = await farm.addRequest({ holdForPayment: false });
    const job = await farm.sendJob({ request_id: id });
    await farm.setRunState(job.id, 'review');
    await farm
      .service(PrintRequestService)
      .updatePrintRequestStatus(id, { status: PRINT_REQUEST_STATUS.CANCELED }, STAFF);
    await farm.start(job.id);
    const printId = (await farm.getJob(job.id)).printId!;
    farm.showPrinters(farmPrinter({ print: print({ id: printId, job_id: job.id }) }));

    await sut.stopPrint({ printerId: PRINTER.id, printId }, STAFF);
    await sut.sendErrorAction(
      { printerId: PRINTER.id, errorId: 'error-1', action: 'stop', printId },
      STAFF,
    );

    const { command } = farm.mocks.farmRepository;
    expect(command.mock.calls.map(([, { type }]) => type)).toEqual(['stop', 'error_action']);
    expect((await farm.getJob(job.id)).stopReason).toBeNull();
  });

  describe('slots', () => {
    const setting = {
      filament_id: 'GFA00',
      type: 'PLA',
      color: 'FF0000FF',
      nozzle_temp_min: 190,
      nozzle_temp_max: 230,
    };

    it('sends the material with the setting of its preset', async () => {
      await sut.assignSlot({ printerId: PRINTER.id, slot: 2, materialId: farm.material.id }, STAFF);

      expect(farm.mocks.farmRepository.setSlot).toHaveBeenCalledWith(PRINTER.id, 2, {
        actor: STAFF,
        material_ref: farm.material.id,
        setting,
      });
    });

    it('sends the scanned cards to the AMS slots, and leaves an empty slot as it is', async () => {
      await farm.database.sql`update print_material set tag_id = 'A1B2C3D4'`;
      farm.showPrinters(farmPrinter({ name: 'SF 01', slots: [slot(254), slot(0), slot(1)] }));

      await farm
        .service(PrintMaterialsService)
        .updateAMS('SF-01', { filaments: ['EMPTY---', 'A1B2C3D4'] }, STAFF);

      expect(farm.mocks.farmRepository.setSlot).toHaveBeenCalledExactlyOnceWith(
        PRINTER.id,
        1,
        expect.objectContaining({ material_ref: farm.material.id }),
      );
    });
  });
});
