import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
// Relative imports: SvelteKit's $lib alias is not available to Node scripts.
import { readSlicedFile } from '../src/lib/server/utils/sliced-file.ts';
import { PAYMENT_STATUS, PAYMENT_TYPE, type PaymentStatus } from '../src/lib/utils/billing.ts';
import {
  BUDGET_KIND,
  JOB_OUTCOME,
  LEDGER_ACCOUNT,
  OUTCOME_SOURCE,
  PRESET_KIND,
  PRICE_KIND,
  RUN_STATE,
  USE_SOURCE,
  type JobOutcome,
  type SlicedPlate,
} from '../src/lib/utils/print-farm.ts';
import { materialLabel } from '../src/lib/utils/print-materials.ts';
import { plateBill, type PrintPricing } from '../src/lib/utils/print-pricing.ts';
import { PRINT_REQUEST_STATUS, type PrintRequestStatus } from '../src/lib/utils/print-request.ts';
import { daysAgo, insertPayment, writeStorageFile, type Transaction } from './seed-utils.ts';

const SYSTEM = 'system';
const GENERIC = 'Generic';
const PRINT_OPTIONS = {
  bedLeveling: true,
  flowCalibration: false,
  vibrationCalibration: false,
  timelapse: false,
};

const PRICES = {
  PLA: { sale: 4000, purchase: 1100 },
  PETG: { sale: 4000, purchase: 1100 },
  TPU: { sale: 8000, purchase: 2000 },
  ASA: { sale: 6500, purchase: 1900 },
};
type BaseType = keyof typeof PRICES;

const PRODUCTS: { vendor: string; type: string; base: BaseType }[] = [
  { vendor: 'Bambu Lab', type: 'PLA Basic', base: 'PLA' },
  { vendor: 'Bambu Lab', type: 'PLA Matte', base: 'PLA' },
  { vendor: 'Bambu Lab', type: 'PLA Silk', base: 'PLA' },
  { vendor: 'Bambu Lab', type: 'PETG HF', base: 'PETG' },
  { vendor: 'Bambu Lab', type: 'TPU 95A HF', base: 'TPU' },
  { vendor: 'Bambu Lab', type: 'ASA', base: 'ASA' },
  { vendor: GENERIC, type: 'PLA', base: 'PLA' },
  { vendor: GENERIC, type: 'PETG', base: 'PETG' },
];

/** The materials that the sliced files of `src/test/sliced-files` use. */
const SLICED_MATERIALS: { base: BaseType; color: string; hex: string; filamentId: string }[] = [
  { base: 'PLA', color: 'Red', hex: '#FF0000', filamentId: 'GFL99' },
  { base: 'PLA', color: 'Blue', hex: '#0000FF', filamentId: 'GFL99' },
  { base: 'PLA', color: 'Black', hex: '#000000', filamentId: 'GFL99' },
  { base: 'PETG', color: 'White', hex: '#FFFFFF', filamentId: 'GFG99' },
];

const PRINTERS = [
  {
    id: 'p1s-1',
    name: 'P1S 1',
    model: 'P1S',
    machine: 'Bambu Lab P1S 0.4 nozzle',
    process: 'X1C',
    filament: '',
  },
  {
    id: 'h2s-1',
    name: 'H2S 1',
    model: 'H2S',
    machine: 'Bambu Lab H2S 0.4 nozzle',
    process: 'H2S',
    filament: ' @BBL H2S',
  },
];

type SeedFile = {
  id: string;
  sha256: string;
  printerModel: string;
  contents: Buffer;
  plates: SlicedPlate[];
};
type SeedJob = { outcome?: JobOutcome; endedDaysAgo?: number; part?: number; again?: SeedJob };
type SeedSend = { file: SeedFile; copies: SeedJob[]; plates?: number[] };
type Owner = { requestId: string; project: string; hold: boolean } | { email: string };

const DONE: SeedJob = { outcome: JOB_OUTCOME.DONE };
const WAITING: SeedJob = {};

