import { FakeOrca } from '$test/orca';
import { beforeEach, expect, it } from 'vitest';
import type { SessionManager } from '../session.svelte';
import { AccountManager } from './account.svelte';

const DRAFT = {
  type: 'process',
  name: 'Draft',
  from: 'User',
  inherits: '0.20mm Standard @BBL X1C',
  print_settings_id: 'Draft',
  brim_type: 'auto_brim',
  wall_loops: '3',
};
const PUBLISHED_DRAFT = {
  kind: 'process',
  printer_model: 'P1S',
  inherits: '0.20mm Standard @BBL X1C',
  settings: { brim_type: 'auto_brim', wall_loops: '3' },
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
    { kind: 'machine', name: 'Farm P1S 0.4' },
    { kind: 'process', name: 'Draft', content: DRAFT },
    { kind: 'filament', name: 'Tuned PLA', content: TUNED },
  ];
});

it('publishes a saved preset, and a filament only with a product', async () => {
  await open();
  const [machine, process, filament] = account.presets;
  expect([machine, process, filament].map(({ complete }) => complete)).toEqual([
    false,
    true,
    false,
  ]);
  filament.productId = 'PLA';
  await account.publish(filament);
  expect(orca.of('publish')).toMatchObject([
    { kind: 'filament', inherits: TUNED.inherits, product_id: 'PLA' },
  ]);
  expect(filament.published).toBe(true);
  expect(orca.of('syncBundle')).toHaveLength(2);
});

it('asks before it publishes a process with a brim', async () => {
  orca.problems.publish = ['brim_on'];
  await open();
  const process = account.presets[1];
  await account.publish(process);
  expect([account.brimPreset, account.problem, process.published]).toEqual([
    process,
    undefined,
    false,
  ]);
  await account.confirmBrim();
  expect(orca.of('publish')).toEqual([PUBLISHED_DRAFT, { ...PUBLISHED_DRAFT, confirm_brim: true }]);
  expect(process.published).toBe(true);
});

it('keeps the state of a preset that did not change, and shows a new one', async () => {
  await open();
  await account.publish(account.presets[1]);
  orca.selection.presets = [
    ...orca.selection.presets.slice(0, 2),
    { kind: 'filament', name: 'Soft', content: TUNED },
  ];
  await account.refresh();
  expect(account.presets.map(({ preset, published }) => [preset.name, published])).toEqual([
    ['Farm P1S 0.4', false],
    ['Draft', true],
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
