import type {
  FarmJobView,
  FarmMaterial,
  PlateView,
  PrinterSlotView,
  PrinterView,
} from '$lib/remotes/dtos/print-farm.dto';
import { DateTime } from 'luxon';
import { newId } from './id';

const NOW = DateTime.fromISO('2026-12-27T12:00:00-06:00', { setZone: true });

export function farmMaterial(overrides: Partial<FarmMaterial> = {}): FarmMaterial {
  return {
    id: newId(),
    productId: newId(),
    vendor: 'Generic',
    materialType: 'PLA',
    colorName: 'Red',
    colorHex: '#FF0000',
    ...overrides,
  };
}

export function farmJob(overrides: Partial<FarmJobView> = {}): FarmJobView {
  return {
    id: newId(),
    plateId: newId(),
    plateName: 'Bracket',
    copyNumber: 1,
    copies: 1,
    owner: {
      kind: 'request',
      requestId: 'request-1',
      projectName: 'Shelf',
      customerName: 'Jordan Smith',
    },
    status: 'queued',
    hold: null,
    waiting: null,
    problem: null,
    printerModel: 'P1S',
    target: null,
    printer: null,
    printId: null,
    percent: null,
    plannedSeconds: 3600,
    filaments: [],
    pictureUrl: null,
    fileDeleted: false,
    isReprint: false,
    afterStop: null,
    outcome: null,
    outcomeActor: null,
    startedDate: null,
    endedDate: null,
    actions: [],
    ...overrides,
  };
}

export function farmFilament(material: FarmMaterial): FarmJobView['filaments'][number] {
  return { filamentIndex: 1, material, milligrams: 10_000, selectedBy: null, used: null };
}

export function farmSlot(overrides: Partial<PrinterSlotView> = {}): PrinterSlotView {
  return {
    slot: 0,
    amsId: 0,
    trayId: 0,
    state: 'empty',
    material: null,
    reported: null,
    settingWritten: true,
    ...overrides,
  };
}

export function farmPrinter(overrides: Partial<PrinterView> = {}): PrinterView {
  return {
    id: 'p1s-1',
    name: 'P1S 1',
    model: 'P1S',
    status: 'idle',
    mode: 'control',
    modeActor: '',
    modeNote: '',
    modeDate: NOW,
    maintenanceAfterPrint: false,
    lastReportDate: NOW,
    print: null,
    transfer: null,
    bed: {
      state: 'clear',
      rev: 1,
      changedDate: NOW,
      actor: '',
      clearSecondsLeft: null,
      nextJob: null,
      lastPrint: null,
    },
    checks: [],
    errors: [],
    slots: [],
    ...overrides,
  };
}

export function farmPrint(
  overrides: Partial<NonNullable<PrinterView['print']>> = {},
): NonNullable<PrinterView['print']> {
  return {
    id: newId(),
    name: 'Bracket',
    job: null,
    percent: 50,
    layer: 10,
    totalLayers: 20,
    remainingSeconds: 600,
    stage: 'Printing',
    startedDate: NOW,
    ...overrides,
  };
}

export function plateView(overrides: Partial<PlateView> = {}): PlateView {
  return {
    id: newId(),
    plateIndex: 1,
    name: 'Bracket',
    printerModel: 'P1S',
    copies: 1,
    status: 'queued',
    hold: null,
    brim: false,
    priced: true,
    plannedSeconds: 3600,
    filaments: [],
    pictureUrl: null,
    fileDeleted: false,
    sentBy: { email: 'staff@example.com', name: 'Dev User' },
    jobs: [],
    ...overrides,
  };
}
