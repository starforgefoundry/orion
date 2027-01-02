import type { components } from '$lib/server/farm/plugin-api';
import { formatCents } from '$lib/utils/billing';
import { plateCount } from '../../staff/print_requests/farm/farm-display';
import type { LocalPlate } from '../bridge';
import { API_PATH } from '../orion-api';
import type { Problem, ProblemError } from '../problem';
import type { SessionManager } from '../session.svelte';

type Schemas = components['schemas'];
type Budget = Schemas['Budget'];
type Filament = Schemas['FilamentManifest'];
type Material = Schemas['Material'];
type PlateManifest = Schemas['PlateManifest'];
type PlateSelection = Schemas['PlateSelection'];
type PricePreview = Schemas['PricePreview'];
type PricePreviewRequest = Schemas['PricePreviewRequest'];
type Printer = Schemas['Printer'];
type PrintOptions = Schemas['PrintOptions'];
type Request = Schemas['Request'];
type Submission = Schemas['Submission'];
type Upload = Schemas['Upload'];

const QUEUE_PAGE = '/staff/print_requests/queue';
const SLICED_FILE_SUFFIX = '.gcode.3mf';
export const ANY_PRINTER = 'any';
export const PRINT_OPTIONS: { id: keyof PrintOptions; label: string }[] = [
  { id: 'bed_leveling', label: 'Bed leveling' },
  { id: 'flow_calibration', label: 'Flow calibration' },
  { id: 'vibration_calibration', label: 'Vibration calibration' },
  { id: 'timelapse', label: 'Timelapse' },
];

type Owner = 'request' | 'personal';
type Step = 'start' | 'search' | 'price' | 'project' | 'send';
interface Failure {
  step: Step;
  problem: Problem;
}
interface Price {
  key: string;
  requestId?: string;
  preview: PricePreview;
}
interface PriceLine {
  name: string;
  detail?: string;
  amount: string;
}

/** With the minus sign before the dollar sign. */
export const signedCents = (cents: number) =>
  `${cents < 0 ? '−' : ''}${formatCents(Math.abs(cents))}`;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export class PlateManager {
  readonly index: number;
  readonly name: string;
  readonly picture?: string;
  readonly manifest?: PlateManifest;
  selected = $state(true);
  copies = $state(1);
  private readonly materials = $state<Record<number, string>>({});

  readonly matched = $derived(
    !!this.manifest?.filaments.every((filament) => this.material(filament)),
  );

  constructor(local: LocalPlate, manifest?: PlateManifest) {
    this.index = local.plate_index;
    this.name = local.name;
    this.picture = local.picture;
    this.manifest = manifest;
  }

  material(filament: Filament): Material | undefined {
    return (
      filament.material ??
      filament.choices.find(({ id }) => id === this.materials[filament.filament_index])
    );
  }

  choose(filament: Filament, materialId: string) {
    this.materials[filament.filament_index] = materialId;
  }

  get selection(): PlateSelection {
    const chosen = this.manifest!.filaments.filter(({ match }) => match === 'none');
    return {
      plate_index: this.index,
      copies: this.copies,
      materials: chosen.map((filament) => ({
        filament_index: filament.filament_index,
        material_id: this.material(filament)!.id,
      })),
    };
  }
}

export class SendManager {
  fileName = $state('');
  plates = $state.raw<PlateManager[]>([]);
  uploadPercent = $state(0);
  owner = $state<Owner>('request');
  request = $state.raw<Request>();
  search = $state('');
  searching = $state(false);
  results = $state.raw<Request[]>([]);
  target = $state(ANY_PRINTER);
  holdForPayment = $state(true);
  sendQuote = $state(false);
  uploadProject = $state(true);
  options = $state<PrintOptions>({
    bed_leveling: true,
    flow_calibration: false,
    vibration_calibration: false,
    timelapse: false,
  });
  failure = $state.raw<Failure>();
  sending = $state(false);
  /** Orion gave no answer to this submission, so only the same one can go again. */
  private unanswered = $state.raw<Submission>();
  private upload = $state.raw<Upload>();
  private allPrinters = $state.raw<Printer[]>([]);
  private budgetAtStart = $state.raw<Budget>();
  private price = $state.raw<Price>();
  private jobId = '';
  private projectRequestId?: string;