/** Every product with its present prices, by material type. */
export async function seedProducts(tx: Transaction) {
  const ids = new Map<string, string>();
  for (const { vendor, type, base } of PRODUCTS) {
    const id = randomUUID();
    ids.set(type, id);
    await tx`
      INSERT INTO print_filament_product (id, vendor, material_type, base_type)
      VALUES (${id}, ${vendor}, ${type}, ${base})`;
    for (const kind of Object.values(PRICE_KIND)) {
      await tx`
        INSERT INTO print_filament_price (id, product_id, kind, cents_per_kg, created_date, actor_email)
        VALUES (${randomUUID()}, ${id}, ${kind}, ${PRICES[base][kind]}, ${daysAgo(60)}, ${SYSTEM})`;
    }
  }
  return ids;
}

class FarmSeed {
  private readonly materials = new Map<string, { id: string; base: BaseType; label: string }>();
  private readonly tx: Transaction;
  private readonly pricing: PrintPricing;
  private readonly actor: string;
  private position = 0;

  constructor(tx: Transaction, pricing: PrintPricing, actor: string) {
    this.tx = tx;
    this.pricing = pricing;
    this.actor = actor;
  }

  private materialOf({ filamentType, colorHex }: SlicedPlate['filaments'][number]) {
    return this.materials.get(`${filamentType} ${colorHex}`)!;
  }

  async addMaterials() {
    for (const { base, color, hex, filamentId } of SLICED_MATERIALS) {
      const id = randomUUID();
      const label = materialLabel({ materialType: base, colorName: color });
      this.materials.set(`${base} ${hex}`, { id, base, label });
      await this.tx`
        INSERT INTO print_material (id, available, archived, filament_id, vendor, material_type, color_name, color_hex, product_id)
        SELECT ${id}, true, false, ${filamentId}, vendor, material_type, ${color}, ${hex}, id
        FROM print_filament_product WHERE vendor = ${GENERIC} AND material_type = ${base}`;
      for (const { model, filament } of PRINTERS) {
        await this.addProfile(PRESET_KIND.FILAMENT, `${GENERIC} ${base} ${color} ${model}`, model, {
          materialId: id,
          parent: `Generic ${base}${filament}`,
          settings: { filament_type: [base], filament_id: filamentId },
        });
      }
    }
  }

  async addPrinters() {
    for (const { id, model, machine, process } of PRINTERS) {
      await this.tx`INSERT INTO farm.printer (id) VALUES (${id}) ON CONFLICT DO NOTHING`;
      await this.addProfile(PRESET_KIND.MACHINE, `Farm ${model} Printer`, model, {
        parent: machine,
        settings: {},
      });
      await this.addProfile(PRESET_KIND.PROCESS, `Farm ${model} Process`, model, {
        parent: `0.20mm Standard @BBL ${process}`,
        settings: { brim_type: 'no_brim' },
      });
    }
  }

  private async addProfile(
    kind: string,
    name: string,
    model: string,
    preset: { materialId?: string; parent: string; settings: Record<string, string | string[]> },
  ) {
    await this.tx`
      INSERT INTO print_profile (id, kind, name, printer_model, material_id, parent_name, settings, updated_date, actor_email)
      VALUES (${randomUUID()}, ${kind}, ${name}, ${model}, ${preset.materialId ?? null}, ${preset.parent},
        ${this.tx.json(preset.settings)}, ${daysAgo(10)}, ${this.actor})`;
  }

  async addFile(name: string): Promise<SeedFile> {
    const url = new URL(`../src/test/sliced-files/${name}.gcode.3mf`, import.meta.url);
    const contents = await readFile(url);
    const { plates, pictures, printerModel, nozzle } = await readSlicedFile(fileURLToPath(url));
    const sha256 = createHash('sha256').update(contents).digest('hex');
    const id = randomUUID();
    await writeStorageFile(`print-plates/${sha256}.gcode.3mf`, contents);
    for (const [index, picture] of pictures) {
      await writeStorageFile(`print_plate_pictures/${sha256}/${index}.png`, picture);
    }
    await this.tx`
      INSERT INTO print_plate_file (id, sha256, size_bytes, file_name, printer_model, nozzle, plates, actor_email, created_date)
      VALUES (${id}, ${sha256}, ${contents.length}, ${`${name}.3mf`}, ${printerModel}, ${nozzle},
        ${this.tx.json(plates)}, ${this.actor}, ${daysAgo(8)})`;
    return { id, sha256, printerModel, contents, plates };
  }

