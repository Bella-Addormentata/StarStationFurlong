/**
 * 👩‍🚀 The space suits of a room (suitsHere.ts, suitDoc.ts, benchHere.ts): its parts hang on their stand from the inside out, whoever made
 * them, one gets into it once it is whole, and one alone; and its cylinders are filled out of the station's tanks.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));
const tanks = vi.hoisted(() => ({ held: null as number | null }));
vi.mock('./hydrogenHere', () => ({
  hydrogenHere: () => tanks.held,
  takeHydrogen: (wh: number) => {
    if (tanks.held === null || tanks.held < wh) return false;
    tanks.held -= wh;
    return true;
  },
}));

import { getJack, whyStays, pickUp, type Around } from './armsHere';
import { hangOn, partsToHang, takeOffStand, unpack, whyShut } from './benchHere';
import { madeOf, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, partsOn, standWith, writeCrate } from './cratesDoc';
import type { FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre } from './ore';
import { AIR, SUIT_PARTS, missingOf, type SuitPart } from './suit';
import { bindSuitDoc, gasIn, letsAll, noteGasIn, setSuitWearers, subscribeSuits, wearerOf } from './suitDoc';
import { airAt, fill, fillTakes, getIn, getOut, lend, lookKey, mayUse, subscribeSuitOn, suitAt, suitOn, tendSuit, whyNotFilled, whyNotIn } from './suitsHere';
import { holdsOf } from './suitTestKit';
import { bindWarehouseDoc } from './warehouseDoc';

const [ann, bo]: Named[] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];
const stores = new Map<string, Map<string, string>>();
const edits = (): boolean => player.me === ann;
const around: Around = { editsRoom: edits, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
let spots = 0;
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });
function play(who: Named): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
}
function enter(doc: Y.Doc, of = 'home'): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, of);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  bindSuitDoc(doc);
}
/** A box with a part in it beside the stand. */
function box(part: SuitPart, by = ann, off = 0, id = `crate-${part.replace('-', '')}`, broken = false): string {
  const holds = { ...holdsOf(part, by, off), ...(broken && { broken: true as const }) };
  writeCrate(id, { by, at: 1, opens: [], holds }, { id, kind: 'cargo-crate', pos: { x: 3, z: 3 }, rot: 0, movable: true });
  noteCrateCount(id, `${by.name}made`, { in: madeOf(holds), out: noOre() });
  return id;
}
async function whole(by = ann, off = 0): Promise<void> {
  for (const part of SUIT_PARTS) expect(await hangOn(box(part, by, off), 'stand')).toBeNull();
}
const hanging = (): SuitPart[] => SUIT_PARTS.filter((part) => partsOn('stand').has(part));

let home: Y.Doc;
beforeEach(() => {
  stores.clear();
  getOut();
  tanks.held = null;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)?.get(key) ?? null,
    setItem: (key: string, value: string) => { stores.get(player.me.key)!.set(key, value); },
    removeItem: (key: string) => stores.get(player.me.key)?.delete(key),
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  setSuitWearers(() => new Map());
  play(ann);
  home = new Y.Doc();
  enter(home);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  writeFurnitureItem({ id: 'stand', kind: 'suit-stand', pos: { x: 0, z: 0 }, rot: 0, movable: true });
});

describe('putting it together', () => {
  it('goes from the inside out, each part once', async () => {
    const [outer, cooling, pressure] = [box('outer'), box('cooling'), box('pressure')];
    expect(partsToHang().map(({ part }) => part).sort()).toEqual(['cooling', 'outer', 'pressure']);
    expect([await hangOn(outer, 'stand'), whyShut(crateOf(outer), around)]).toEqual(['under', 'under']);
    expect([await hangOn(cooling, 'stand'), await hangOn(pressure, 'stand'), await hangOn(outer, 'stand')]).toEqual([null, null, null]);
    expect([hanging(), missingOf(suitAt('stand'))]).toEqual([['cooling', 'pressure', 'outer'], ['helmet', 'life-pack', 'thruster-pack']]);
    expect([crateOf(outer)!.stands, standWith(crateOf(outer)!)]).toEqual([false, 'stand']);
    expect(await hangOn(box('outer', ann, 0, 'crate-more'), 'stand')).toBe('hangs');
    // In the box it can be unpacked, too, as anything that was made.
    expect(await unpack(box('helmet'), beside, around)).toEqual({ id: 'crate-helmet', kind: 'helmet' });
    expect(suitAt('stand')).toBe(suitAt('stand'));
  });

  it('is for whoever may open that box, and takes nothing that is broken', async () => {
    const [mine, broken] = [box('cooling'), box('helmet', ann, 0, 'crate-broken', true)];
    expect(await hangOn(broken, 'stand')).toBe('broken');
    play(bo);
    expect([await hangOn(mine, 'stand'), partsToHang()]).toEqual(['shut', []]);
    expect(await hangOn(box('cooling', bo, 0, 'crate-bo'), 'stand')).toBeNull();
    expect(await hangOn('crate-bo', 'nowhere')).toBe('gone');
  });

  it('comes off again from the outside in, in its box', async () => {
    await whole();
    expect(takeOffStand('crate-outer', beside, true)).toBe('the space helmet has to come off first');
    expect(takeOffStand('crate-helmet', beside, true)).toBeNull();
    expect([hanging().includes('helmet'), crateOf('crate-helmet')!.stands, crateOf('crate-helmet')!.label.holds?.kind]).toEqual([false, true, 'helmet']);
    play(bo);
    expect(takeOffStand('crate-thrusterpack', beside, false)).toBe('somebody was quicker');
  });

  it('keeps the stand where it is as long as something hangs there', async () => {
    await getJack();
    const free = whyStays('stand', around);
    await hangOn(box('cooling'), 'stand');
    expect([free, whyStays('stand', around)]).toEqual([null, 'filled']);
    expect(crates()).toHaveLength(1);
  });
});

