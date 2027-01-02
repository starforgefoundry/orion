import type { components } from '$lib/server/farm/plugin-api';
import { exact, FakeOrca, materials, plate, request, rover, unmatched } from '$test/orca';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { problemText } from '../problem';
import type { SessionManager } from '../session.svelte';
import { SendManager } from './send.svelte';

type Schemas = components['schemas'];

let orca: FakeOrca;
let session: SessionManager;
let send: SendManager;
let pricedKey: string | undefined;

const nextTask = () => new Promise((resolve) => setTimeout(resolve));

async function settle() {
  await nextTask();
  if (send.priceKey === pricedKey) return;
  pricedKey = send.priceKey;
  await send.previewPrice();
  await nextTask();
}

async function open() {
  session = await orca.open();
  send = new SendManager(session);
  pricedKey = undefined;
  await send.open();
  await settle();
}

async function choose(changes: Partial<Schemas['Request']> = {}) {
  orca.openRequests = [request('Rover arm', 'Priya Nolan', changes)];
  await open();
  send.choose('Rover arm');
  await settle();
}

const submissions = () => orca.of('submit') as Schemas['Submission'][];

beforeEach(() => {
  vi.stubGlobal('location', { origin: 'https://orion.example.com' });
  orca = new FakeOrca();
});

describe('open', () => {
  it('uploads the file and keeps the changes made during the upload', async () => {
    orca.onUpload = () => {
      send.plates[1].copies = 3;
      send.plates[2].selected = false;
    };
    await open();
    expect(send.plates.map(({ name, copies, selected }) => [name, copies, selected])).toEqual([
      ['Base', 1, true],
      ['Gripper', 3, true],
      ['Joint covers', 1, false],
    ]);
    expect(send.uploading).toBe(false);
  });

  it('selects the request of the project, and keeps a selection made before', async () => {
    orca.linkedRequest = request('Rover arm', 'Priya Nolan', { hold_for_payment: false });
    await open();
    expect(send.request?.id).toBe('Rover arm');
    expect(send.holdForPayment).toBe(false);

    orca.onUpload = () => {
      send.request = request('Gear', 'Ada');
    };
    await open();
    expect(send.request?.id).toBe('Gear');
  });

  it('shows only the printers of the model of the file', async () => {
    await open();
    expect(send.printers.map(({ name }) => name)).toEqual(['P1S A', 'P1S B']);
  });

  it('signs in first, then continues', async () => {
    orca.session = { version: 1 };
    await open();
    expect(orca.calls.map(({ name }) => name).slice(0, 3)).toEqual(['session', 'plates', 'signIn']);
    expect(orca.of('upload')).toHaveLength(1);
    expect(session.identity?.name).toBe('Test Staff');
  });

  it('signs in again when Orion does not know the token any more', async () => {
    orca.problems.previewPrice = ['unauthorized'];
    await choose();
    expect(orca.of('signIn')).toHaveLength(1);
    expect(orca.of('upload')).toHaveLength(1);
    expect(send.ready).toBe(true);
  });

  it('keeps its contents when Orion does not answer, and tries again', async () => {
    orca.problems.upload = ['unavailable'];
    await open();
    send.plates[0].copies = 5;
    expect(send.failure?.problem.type).toBe('unavailable');
    expect(send.ready).toBe(false);
    await send.retry();
    expect(send.failure).toBeUndefined();
    expect(send.plates[0].copies).toBe(5);
  });

  it('does not stop when OrcaSlicer refuses the presets', async () => {
    orca.problems.syncBundle = ['failed'];
    await choose();
    expect(send.failure).toBeUndefined();
    expect(send.ready).toBe(true);
  });

  it('shows the progress of the sliced file only', async () => {
    await open();
    orca.emit('upload-progress', { file: 'sliced', percent: 62 });
    orca.emit('upload-progress', { file: 'project', percent: 10 });
    expect(send.uploadPercent).toBe(62);
  });
});

describe('filaments', () => {
  beforeEach(() => {
    orca.manifests = [
      plate(1, 'Base', 195, [exact('black', 218), unmatched('Generic PLA', '#2E6FD8', 12)]),
      plate(2, 'Gripper', 126, [exact('blue', 130)]),
    ];
  });

  it('is not ready until each filament has a material, and prices the plates that have one', async () => {
    await choose();
    expect(send.ready).toBe(false);
    expect(send.priceRequest?.plates.map(({ plate_index }) => plate_index)).toEqual([2]);
    const [base] = send.plates;
    base.choose(base.manifest!.filaments[1], materials.blue.id);
    await settle();
    expect(send.ready).toBe(true);
    expect(send.priceRequest?.plates[0].materials).toEqual([
      { filament_index: 1, material_id: materials.blue.id },
    ]);
  });

  it('ignores a plate that is not selected', async () => {
    await choose();
    send.plates[0].selected = false;
    await settle();
    expect(send.ready).toBe(true);
    expect(send.submitLabel).toBe('Send 1 plate');
  });
});