  async addProjectFile(requestId: string, project: string, file: SeedFile) {
    const id = randomUUID();
    const key = await writeStorageFile(
      `print_project_files/${requestId}/${id}/${project} v1.3mf`,
      file.contents,
    );
    await this.tx`
      INSERT INTO print_project_file (id, print_request_id, printer_model, name, file_key, version, actor_email, created_date)
      VALUES (${id}, ${requestId}, ${file.printerModel}, ${project}, ${key}, 1, ${this.actor}, ${daysAgo(2)})`;
  }

  /** A request with its plates. `payment` is the state of the quote or bill, if staff sent one. */
  async addRequest(
    project: string,
    request: {
      status: PrintRequestStatus;
      payment?: PaymentStatus;
      isQuote?: boolean;
      sends: SeedSend[];
    },
  ) {
    const id = randomUUID();
    const { status, payment, isQuote = false, sends } = request;
    const customer = { name: 'Jordan Smith', email: 'jordan.smith@example.com' };
    const paymentId = payment
      ? await insertPayment(this.tx, {
          type: PAYMENT_TYPE.PRINT_REQUEST,
          status: payment,
          customerName: customer.name,
          customerEmail: customer.email,
          bill: this.bill(sends),
          issuedDaysAgo: 2,
        })
      : null;
    const material = this.materialOf(sends[0].file.plates[0].filaments[0]);
    await this.tx`
      INSERT INTO print_request (id, "submissionDate", email, customer_name, project_name, status, is_quote,
        material, special_requests, payment_id, buildplate_count, material_cost)
      VALUES (${id}, ${daysAgo(3)}, ${customer.email}, ${customer.name}, ${project}, ${status}, ${isQuote},
        ${material.id}, '', ${paymentId}, 1, 0)`;
    const hold = payment !== PAYMENT_STATUS.PAID;
    for (const send of sends) {
      await this.addSend({ requestId: id, project, hold }, send);
      await this.addProjectFile(id, project, send.file);
    }
  }

  private bill(sends: SeedSend[]) {
    const plates = sends.flatMap(({ file, copies, plates: used }) =>
      platesOf(file, used).map((plate) => ({ plate, copies: copies.length })),
    );
    return plateBill(
      {
        buildPlates: plates.reduce((total, { copies }) => total + copies, 0),
        isMember: false,
        billedToOrganization: false,
        filaments: plates.flatMap(({ plate, copies }) =>
          plate.filaments.map((filament) => ({
            materialId: this.materialOf(filament).id,
            label: this.materialOf(filament).label,
            milligrams: filament.milligrams * copies,
            centsPerKg: PRICES[this.materialOf(filament).base].sale,
          })),
        ),
      },
      this.pricing,
    );
  }

  async addSend(owner: Owner, { file, copies, plates }: SeedSend) {
    const submissionId = randomUUID();
    for (const plate of platesOf(file, plates)) {
      const plateId = randomUUID();
      const isRequest = 'requestId' in owner;
      await this.tx`
        INSERT INTO print_plate (id, plate_file_id, plate_index, name, print_request_id, owner_email, copies,
          planned_seconds, brim, options, quote_version, submission_id, actor_email, created_date)
        VALUES (${plateId}, ${file.id}, ${plate.plateIndex}, ${plate.name}, ${isRequest ? owner.requestId : null},
          ${isRequest ? null : owner.email}, ${copies.length}, ${plate.seconds}, ${plate.brim},
          ${this.tx.json(PRINT_OPTIONS)}, ${isRequest ? 1 : null}, ${submissionId},
          ${isRequest ? this.actor : owner.email}, ${daysAgo(8)})`;
      for (const filament of plate.filaments) {
        const { id, base } = this.materialOf(filament);
        await this.tx`
          INSERT INTO print_plate_filament (plate_id, filament_index, material_id, selected_by_email, milligrams,
            sale_cents_per_kg, purchase_cents_per_kg)
          VALUES (${plateId}, ${filament.filamentIndex}, ${id}, ${this.actor}, ${filament.milligrams},
            ${PRICES[base].sale}, ${PRICES[base].purchase})`;
      }
      for (const [index, job] of copies.entries()) {
        await this.addJob({ owner, file, plate, plateId, copyNumber: index + 1 }, job);
      }
    }
  }

