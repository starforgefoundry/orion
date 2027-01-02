import { FakeOrca } from '$test/orca';
import { beforeEach, expect, it } from 'vitest';
import type { SessionManager } from '../session.svelte';
import { AccountManager } from './account.svelte';

const DRAFT = {
  type: 'machine',
  name: 'Draft',
  from: 'User',
  inherits: 'Bambu Lab P1S 0.4 nozzle',
  printer_settings_id: 'Draft',
  machine_start_gcode: 'G28',
};
const TUNED = { inherits: 'Generic PLA @BBL P1P', filament_type: ['PLA'] };

let orca: FakeOrca;
let session: SessionManager;
let account: AccountManager;

async function open() {
  session = await orca.open();
  account = new AccountManager(session);
  await account.open();
  await new Promise((resolve) => setTimeout(resolve));
}

beforeEach(() => {
  orca = new FakeOrca();
  orca.selection.presets = [
    { kind: 'machine', name: 'Draft', content: DRAFT },
    { kind: 'filament', name: 'Farm PLA' },
    { kind: 'filament', name: 'Tuned PLA', content: TUNED },
  ];
});

it('publishes a saved preset, and a filament only with a product', async () => {
  await open();
  const [machine, hosted, filament] = account.presets;
  expect([machine, hosted, filament].map(({ complete }) => complete)).toEqual([true, false, false]);
  await account.publish(machine);
  filament.productId = 'PLA';
  await account.publish(filament);
  expect(orca.of('publish')).toMatchObject([
    {
      kind: 'machine',
      printer_model: 'P1S',
      inherits: DRAFT.inherits,
      settings: { machine_start_gcode: 'G28' },
    },
    { kind: 'filament', inherits: TUNED.inherits, product_id: 'PLA' },
  ]);
  expect(filament.published).toBe(true);
  expect(orca.of('syncBundle')).toHaveLength(3);
});

it('keeps the state of a preset that did not change, and shows a new one', async () => {
  await open();
  await account.publish(account.presets[0]);
  orca.selection.presets = [
    ...orca.selection.presets.slice(0, 2),
    { kind: 'filament', name: 'Soft', content: TUNED },
  ];
  await account.refresh();
  expect(account.presets.map(({ preset, published }) => [preset.name, published])).toEqual([
    ['Draft', true],
    ['Farm PLA', false],
    ['Soft', false],
  ]);
});

it('shows why OrcaSlicer refused the new presets', async () => {
  orca.reloadError = 'Draft has unsaved changes';
  await open();
  expect(account.problem?.title).toBe('Draft has unsaved changes');
  expect(account.products).toHaveLength(2);
});

it('starts the sign-in when signed out, and after a sign-out', async () => {
  orca.session = { version: 1 };
  await open();
  expect(session.identity?.name).toBe('Test Staff');
  await account.signOut();
  expect(orca.of('signIn')).toHaveLength(2);
});

it('stays signed in when Orion does not answer the sign-out', async () => {
  orca.problems.signOut = ['unavailable'];
  await open();
  await account.signOut();
  expect([session.identity?.name, account.problem?.type]).toEqual(['Test Staff', 'unavailable']);
});
