import type { components } from '$lib/server/farm/plugin-api';
import type { SelectedPreset } from '../bridge';
import type { Problem, ProblemError } from '../problem';
import type { SessionManager } from '../session.svelte';
import { publication } from './publication';

type Product = components['schemas']['Product'];

export class PresetManager {
  productId = $state('');
  busy = $state(false);
  published = $state(false);

  constructor(readonly preset: SelectedPreset) {}

  get complete() {
    return !!this.preset.content && (this.preset.kind !== 'filament' || !!this.productId);
  }
}

export class AccountManager {
  products = $state.raw<Product[]>([]);
  printerModel = $state<string>();
  presets = $state.raw<PresetManager[]>([]);
  problem = $state.raw<Problem>();
  /** The preset that waits for the brim confirmation. */
  brimPreset = $state.raw<PresetManager>();

  constructor(private readonly session: SessionManager) {
    session.onSignedIn = () => void this.load();
  }

  open = () => (this.session.identity ? this.load() : this.session.signIn());

  load = async () => {
    await this.refresh();
    await this.attempt(() => this.sync());
  };

  /** The staff member can save or select a preset while this window is open. */
  refresh = async () => {
    const { printer_model, presets } = await this.session.bridge.call('selection');
    const before = new Map(
      this.presets.map((manager) => [JSON.stringify(manager.preset), manager]),
    );
    this.printerModel = printer_model;
    this.presets = presets.map(
      (preset) => before.get(JSON.stringify(preset)) ?? new PresetManager(preset),
    );
  };

  publish = async (manager: PresetManager, confirmed = false) => {
    manager.busy = true;
    await this.attempt(async () => {
      await this.session.api.publish({
        ...publication(manager.preset, this.printerModel!),
        ...(manager.productId ? { product_id: manager.productId } : {}),
        ...(confirmed ? { confirm_brim: true } : {}),
      });
      manager.published = true;
      await this.sync();
    });
    manager.busy = false;
    if (this.problem?.type === 'brim_on') {
      this.problem = undefined;
      this.brimPreset = manager;
    }
  };

  confirmBrim = async () => {
    const manager = this.brimPreset!;
    this.brimPreset = undefined;
    await this.publish(manager, true);
  };

  signOut = () => this.attempt(this.session.signOut);

  private async sync() {
    const [{ products }, { reload_error }] = await Promise.all([
      this.session.api.bundle(),
      this.session.bridge.call('syncBundle'),
    ]);
    this.products = products;
    if (reload_error) this.problem = { type: 'failed', title: reload_error };
  }

  private async attempt(work: () => Promise<void>) {
    this.problem = undefined;
    try {
      await work();
    } catch (error) {
      this.problem = (error as ProblemError).problem;
      if (this.problem.type === 'unauthorized') void this.session.signIn();
    }
  }
}