  private async addJob(
    context: {
      owner: Owner;
      file: SeedFile;
      plate: SlicedPlate;
      plateId: string;
      copyNumber: number;
    },
    job: SeedJob,
    reprintOf: string | null = null,
  ) {
    const { owner, file, plate, plateId, copyNumber } = context;
    const { outcome = null, endedDaysAgo = 1, part = 1 } = job;
    const id = randomUUID();
    const printer = PRINTERS.find((candidate) => candidate.model === file.printerModel)!;
    const printId = outcome && randomUUID();
    await this.tx`
      INSERT INTO print_job (id, plate_id, copy_number, reprint_of_job_id, print_id, printer_id, printer_name,
        started_date, ended_date, outcome, outcome_source, percent, created_date)
      VALUES (${id}, ${plateId}, ${copyNumber}, ${reprintOf}, ${printId}, ${outcome && printer.id},
        ${outcome && printer.name}, ${outcome && daysAgo(endedDaysAgo + 0.1)}, ${outcome && daysAgo(endedDaysAgo)},
        ${outcome}, ${outcome && OUTCOME_SOURCE.PRINTER}, ${outcome && Math.round(part * 100)},
        ${daysAgo(outcome ? endedDaysAgo + 0.2 : 0)})`;
    const materials = plate.filaments.map((filament) => ({
      filament_index: filament.filamentIndex,
      material_ref: this.materialOf(filament).id,
      milligrams: filament.milligrams,
    }));
    this.position += 1;
    await this.tx`
      INSERT INTO farm.job (id, file_path, file_sha256, plate_index, name, printer_model, materials,
        planned_seconds, position, hold, run_state, printer_id)
      VALUES (${id}, ${`${file.sha256}.gcode.3mf`}, ${file.sha256}, ${plate.plateIndex},
        ${'project' in owner ? owner.project : plate.name}, ${file.printerModel}, ${this.tx.json(materials)},
        ${plate.seconds}, ${this.position}, ${!outcome && 'hold' in owner && owner.hold},
        ${outcome ? RUN_STATE.ENDED : RUN_STATE.WAITING}, ${outcome && printer.id})`;

    if (outcome && printId) {
      for (const filament of plate.filaments) {
        const { id: materialId, base } = this.materialOf(filament);
        const milligrams = Math.round(filament.milligrams * part);
        await this.tx`
          INSERT INTO print_job_use (job_id, print_id, filament_index, material_id, milligrams, source)
          VALUES (${id}, ${printId}, ${filament.filamentIndex}, ${materialId}, ${milligrams},
            ${part < 1 ? USE_SOURCE.PERCENT : USE_SOURCE.SLICER})`;
        await this.tx`
          INSERT INTO filament_ledger (id, created_date, material_id, milligrams, account, reason,
            print_request_id, staff_email, job_id, print_id, purchase_cents_per_kg, actor)
          VALUES (${randomUUID()}, ${daysAgo(endedDaysAgo)}, ${materialId}, ${milligrams},
            ${accountOf(owner, outcome)}, ${`Print ${outcome}`}, ${'requestId' in owner ? owner.requestId : null},
            ${accountOf(owner, outcome) === LEDGER_ACCOUNT.STAFF && 'email' in owner ? owner.email : null},
            ${id}, ${printId}, ${PRICES[base].purchase}, ${SYSTEM})`;
      }
    }
    if (job.again) await this.addJob(context, job.again, id);
  }

  async addLimit(email: string, limitCents: number) {
    await this.tx`
      INSERT INTO staff_print_budget (id, staff_email, kind, limit_cents, created_date, actor_email)
      VALUES (${randomUUID()}, ${email}, ${BUDGET_KIND.LIMIT}, ${limitCents}, ${daysAgo(30)}, ${this.actor})`;
  }
}