  readonly personal = $derived(this.owner === 'personal');
  readonly uploading = $derived(!this.upload && !this.failure);
  readonly locked = $derived(this.sending || !!this.unanswered);
  readonly selected = $derived(this.plates.filter((plate) => plate.selected));
  readonly model = $derived(this.upload?.printer_model);
  readonly printers = $derived(this.allPrinters.filter(({ model }) => model === this.model));
  readonly sentPlates = $derived(
    this.request?.plates.filter(({ status }) => status !== 'canceled') ?? [],
  );

  readonly quoteOpen = $derived(
    !!this.request?.is_quote &&
      (!this.request.payment_status || this.request.payment_status === 'quote'),
  );
  readonly canHold = $derived(
    !!this.request &&
      !this.quoteOpen &&
      this.request.payer === 'customer' &&
      this.request.payment_status !== 'paid' &&
      this.request.payment_status !== 'processing',
  );

  readonly priceRequest = $derived.by((): PricePreviewRequest | undefined => {
    const priced = this.selected.filter((plate) => plate.matched);
    if (!this.upload || !priced.length || !(this.personal || this.request)) return;
    return {
      ...(this.personal ? {} : { request_id: this.request!.id }),
      upload_id: this.upload.upload_id,
      plates: priced.map((plate) => plate.selection),
    };
  });
  readonly priceKey = $derived(JSON.stringify(this.priceRequest));
  private readonly shownPrice = $derived(
    this.price?.requestId === this.priceRequest?.request_id ? this.price?.preview : undefined,
  );
  readonly pricePending = $derived(!!this.priceRequest && this.price?.key !== this.priceKey);
  readonly bill = $derived(this.priceRequest && !this.personal ? this.shownPrice?.bill : undefined);
  readonly free = $derived(this.shownPrice?.priced === false);
  readonly lines = $derived.by((): PriceLine[] => {
    if (!this.bill || this.free) return [];
    return [
      ...this.bill.lines.map(({ name, description, quantity, unit_cents }) => ({
        name,
        detail: quantity > 1 ? `${quantity} × ${formatCents(unit_cents)}` : description,
        amount: formatCents(quantity * unit_cents),
      })),
      ...this.bill.discounts.map(({ name, cents }) => ({ name, amount: signedCents(-cents) })),
      ...(this.bill.additional_fee_cents
        ? [{ name: 'Additional Fees', amount: formatCents(this.bill.additional_fee_cents) }]
        : []),
    ];
  });
  readonly sendCents = $derived(
    this.sentPlates.length && !this.free ? this.shownPrice?.send_cents : undefined,
  );

  readonly personalCents = $derived(
    this.priceRequest ? (this.shownPrice?.personal?.cost_cents ?? 0) : 0,
  );
  readonly budget = $derived(this.shownPrice?.personal?.budget ?? this.budgetAtStart);
  readonly overBudget = $derived(!!this.priceRequest && !!this.shownPrice?.personal?.over_budget);

  readonly ready = $derived(
    !this.sending &&
      (!!this.unanswered ||
        (!!this.priceRequest &&
          !this.pricePending &&
          this.selected.every((plate) => plate.matched))),
  );
  readonly submitLabel = $derived(
    this.unanswered
      ? 'Try again'
      : `Send ${plateCount(sum(this.selected.map(({ copies }) => copies)))}`,
  );

  constructor(private readonly session: SessionManager) {
    session.onSignedIn = async () => {
      await this.start();
      await this.previewPrice();
    };
    session.bridge.listen('upload-progress', ({ file, percent }) => {
      if (file === 'sliced') this.uploadPercent = percent;
    });
  }

  open = async () => {
    const { job_id, project_name, plates } = await this.session.bridge.call('plates');
    this.jobId = job_id;
    this.fileName = project_name;
    this.plates = plates.map((plate) => new PlateManager(plate));
    await (this.session.identity ? this.start() : this.session.signIn());
  };

  start = async () => {
    this.failure = undefined;
    // The send does not need the new presets, and OrcaSlicer can refuse a reload.
    void this.session.bridge.call('syncBundle').catch(() => undefined);
    await this.attempt('start', async () => {
      await Promise.all([
        this.loadUpload(),
        this.loadPrinters(),
        this.loadBudget(),
        this.find(this.search),
      ]);
    });
  };

  setOwner = (owner: string) => {
    this.owner = owner as Owner;
  };

  find = async (query: string) => {
    this.search = query;
    const { requests } = await this.session.api.requests(query);
    if (query === this.search) this.results = requests;
  };

  searchFor = (query: string) => {
    this.searching = true;
    return this.attempt('search', () => this.find(query));
  };

