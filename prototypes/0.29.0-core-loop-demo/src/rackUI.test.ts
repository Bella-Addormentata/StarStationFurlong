// rackUI.ts tests: what the buttons at a rack do, with the room's records.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));

import { quoteFor } from './armsHere';
import { MAX_CRATES, shareIdOf } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { moveCargo } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { FURNITURE } from './furniture';
import type { FurnitureItem } from './furniture';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { inArms, readPack } from './orePack';
import { createRackUI } from './rackUI';
import { bayOf } from './racks';
import { bindWarehouseDoc, isMarkedOut, noteLog, racksChanged, shareNoted, usersNoted } from './warehouseDoc';
import { askShare } from './warehouseHere';

const rack: FurnitureItem = { id: 'rack', kind: 'cargo-rack', pos: { x: 1, z: 2 }, rot: 0, movable: true };
const crateIn = (id: string, no: number): void =>
  writeCrate(id, { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [] }, { id, kind: 'cargo-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true, bay: bayOf('rack', no) });

let [arrived, edits] = [true, false];
let on: ((e: unknown) => Promise<void>) | undefined;
const host = { id: '', style: {}, innerHTML: '', contains: () => false, remove: () => {}, addEventListener: (_: string, heard: typeof on) => { on = heard; } };
const press = (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } });
const reads = (): string => host.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  [arrived, edits] = [true, false];
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal('document', { activeElement: null, createElement: () => host });
  const doc = new Y.Doc();
  setRoomStateArrivedCheck(() => arrived);
  bindModuleBuildDoc(doc, 'home');
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  bindWarehouseDoc(doc);
  writeFurnitureItem(rack);
  FURNITURE.splice(0, FURNITURE.length, rack);
});

const [bo, cy] = [{ key: 'bo-key', name: 'Bo' }, { key: 'cy-key', name: 'Cy' }];
let people = [bo];
function open() {
  people = [bo];
  const deps = {
    itemId: 'rack', goTo: vi.fn(), putIn: vi.fn(), people: () => people,
    around: { editsRoom: () => edits, inUse: () => false, left: () => Infinity, kept: () => null, barred: () => false, isAt: () => false },
  };
  const ui = createRackUI(deps);
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  return { ...deps, ui };
}