function platesOf(file: SeedFile, used?: number[]) {
  return file.plates.filter((plate) => !used || used.includes(plate.plateIndex));
}

function accountOf(owner: Owner, outcome: JobOutcome) {
  if (outcome === JOB_OUTCOME.FAILED) return LEDGER_ACCOUNT.WASTE;
  if ('email' in owner) return LEDGER_ACCOUNT.STAFF;
  return outcome === JOB_OUTCOME.DONE ? LEDGER_ACCOUNT.REQUEST : LEDGER_ACCOUNT.WASTE;
}

/** Plates in each state that needs no OrionFarm: held, queued, failed, stopped and done. */
export async function seedFarm(
  tx: Transaction,
  { pricing, staff }: { pricing: PrintPricing; staff: string[] },
) {
  const [owner, other] = staff;
  const seed = new FarmSeed(tx, pricing, owner);
  await seed.addMaterials();
  await seed.addPrinters();
  const bracket = await seed.addFile('p1s-one-filament');
  const sign = await seed.addFile('p1s-two-filaments');
  const box = await seed.addFile('h2s-three-plates');
  const vase = await seed.addFile('h2s-one-filament');

  await seed.addRequest('Farm - Quote with Three Plates', {
    status: PRINT_REQUEST_STATUS.IN_QUEUE,
    payment: PAYMENT_STATUS.QUOTE,
    isQuote: true,
    sends: [{ file: box, copies: [WAITING] }],
  });
  await seed.addRequest('Farm - Paid', {
    status: PRINT_REQUEST_STATUS.IN_QUEUE,
    payment: PAYMENT_STATUS.PAID,
    sends: [{ file: sign, copies: [WAITING, WAITING] }],
  });
  await seed.addRequest('Farm - Unpaid', {
    status: PRINT_REQUEST_STATUS.IN_QUEUE,
    payment: PAYMENT_STATUS.PENDING,
    sends: [{ file: vase, copies: [WAITING] }],
  });
  await seed.addRequest('Farm - Two Printer Models', {
    status: PRINT_REQUEST_STATUS.IN_QUEUE,
    sends: [
      { file: bracket, copies: [WAITING] },
      { file: box, copies: [WAITING], plates: [1] },
    ],
  });
  await seed.addRequest('Farm - Printing Again', {
    status: PRINT_REQUEST_STATUS.PRINTING,
    payment: PAYMENT_STATUS.PAID,
    sends: [
      {
        file: bracket,
        copies: [
          DONE,
          { outcome: JOB_OUTCOME.FAILED, part: 0.4, again: WAITING },
          { outcome: JOB_OUTCOME.STOPPED, part: 0.2 },
        ],
      },
    ],
  });

  await seed.addRequest('Farm - Bracket Set', {
    status: PRINT_REQUEST_STATUS.PRINTING,
    payment: PAYMENT_STATUS.PAID,
    sends: [{ file: bracket, copies: [DONE, WAITING, WAITING, WAITING, WAITING, WAITING] }],
  });
  await seed.addRequest('Farm - Storage Boxes', {
    status: PRINT_REQUEST_STATUS.IN_QUEUE,
    payment: PAYMENT_STATUS.PAID,
    sends: [{ file: box, copies: [WAITING, WAITING] }],
  });
  await seed.addRequest('Farm - All Plates Done', {
    status: PRINT_REQUEST_STATUS.PRINTING,
    payment: PAYMENT_STATUS.PAID,
    sends: [{ file: bracket, copies: [DONE, DONE] }],
  });

  await seed.addSend({ email: owner }, { file: sign, copies: [DONE, WAITING] });
  await seed.addSend(
    { email: owner },
    { file: vase, copies: [{ outcome: JOB_OUTCOME.STOPPED, part: 0.5, endedDaysAgo: 3 }] },
  );
  await seed.addSend(
    { email: other },
    { file: box, copies: [{ ...DONE, endedDaysAgo: 5 }], plates: [1] },
  );
  await seed.addLimit(owner, 2500);
  await seed.addLimit(other, 50);
}
