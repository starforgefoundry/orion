import { PluginError } from '$lib/server/utils/plugin-error';
import { presetName } from '$lib/server/utils/print-profiles';
import { HOLD_REASON, PRICE_KIND } from '$lib/utils/print-farm';
import { PRINT_REQUEST_STATUS } from '$lib/utils/print-request';
import { describeWithDatabase } from '$test/db';
import {
  PLATE_PRICE_CENTS,
  PRINTER,
  PURCHASE_CENTS,
  readFixture,
  STAFF,
  toStream,
  useFarm,
  type TestFarm,
} from '$test/farm';
import JSZip from 'jszip';
import { access } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrintProductService } from './print-product.service';

const PROJECT_SETTINGS = 'Metadata/project_settings.config';
// The P1S file with one filament has 42.5 g, at $40 for each kg.
const PLATE_CENTS = 170;

describeWithDatabase('PrintSubmissionService', () => {
  const current = useFarm('print_submission_service');
  let farm: TestFarm;

  beforeEach(() => {
    ({ farm } = current);
  });

  async function refusal(action: Promise<unknown>) {
    const error = await action.then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(PluginError);
    return error as PluginError;
  }

  /** The file as OrcaSlicer saves it with a hosted preset. */
  async function uploadWith(settings: { preset: string; color: string }) {
    const zip = await JSZip.loadAsync(await readFixture('p1s-one-filament'));
    const project = JSON.parse(await zip.file(PROJECT_SETTINGS)!.async('string'));
    project.filament_settings_id[0] = settings.preset;
    project.filament_colour[0] = settings.color;
    zip.file(PROJECT_SETTINGS, JSON.stringify(project));
    const contents = await zip.generateAsync({ type: 'uint8array' });
    const { plates } = await farm.submissions.upload(toStream(contents), 'part.3mf', STAFF);
    return plates[0].filaments[0];
  }

  describe('upload', () => {
    it('stores a file one time, under its hash', async () => {
      const [first, second] = [await farm.upload(), await farm.upload()];

      expect(second.upload_id).toBe(first.upload_id);
      const path = join(process.env.STORAGE_DIR!, 'print-plates', `${first.sha256}.gcode.3mf`);
      await expect(access(path)).resolves.toBeUndefined();
    });

    it('refuses a file that is not sliced', async () => {
      const upload = farm.submissions.upload(toStream(Buffer.from('solid')), 'part.stl', STAFF);

      expect((await refusal(upload)).code).toBe('invalid_file');
    });
  });

  describe('the exact match', () => {
    const hosted = () => `_local/orionfarm/${presetName(farm.material, PRINTER.model)}`;

    it('accepts the hosted preset with its color', async () => {
      expect(await uploadWith({ preset: hosted(), color: '#FF0000' })).toMatchObject({
        match: 'exact',
        material: { id: farm.material.id, sale_cents_per_kg: 4000 },
        choices: [],
      });
    });

    it.each([
      ['a different color', () => ({ preset: hosted(), color: '#FF0001' })],
      ['a preset that is not hosted', () => ({ preset: 'Generic PLA', color: '#FF0000' })],
      ['a similar name', () => ({ preset: `${hosted()} copy`, color: '#FF0000' })],
    ])('refuses %s, and offers only the same filament type', async (_, build) => {
      await farm.addMaterial({ colorName: 'White' }, 'PETG');

      const filament = await uploadWith(build());

      expect(filament.match).toBe('none');
      expect(filament.choices.map((choice) => choice.id)).toEqual([farm.material.id]);
    });

    it('needs a selection for each filament with no match', async () => {
      const upload = await farm.upload();
      const send = farm.send({
        plates: [{ plate_index: 1, copies: 1, materials: [] }],
        upload_id: upload.upload_id,
      } as never);

      expect(await refusal(send)).toMatchObject({
        code: 'no_match',
        items: [{ name: 'plates[0].filaments[0]' }],
      });
    });

    it('refuses a selected material of a different type', async () => {
      const petg = await farm.addMaterial({}, 'PETG');
      const send = farm.send({
        plates: [
          { plate_index: 1, copies: 1, materials: [{ filament_index: 0, material_id: petg.id }] },
        ],
      } as never);

      expect((await refusal(send)).code).toBe('invalid_material');
    });
  });

  describe('submit', () => {
    it('makes one job for each copy, with the name and the wanted settings', async () => {
      const request = await farm.addRequest({ projectName: 'Rover arm' });
      await farm.send({ request_id: request.id });

      const { plates } = await farm.send({
        request_id: request.id,
        copies: 2,
        target_printer_id: PRINTER.id,
      });

      expect(plates[0].jobs.map((job) => [job.copyNumber, job.farm?.position])).toEqual([
        [1, 2],
        [2, 3],
      ]);
      expect(plates[0].jobs[0].farm).toMatchObject({
        name: '2/2 Rover arm',
        printerModel: 'P1S',
        targetPrinterId: PRINTER.id,
        plannedSeconds: 7200,
        bedLeveling: true,
        flowCalibration: false,
        materials: [{ filament_index: 0, material_ref: farm.material.id, milligrams: 42_500 }],
      });
      expect(plates[0].filaments[0].selectedByEmail).toBe(STAFF);
    });

    it('saves a submission one time when it arrives two times together', async () => {
      const request = await farm.addRequest();
      const { submission } = await farm.send({ request_id: request.id, copies: 2 });
      const next = { ...submission, submission_id: crypto.randomUUID() };

      const [first, second] = await Promise.all([
        farm.submissions.submit(next, STAFF),
        farm.submissions.submit(next, STAFF),
      ]);

      expect(second).toEqual(first);
      expect(await farm.database.sql`select id from farm.job`).toHaveLength(2 + 2);
    });

    it.each<[string, () => Promise<unknown>]>([
      [
        'the farm is off',
        () => farm.repositories.settingsRepository.setSetting('farm', { enabled: false }),
      ],
      ['the target printer is absent', async () => farm.showPrinters()],
      ['the customer pays', () => farm.database.sql`update payment set status = 'processing'`],
      [
        'the request is closed',
        () => farm.database.sql`update print_request set status = 'canceled'`,
      ],
      [
        'the upload is deleted',
        () => farm.database.sql`update print_plate_file set deleted_date = now()`,
      ],
    ])('gives the saved result for a repeat while %s', async (_, change) => {
      const request = await farm.addRequest();
      const { submission, result } = await farm.send({
        request_id: request.id,
        target_printer_id: PRINTER.id,
        send_quote: true,
      });
      await change();

      expect(await farm.submissions.submit(submission, STAFF)).toEqual(result);
      expect(await farm.database.sql`select id from farm.job`).toHaveLength(1);
    });

    it('refuses a price that changed since the preview', async () => {
      const request = await farm.addRequest();

      expect(await refusal(farm.send({ request_id: request.id, quote_version: 1 }))).toMatchObject({
        code: 'quote_version_changed',
      });
    });

    it('refuses a closed request', async () => {
      const request = await farm.addRequest({ status: PRINT_REQUEST_STATUS.CANCELED });

      expect((await refusal(farm.send({ request_id: request.id }))).code).toBe('request_closed');
    });

    it('keeps the Square invoice of a request when it refuses the plates', async () => {
      const payment = await farm.database.insert.payment({
        status: 'pending',
        squareInvoiceId: 'inv-1',
      });
      const request = await farm.addRequest({ paymentId: payment.id });

      const late = await refusal(farm.send({ request_id: request.id, quote_version: 9 }));

      expect(late.code).toBe('quote_version_changed');
      expect(farm.mocks.squareRepository.cancelInvoice).not.toHaveBeenCalled();
    });

    it('does not bill the organization of an archived group code', async () => {
      const { id: organizationId } = await farm.database.insert.organization();
      await farm.database.insert.billingCode({ organizationId, code: 'OLD', archived: true });
      const request = await farm.addRequest({ billingCode: 'OLD' });

      const { result } = await farm.send({ request_id: request.id, send_quote: true });

      expect(result.plates).toMatchObject([{ hold: HOLD_REASON.PAYMENT }]);
      expect((await farm.getRequest(request.id)).payment?.organizationId).toBeNull();
    });

    it('refuses a target printer of a different model', async () => {
      const send = farm.send({ target_printer_id: 'h2s-1' });

      expect((await refusal(send)).code).toBe('wrong_target');
    });

    it('holds a plate until the payment, unless staff permit the start', async () => {
      const [waits, starts] = [await farm.addRequest(), await farm.addRequest()];

      const held = await farm.send({ request_id: waits.id });
      const free = await farm.send({ request_id: starts.id, hold_for_payment: false });

      expect(held.result.plates).toMatchObject([{ status: 'held', hold: HOLD_REASON.PAYMENT }]);
      expect(free.result.plates).toMatchObject([{ status: 'queued' }]);
    });

    it('sends the quote only when staff ask for it', async () => {
      const send = vi.mocked(farm.mocks.resendRepository.send);
      const request = await farm.addRequest({ isQuote: true });

      await farm.send({ request_id: request.id });
      expect((await farm.getRequest(request.id)).payment).toBeNull();
      expect(send).not.toHaveBeenCalled();

      const { result } = await farm.send({ request_id: request.id, send_quote: true });
      expect(result.quote_version).toBe(1);
      expect((await farm.getRequest(request.id)).payment).toMatchObject({ status: 'quote' });
      await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    });
  });

  describe('price preview', () => {
    async function preview(requestId?: string, copies = 1) {
      const { upload_id } = await farm.upload();
      const materials = [{ filament_index: 0, material_id: farm.material.id }];
      return await farm.submissions.previewPrice(
        { request_id: requestId, upload_id, plates: [{ plate_index: 1, copies, materials }] },
        STAFF,
      );
    }

    it('shows the price that the send then makes', async () => {
      const request = await farm.addRequest();

      const shown = await preview(request.id, 2);
      await farm.send({ request_id: request.id, copies: 2, send_quote: true });

      expect(shown).toMatchObject({
        priced: true,
        send_cents: 2 * PLATE_CENTS + PLATE_PRICE_CENTS,
      });
      expect((await farm.getRequest(request.id)).payment?.total).toBe(shown.bill?.total_cents);
    });

    it('shows no price after the payment', async () => {
      const payment = await farm.database.insert.payment({ status: 'paid', total: 500 });
      const request = await farm.addRequest({ paymentId: payment.id });

      expect(await preview(request.id)).toMatchObject({ priced: false, send_cents: 0 });
      const { plates } = await farm.send({ request_id: request.id });
      expect(plates[0].plate.quoteVersion).toBeNull();
    });

    it('shows a personal print at purchase cost, and warns over the budget', async () => {
      await farm.repositories.printBudgetRepository.add({
        staffEmail: STAFF,
        kind: 'limit',
        limitCents: 40,
        actorEmail: STAFF,
      });

      // 42.5 g at the purchase cost is 47 cents.
      expect(await preview()).toMatchObject({
        personal: {
          cost_cents: Math.round(42.5 * (PURCHASE_CENTS / 1000)),
          over_budget: true,
          budget: { limit_cents: 40, used_cents: 0, remainder_cents: 40 },
        },
      });
    });
  });

  it('keeps the price of a plate when staff change the product price', async () => {
    const request = await farm.addRequest();
    await farm.send({ request_id: request.id, send_quote: true });
    await farm
      .service(PrintProductService)
      .setPrice(
        { productId: farm.material.productId, kind: PRICE_KIND.SALE, centsPerKg: 8000 },
        STAFF,
      );

    await farm.send({ request_id: request.id });

    const { payment } = await farm.getRequest(request.id);
    expect(payment?.lineItems.map((item) => item.unitAmount)).toEqual([
      PLATE_CENTS,
      2 * PLATE_CENTS,
      PLATE_PRICE_CENTS,
    ]);
    expect(payment?.quoteVersion).toBe(2);
  });

  it('gives each printer model its own newest project file', async () => {
    const request = await farm.addRequest();
    const upload = (printer_model: string) =>
      farm.submissions.uploadProjectFile(
        request.id,
        { printer_model, name: 'Rover' },
        toStream(Buffer.from(printer_model)),
        STAFF,
      );
    for (const model of ['P1S', 'P1S', 'H2S']) await upload(model);

    const { requests } = await farm.submissions.listRequests('');

    expect(
      requests[0].project_files.map((file) => [file.printer_model, file.version]).toSorted(),
    ).toEqual([
      ['H2S', 1],
      ['P1S', 2],
    ]);
  });

  it('stores a project file with a long name in a different alphabet', async () => {
    const request = await farm.addRequest();

    await farm.submissions.uploadProjectFile(
      request.id,
      { printer_model: 'P1S', name: '机'.repeat(100) },
      toStream(Buffer.from('project')),
      STAFF,
    );

    const [file] = await farm.repositories.printPlateFileRepository.getProjectFiles([request.id]);
    const name = basename(file.fileKey);
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(255);
    expect(name).toMatch(/^机+ v1\.3mf$/);
  });

  it('accepts no file and no plate while the farm is off', async () => {
    const request = await farm.addRequest();
    const { submission } = await farm.send({ request_id: request.id });
    await farm.repositories.settingsRepository.setSetting('farm', { enabled: false });
    const project = { printer_model: 'P1S', name: 'Rover' };
    const body = () => toStream(Buffer.from('project'));

    for (const send of [
      () => farm.submissions.submit({ ...submission, submission_id: crypto.randomUUID() }, STAFF),
      () => farm.submissions.upload(body(), 'part.3mf', STAFF),
      () => farm.submissions.uploadProjectFile(request.id, project, body(), STAFF),
    ]) {
      await expect(send()).rejects.toMatchObject({ code: 'farm_off', status: 409 });
    }
  });
});
