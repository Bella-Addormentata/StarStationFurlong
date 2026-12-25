// rackUI.ts tests: what the buttons at a rack do, with the room's records.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key' }));

import { MAX_CRATES } from './crates';
import { bindCratesDoc, crates, writeCrate } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { FURNITURE } from './furniture';
import type { FurnitureItem } from './furniture';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { createRackUI } from './rackUI';
import { bayOf } from './racks';

const rack: FurnitureItem = { id: 'rack', kind: 'cargo-rack', pos: { x: 1, z: 2 }, rot: 0, movable: true };
const crateIn = (id: string, no: number): void =>
  writeCrate(id, { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [] }, { id, kind: 'cargo-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true, bay: bayOf('rack', no) });

let arrived = true;
let on: ((e: unknown) => Promise<void>) | undefined;
const host = { id: '', style: {}, innerHTML: '', contains: () => false, remove: () => {}, addEventListener: (_: string, heard: typeof on) => { on = heard; } };
const press = (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } });
const reads = (): string => host.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  arrived = true;
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal('document', { activeElement: null, createElement: () => host });
  const doc = new Y.Doc();
  setRoomStateArrivedCheck(() => arrived);
  bindModuleBuildDoc(doc, 'home');
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  writeFurnitureItem(rack);
  FURNITURE.splice(0, FURNITURE.length, rack);
});

function open() {
  const deps = {
    itemId: 'rack', goTo: vi.fn(), putIn: vi.fn(),
    around: { editsRoom: () => false, inUse: () => false, left: () => Infinity, kept: () => null, barred: () => false },
  };
  const ui = createRackUI(deps);
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  return { ...deps, ui };
}

describe('at a rack', () => {
  it('a new crate of the player’s own goes in the bay that they pick', async () => {
    open();
    expect(reads()).toContain('BAY 3 free NEW CRATE');
    await press('new:2');
    const [crate] = crates();
    expect([crates().length, crate.label.by, crate.stands]).toEqual([1, { key: 'ann-key', name: 'Ann' }, true]);
    expect(readAllFurniture().get(crate.id)).toEqual({ kind: 'cargo-crate', x: 1.5, z: 2, rot: 0, movable: true, bay: 'rack:2' });
    expect(reads()).toContain('BAY 3 YOUR CRATE empty GO TO IT');
  });

  it('nothing is put in a bay that somebody else has just filled, nor while the room is on its way', async () => {
    const { ui } = open();
    crateIn('crate-b', 2);
    await press('new:2');
    expect([crates().length, reads().includes('Somebody else was faster.')]).toEqual([1, true]);
    ui.update(0);
    expect(reads()).toContain('BAY 3 BO’S CRATE empty GO TO IT');
    arrived = false;
    await press('new:0');
    expect([crates().length, reads().includes('This room is still coming in')]).toEqual([1, true]);
    arrived = true;
    await press('new:0');
    expect([crates().length, reads().includes('This room is still coming in')]).toEqual([2, false]);
  });

  /** The player has a crate in their arms. */
  const bring = (): void => {
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: { kind: 'cargo-crate', id: 'crate-x', room: 'other', crate: { label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] }, ore: {} } } }));
  };

  it('there is room though the floor has as many crates as it takes', async () => {
    for (let i = 0; i < MAX_CRATES; i++) writeCrate(`crate-${i}`, { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [] }, { id: `crate-${i}`, kind: 'cargo-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    const { ui } = open();
    await press('new:1');
    expect([crates().length, reads().includes('BAY 2 YOUR CRATE empty GO TO IT')]).toEqual([MAX_CRATES + 1, true]);
    bring();
    ui.update(0);
    expect(reads()).toContain('In your arms: an empty crate. BAY 1 free PUT IT HERE');
  });

  it('has the player go to a crate, or put in what they brought', async () => {
    crateIn('crate-b', 3);
    bring();
    const { goTo, putIn } = open();
    expect(reads()).toContain('In your arms: an empty crate. BAY 1 free PUT IT HERE');
    await press('go:3');
    await press('go:1');
    await press('put:1');
    expect([goTo.mock.calls, putIn.mock.calls, crates().length]).toEqual([[['crate-b']], [['rack:1']], 1]);
  });
});