  choose = (id: string) => {
    this.select(this.results.find((request) => request.id === id));
  };

  private select = (request: Request | undefined) => {
    this.request = request;
    this.holdForPayment = this.request?.hold_for_payment ?? true;
    this.sendQuote = false;
    this.searching = false;
  };

  clearRequest = () => {
    this.request = undefined;
    void this.searchFor('');
  };

  previewPrice = async () => {
    const request = this.priceRequest;
    const key = this.priceKey;
    if (!request) return;
    await this.attempt('price', async () => {
      const preview = await this.session.api.previewPrice(request);
      if (key === this.priceKey) this.price = { key, requestId: request.request_id, preview };
    });
  };

  retry = async () => {
    if (this.failure?.step === 'price') {
      this.failure = undefined;
      await this.previewPrice();
    } else {
      await this.start();
    }
  };

  submit = async () => {
    this.sending = true;
    this.failure = undefined;
    const submission = this.unanswered ?? this.submission;
    if (await this.sendProject(submission)) {
      await this.attempt('send', async () => {
        const { plates } = await this.session.api.submit(submission);
        this.unanswered = undefined;
        await this.session.bridge.call('finish', {
          text: `Sent to Orion: ${plates.map(({ name, copies }) => `${name} × ${copies}`).join(', ')}`,
          link_text: 'Open Orion',
          link_url: `${location.origin}${QUEUE_PAGE}`,
        });
      });
      await this.afterSubmit(submission);
    }
    this.sending = false;
  };

  private get submission(): Submission {
    return {
      submission_id: this.jobId,
      ...this.priceRequest!,
      ...(this.personal ? {} : { quote_version: this.price!.preview.quote_version }),
      ...(this.target === ANY_PRINTER ? {} : { target_printer_id: this.target }),
      ...(!this.personal && this.canHold ? { hold_for_payment: this.holdForPayment } : {}),
      ...(!this.personal && this.quoteOpen ? { send_quote: this.sendQuote } : {}),
      options: { ...this.options },
    };
  }

  private async sendProject({ request_id }: Submission): Promise<boolean> {
    if (!request_id || !this.uploadProject || this.projectRequestId === request_id) return true;
    return this.attempt('project', async () => {
      const model = this.model!;
      await this.session.bridge.call('exportProject');
      await this.session.bridge.call('upload', {
        file: 'project',
        path: `${API_PATH}/requests/${request_id}/project-files`,
        query: { printer_model: model, name: `${this.fileName} ${model}` },
      });
      this.projectRequestId = request_id;
    });
  }

  private async afterSubmit(submission: Submission) {
    const type = this.failure?.problem.type;
    this.unanswered = type === 'unavailable' ? submission : undefined;
    if (type !== 'quote_version_changed') return;
    this.price = undefined;
    await this.attempt('search', () => this.reloadRequest());
    await this.previewPrice();
  }

  private async reloadRequest() {
    const { id, project_name } = this.request!;
    const { requests } = await this.session.api.requests(project_name);
    this.request = requests.find((request) => request.id === id) ?? this.request;
  }

  private async loadUpload() {
    if (this.upload) return;
    this.uploadPercent = 0;
    const upload = (await this.session.bridge.call('upload', {
      file: 'sliced',
      path: `${API_PATH}/uploads`,
      query: { filename: `${this.fileName}${SLICED_FILE_SUFFIX}` },
    })) as Upload;
    const before = new Map(this.plates.map((plate) => [plate.index, plate]));
    this.plates = upload.plates.map((manifest) => {
      const old = before.get(manifest.plate_index);
      const plate = new PlateManager({ ...manifest, picture: old?.picture }, manifest);
      plate.selected = old?.selected ?? true;
      plate.copies = old?.copies ?? 1;
      return plate;
    });
    this.upload = upload;
    if (!this.request && upload.request) this.select(upload.request);
  }

  private async loadPrinters() {
    this.allPrinters = (await this.session.api.printers()).printers;
  }

  private async loadBudget() {
    this.budgetAtStart = (await this.session.api.me()).budget;
  }

  private async attempt(step: Step, work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      if (this.failure?.step === step) this.failure = undefined;
      return true;
    } catch (error) {
      const { problem } = error as ProblemError;
      if (problem.type === 'unauthorized') this.signInAgain();
      else this.failure = { step, problem };
      return false;
    }
  }

  private signInAgain() {
    if (this.session.identity) void this.session.signIn();
  }
}