describe('price', () => {
  it('is for the full request, with the part of this send', async () => {
    const sent = { id: 'p', name: 'Arm', printer_model: 'H2S', copies: 2, status: 'done' } as const;
    orca.existing = { 'Rover arm': { milligrams: 280_000, member: true, fee: 250 } };
    await choose({ plates: [sent, { ...sent, id: 'c', status: 'canceled' }] });
    expect(send.sentPlates.map(({ id }) => id)).toEqual(['p']);
    expect(send.lines).toEqual([
      { name: '3D Print Material', detail: 'PLA, 700 g', amount: '$28.00' },
      { name: 'Additional Build Plate', detail: '4 × $1.00', amount: '$4.00' },
      { name: 'Member Discount (10%)', amount: '−$3.20' },
      { name: 'Additional Fees', amount: '$2.50' },
    ]);
    expect(send.bill?.total_cents).toBe(3130);
    expect(send.sendCents).toBe(3130 - 1348);
  });

  it('has no amount for a paid request', async () => {
    await choose({ payment_status: 'paid', quote_version: 1 });
    expect(send.free).toBe(true);
    expect(send.lines).toEqual([]);
    expect(send.canHold).toBe(false);
    expect(send.ready).toBe(true);
  });

  it('must be the price of the present selection before a send', async () => {
    await choose();
    send.plates[0].copies = 2;
    expect(send.pricePending).toBe(true);
    expect(send.ready).toBe(false);
    await settle();
    expect(send.ready).toBe(true);
  });

  it('warns when a personal print is over the budget, and the send stays possible', async () => {
    orca.budget = { limit_cents: 2000, used_cents: 1760, reserved_cents: 0, remainder_cents: 240 };
    await open();
    send.setOwner('personal');
    await settle();
    expect([send.personalCents, send.overBudget, send.ready]).toEqual([840, true, true]);
  });
});

describe('submit', () => {
  it('sends a normal request with its hold and the project file', async () => {
    await choose();
    send.plates[1].copies = 2;
    send.target = 'P1S A';
    send.holdForPayment = false;
    send.options.timelapse = true;
    await settle();
    expect(send.submitLabel).toBe('Send 4 plates');
    await send.submit();
    expect(orca.of('upload')).toEqual([
      { file: 'sliced', path: '/api/farm/v1/uploads', query: { filename: 'Rover arm.gcode.3mf' } },
      {
        file: 'project',
        path: '/api/farm/v1/requests/Rover arm/project-files',
        query: { printer_model: 'P1S', name: 'Rover arm P1S' },
      },
    ]);
    expect(orca.of('finish')).toEqual([
      {
        text: 'Sent to Orion: Base × 1, Gripper × 2, Joint covers × 1',
        link_text: 'Open Orion',
        link_url: 'https://orion.example.com/staff/print_requests/queue',
      },
    ]);
    expect(submissions()).toEqual([
      {
        submission_id: 'job-1',
        request_id: 'Rover arm',
        upload_id: 'upload-1',
        quote_version: 0,
        plates: rover.map(({ plate_index }) => ({
          plate_index,
          copies: plate_index === 2 ? 2 : 1,
          materials: [],
        })),
        target_printer_id: 'P1S A',
        hold_for_payment: false,
        options: {
          bed_leveling: true,
          flow_calibration: false,
          vibration_calibration: false,
          timelapse: true,
        },
      },
    ]);
  });

  it('sends a quote only when the staff member selects it', async () => {
    await choose({ is_quote: true });
    expect([send.quoteOpen, send.canHold, send.sendQuote]).toEqual([true, false, false]);
    send.sendQuote = true;
    await send.submit();
    expect(submissions()[0]).toMatchObject({ send_quote: true });
    expect(submissions()[0]).not.toHaveProperty('hold_for_payment');
  });

  it('sends a personal print with no request fields and no project file', async () => {
    await choose();
    send.setOwner('personal');
    await settle();
    await send.submit();
    expect(orca.of('exportProject')).toEqual([]);
    expect(Object.keys(submissions()[0]).sort()).toEqual([
      'options',
      'plates',
      'submission_id',
      'upload_id',
    ]);
  });

  it('repeats the same submission after no answer', async () => {
    orca.problems.submit = ['unavailable'];
    await choose();
    await send.submit();
    expect([send.locked, send.ready, send.submitLabel]).toEqual([true, true, 'Try again']);
    expect(orca.of('finish')).toEqual([]);
    await send.submit();
    expect(submissions()[1]).toEqual(submissions()[0]);
    expect(orca.of('exportProject')).toHaveLength(1);
  });

  it('says that the farm is off, and sends again only when the staff member does', async () => {
    orca.problems.submit = ['farm_off'];
    await choose();
    await send.submit();
    await settle();
    expect(problemText(send.failure!.problem)).toBe('The farm is off in Orion');
    expect(submissions()).toHaveLength(1);
    expect([send.locked, send.ready, send.submitLabel]).toEqual([false, true, 'Send 3 plates']);
  });

  it('shows the new price when the request changed', async () => {
    orca.problems.submit = ['quote_version_changed'];
    await choose({ quote_version: 2 });
    orca.openRequests = [request('Rover arm', 'Priya Nolan', { quote_version: 3 })];
    await send.submit();
    await settle();
    expect(send.failure?.problem.type).toBe('quote_version_changed');
    expect([send.locked, send.ready]).toEqual([false, true]);
    await send.submit();
    expect(submissions().map(({ quote_version }) => quote_version)).toEqual([2, 3]);
  });

  it('does not make plates when the project file fails', async () => {
    orca.problems.exportProject = ['failed'];
    await choose();
    await send.submit();
    expect(submissions()).toEqual([]);
    expect(send.locked).toBe(false);
    send.uploadProject = false;
    await send.submit();
    expect(submissions()).toHaveLength(1);
  });
});