describe('getting into it', () => {
  it('takes all of its parts, and nobody in it', async () => {
    expect([getIn('stand', true), suitOn()]).toEqual(['parts', null]);
    await whole();
    const told = vi.fn();
    const off = subscribeSuitOn(told);
    expect([getIn('stand', true), suitOn(), wearerOf('stand'), told.mock.calls.length]).toEqual([null, 'stand', '', 1]);
    expect(takeOffStand('crate-helmet', beside, true)).toBe('somebody is in the suit');
    getOut();
    off();
    expect([suitOn(), wearerOf('stand'), told.mock.calls.length]).toEqual([null, null, 2]);
    setSuitWearers(() => new Map([['stand', 'Bo']]));
    expect([whyNotIn('stand', true), wearerOf('stand')]).toEqual(['taken', 'Bo']);
  });

  it('is for who may edit the room or made a part of it, and for all if those say so', async () => {
    await whole();
    play(bo);
    expect([whyNotIn('stand', false), mayUse('stand', false)]).toEqual(['not yours', false]);
    lend('stand', true, false);
    expect(letsAll('stand')).toBe(false);
    play(ann);
    lend('stand', true, true);
    play(bo);
    expect([letsAll('stand'), getIn('stand', false)]).toEqual([true, null]);
  });

  it('is left behind with its module', async () => {
    await whole();
    getIn('stand', true);
    enter(new Y.Doc(), 'other');
    expect(suitOn()).toBeNull();
    expect(tendSuit('a', new Map())).toBe(false);
    enter(home);
    expect(suitOn()).toBeNull();
  });

  it('goes to one of two who did so at the same moment, and ends with the stand', async () => {
    await whole();
    getIn('stand', true);
    expect([tendSuit('a', new Map([['stand', 'b']])), suitOn()]).toEqual([false, 'stand']);
    expect([tendSuit('c', new Map([['stand', 'b']])), suitOn()]).toEqual([true, null]);
    getIn('stand', true);
    deleteFurnitureItem('stand');
    expect([suitOn(), readAllFurniture().size]).toEqual([null, 1]);
  });
});

describe('its air and its cylinders', () => {
  it('has air as long as it is tight', async () => {
    await whole(ann, 0.3);
    expect(airAt('stand')).toBe((AIR.least + AIR.most) / 2);
  });

  it('are empty at first, and filled with what the station has', async () => {
    expect(whyNotFilled('stand', true)).toBe('none');
    await whole();
    expect([gasIn('stand'), fillTakes('stand'), whyNotFilled('stand', true)]).toEqual([0, 1000, 'gas']);
    tanks.held = 400;
    const told = vi.fn();
    const off = subscribeSuits(told);
    const before = lookKey('stand');
    expect([fill('stand', true), gasIn('stand'), tanks.held, told.mock.calls.length]).toEqual([null, 0.4, 0, 1]);
    off();
    expect(lookKey('stand')).not.toBe(before);
    tanks.held = 5000;
    expect([fill('stand', true), gasIn('stand'), tanks.held, fill('stand', true)]).toEqual([null, 1, 4400, 'full']);
    noteGasIn('stand', 0.25);
    play(bo);
    expect(fill('stand', false)).toBe('not yours');
    noteGasIn('stand', -3);
    expect(gasIn('stand')).toBe(0);
  });
});

it('nobody carries a pallet jack or a crate into it', async () => {
  await whole();
  box('helmet', ann, 0, 'crate-more');
  await getJack();
  await pickUp('crate-more', around);
  expect(whyNotIn('stand', true)).toBe('arms');
});