describe('at a rack', () => {
  it('a new crate of the player’s own goes in the bay that they pick', async () => {
    open();
    expect(reads()).toMatch(/BAY 3 free NEW CRATE BAY 4 free NEW CRATE $/);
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

  /** The player has a crate in their arms, with this in it. */
  const bring = (ore: Partial<ReturnType<typeof noOre>> = {}): void => {
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: { kind: 'cargo-crate', id: 'crate-x', room: 'other', crate: { label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] }, ore } } }));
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
    await press('put:1:told');
    expect([goTo.mock.calls, putIn.mock.calls, crates().length]).toEqual([[['crate-b']], [['rack:1', 'told']], 1]);
  });

  it('who may edit the room says who else puts something in, and how much of that is for the room', async () => {
    edits = true;
    const { ui } = open();
    await press('page:rules');
    expect(reads()).toContain('WHO ELSE CAN PUT SOMETHING IN ITS RACKS: NOBODY BO EVERYBODY');
    const rules = async (what: string): Promise<unknown[]> => { await press(what); return [usersNoted(), shareNoted()]; };
    expect([await rules('for:nobody'), await rules('for:bo-key'), await rules('share:10')]).toEqual([[[], 0], [[bo], 0], [[bo], 10]]);
    // (Who has gone since can be taken off, too, and somebody unknown is nobody.)
    people = [cy];
    expect([await rules('for:dee-key'), await rules('for:cy-key'), await rules('for:bo-key'), await rules('share:7')]).toEqual([[[bo], 10], [[bo, cy], 10], [[cy], 10], [[cy], 0]]);
    expect([await rules('for:all'), await rules('share:20')]).toEqual([['all', 0], ['all', 20]]);
    // Nobody else does, nor goes on with it who can not edit the room any more.
    edits = false;
    ui.update(0);
    expect([reads().includes('NEW CRATE'), reads().includes('EVERYBODY')]).toEqual([true, false]);
    expect([await rules('for:nobody'), await rules('share:10')]).toEqual([['all', 20], ['all', 20]]);
  });

  it('says what the share comes to of what the player brought, and passes that on', async () => {
    edits = true;
    const { putIn } = open();
    await press('share:10');
    bring({ iron: 25 });
    await press('page:bays');
    expect(reads()).not.toContain('for this room');
    const said = (): string => /data-press="put:0:([^"]*)"/.exec(host.innerHTML)![1];
    const quote = (): string => quoteFor(inArms(), { editsRoom: () => edits, isAt: () => false });
    const told = [said()];
    expect(told).toEqual([quote()]);
    edits = false;
    await press('page:bays');
    expect(reads()).toContain('In your arms: a crate with 25 iron ore. Of every 10 units of ore and ice that you put in, 1 is for this room. 2 units of what you have there are for this room. BAY 1');
    told.push(said());
    expect(told).toEqual([expect.not.stringMatching(quote()), quote()]);
    // (All that the button said, whatever holds by now.)
    askShare(20, true);
    for (const what of told) await press(`put:0:${what}`);
    expect(putIn.mock.calls).toEqual(told.map((what) => ['rack:0', what]));
  });

  it('has nothing put in by who may not', async () => {
    edits = true;
    const { ui } = open();
    await press('for:nobody');
    edits = false;
    ui.update(0);
    expect([reads().includes('The racks here are not for you to put something in.'), reads().includes('NEW CRATE')]).toEqual([true, false]);
    // (That was on the screen a moment ago.)
    await press('new:0');
    expect(crates()).toEqual([]);
    edits = true;
    await press('new:0');
    expect(crates().length).toBe(1);
  });

  it('gives the room’s share to who may edit it, as much as there is room for, and says why not', async () => {
    const { ui } = open();
    const share = shareIdOf('home');
    writeCrate(share, { by: { key: 'room', name: 'The room' }, at: 0, opens: [] });
    noteCrateCount(share, 'bo', { in: oreOf({ iron: 4, ice: 3 }), out: noOre() });
    ui.update(0);
    expect(reads()).not.toContain('SHARE');
    await press('take');
    expect(readPack()).toEqual(noOre());
    edits = true;
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', copper: 50 }));
    ui.update(0);
    expect(reads()).toContain('4 iron ore and 3 ice. Your pack is full.');
    store.clear();
    ui.update(0);
    expect(reads()).toContain('THE ROOM’S SHARE of what others put in its racks: 4 iron ore and 3 ice. TAKE IT');
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: () => { throw new Error('quota'); } });
    await press('take');
    expect(reads()).toContain('Your pack cannot be saved in this browser, so everything stays where it is.');
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    await press('take');
    expect([readPack(), crateOf(share)!.ore, reads().includes('SHARE'), reads().includes('cannot be saved')]).toEqual([oreOf({ iron: 4, ice: 3 }), noOre(), false, false]);
  });

  it('has a log of what went in and out of this rack', async () => {
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', iron: 9 }));
    open();
    await press('page:log');
    expect(reads()).toContain('Nothing went in or out so far.');
    await press('new:2');
    const [{ id }] = crates();
    await moveCargo(id, 'in', 'iron', 5, { left: () => Infinity, editsRoom: () => false, back: noOre() });
    noteLog('other', { by: bo, lines: [{ did: 'put', at: 1, crate: 'crate-b', no: 1, what: noOre(), share: 0 }] });
    await press('page:log');
    expect(reads()).toMatch(/LOG BAY 3 · just now You put 5 iron ore in YOUR CRATE\. BAY 3 · just now You put YOUR CRATE in, empty\. $/);
  });

  it('🤖 is marked OUT by who may edit the room, and by nobody else', async () => {
    edits = true;
    open();
    await press('page:rules');
    const before = racksChanged();
    await press('out:yes');
    expect([isMarkedOut('rack'), racksChanged() > before, reads().includes('This rack is marked OUT')]).toEqual([true, true, true]);
    // The right to edit the room is gone since.
    edits = false;
    await press('out:no');
    expect(isMarkedOut('rack')).toBe(true);
    edits = true;
    await press('out:no');
    expect(isMarkedOut('rack')).toBe(false);
  });
});
