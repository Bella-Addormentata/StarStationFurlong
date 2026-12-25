// warehouseHere.ts and warehouseDoc.ts tests: who may put something in the racks of a room, what
// share of that the room gets, once and no more than that, and what a rack's log says of it.
// (Several games at once: armsRandom.test.ts.)

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { dueOf, pickUp, setDown, settleMoves, whyNotDown, type Around } from './armsHere';
import type { Cargo } from './cargo';
import { THE_ROOM, shareIdOf } from './crates';
import type { Named } from './crates';
import { bindCratesDoc, crateOf, crates, isFullOfCrates, noteCrateCount, unitsInCrates, writeCrate } from './cratesDoc';
import { atHand, letOpen, movable, moveCargo, newCrate, settleCrates, takeAway, takeShare, type AtCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import type { FurnitureItem } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { addMaterials, bindModuleBuildDoc } from './moduleBuildDoc';
import { noMaterials } from './moduleBuild';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf, oreTotal } from './ore';
import { readPack } from './orePack';
import { bayOf } from './racks';
import { bayWith } from './racksHere';
import { newest } from './warehouse';
import { bindWarehouseDoc, forgetLogs, logsOf, paidFor, shareNoted, usersNoted } from './warehouseDoc';
import { askShare, dropRacks, goesAway, letUse, mayUse, roomsShare, shareFor, tendShare } from './warehouseHere';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
let full = false;
let arrived = true;
let clock = 0;
let room: Y.Doc;

/** This player's browser, with so much in their pack. Ann may edit the room. */
function play(who: Named, ore?: Parameters<typeof oreOf>[0]): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (ore) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get(who.key)!.get('ssf-ore-pack') ?? '{}'), ...oreOf(ore), id: who.name }));
}
const edits = (): boolean => player.me === ann;
function enter(doc: Y.Doc, of = 'home'): void {
  room = doc;
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, of);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
}
/** Another player's copy of the room as it is now. */
function copyOf(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}
function meet(one: Y.Doc, other: Y.Doc): void {
  Y.applyUpdate(one, Y.encodeStateAsUpdate(other));
  Y.applyUpdate(other, Y.encodeStateAsUpdate(one));
}
const piece = (id: string, kind: FurnitureItem['kind'], x: number, z: number): FurnitureItem => ({ id, kind, pos: { x, z }, rot: 0, movable: true });
const around: Around = { editsRoom: edits, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity };
const at = (over: Partial<AtCrate> = {}): AtCrate => ({ left: () => Infinity, editsRoom: edits, back: noOre(), ...over });
/** A crate of this player's, in this bay or on the floor. */
function crate(bay?: number): string {
  const put = newCrate(() => ({ x: 1, z: 1, ...(bay !== undefined && { bay: bayOf('rack', bay) }) }));
  if (typeof put === 'string') throw new Error(put);
  return put.id;
}
const put = (id: string, kind: 'iron' | 'ice' | 'silica' | 'beam', most = Infinity, by = at()) => moveCargo(id, 'in', kind, most, by);
const take = (id: string, kind: 'iron' | 'ice' | 'silica' | 'beam', most = Infinity, by = at()) => moveCargo(id, 'out', kind, most, by);
/** The player carries it to this bay, or to the floor. */
async function carry(id: string, bay?: number): Promise<unknown> {
  const got = await pickUp(id, around);
  if (typeof got === 'string') return got;
  return down(bay);
}
const down = (bay?: number): Promise<unknown> => setDown(() => (bay === undefined ? { x: 2, z: 2 } : { x: 0, z: 0, bay: bayOf('rack', bay) }), around);
const inIt = (id: string): Cargo | undefined => crateOf(id)?.ore;
const got = (): Cargo => roomsShare().ore;
/** What the log says, the newest first. */
const log = (rack = 'rack'): string[] => newest(logsOf(rack)).map(({ by, did, no, what, share }) => `${by.name} ${did} ${no}: ${oreTotal(what)}${share > 0 ? ` (${share})` : ''}`);

beforeEach(() => {
  stores.clear();
  [full, arrived] = [false, true];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(player.me.key)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  // (No two things ever happen at the very same time.)
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
  setRoomStateArrivedCheck(() => arrived);
  enter(new Y.Doc());
  for (const item of [piece('rack', 'cargo-rack', 0, 0), piece('sofa', 'sofa-back', 4, 4), piece('computer', 'wall-computer', 0, 6)]) writeFurnitureItem(item);
  play(ann, { iron: 40, ice: 10 });
  play(cy, { iron: 40, ice: 10 });
  play(bo, { iron: 40, ice: 10 });
});

describe('who may put something in the racks of a room', () => {
  it('is everybody, until who may edit it says who else: nobody, or those named', () => {
    const who = () => [ann, bo, cy].map((one) => {
      play(one);
      return mayUse(edits());
    });
    expect([who(), usersNoted()]).toEqual([[true, true, true], 'all']);
    play(ann);
    letUse('nobody', true);
    expect(who()).toEqual([true, false, false]);
    letUse(bo, true);
    expect([who(), usersNoted()]).toEqual([[true, true, false], [bo]]);
    letUse(cy, true);
    letUse(bo, true);
    expect(who()).toEqual([true, false, true]);
    letUse('all', true);
    expect(who()).toEqual([true, true, true]);
  });

  it('is said by nobody else, nor while the room is on its way', () => {
    letUse('nobody', false);
    askShare(10, false);
    arrived = false;
    letUse('nobody', true);
    askShare(10, true);
    expect([usersNoted(), shareNoted()]).toEqual(['all', 0]);
  });

  it('keeps nobody from what is theirs in there, but nothing more goes in, by hand or in a crate', async () => {
    const [inRack, onFloor] = [crate(0), crate()];
    await put(inRack, 'iron', 10);
    letOpen(inRack, cy);
    play(ann);
    letUse(cy, true);
    play(bo);
    expect([movable(crateOf(inRack)!, 'in', 'iron', at()), await put(inRack, 'iron'), inIt(inRack)]).toEqual([0, 0, oreOf({ iron: 10 })]);
    expect([await put(onFloor, 'iron', 5), await take(inRack, 'iron', 4)]).toEqual([5, 4]);
    expect([await carry(onFloor, 1), bayWith(onFloor)]).toEqual(['racks', undefined]);
    expect([whyNotDown(around, undefined, 'rack'), whyNotDown(around, undefined, 'either'), whyNotDown(around)]).toEqual(['racks', null, null]);
    expect([await down(), bayWith(onFloor)]).toEqual([expect.objectContaining({ id: onFloor }), undefined]);
    expect([await carry(inRack), inIt(inRack)]).toEqual([expect.objectContaining({ id: inRack }), oreOf({ iron: 6 })]);
    // Who is named may, and who may edit the room.
    const other = crate(2);
    for (const one of [cy, ann]) {
      play(one);
      expect(await put(other, 'iron', 3)).toBe(3);
    }
  });

  it('goes for building materials as well', async () => {
    addMaterials({ ...noMaterials(), beam: 9 });
    const id = crate(0);
    play(ann);
    letUse('nobody', true);
    expect(await put(id, 'beam', 5)).toBe(5);
    // (Somebody who may use the room's materials, but not its racks.)
    play(bo);
    const builder = at({ editsRoom: () => true });
    expect(movable(crateOf(id)!, 'in', 'beam', builder)).toBe(4);
    expect(movable(crateOf(id)!, 'in', 'beam', { ...builder, editsRoom: () => false }, atHand(builder))).toBe(0);
  });
});

describe('the room’s share', () => {
  const ask = (share: 0 | 10 | 20): void => {
    const was = player.me;
    play(ann);
    askShare(share, true);
    play(was);
  };

  it('goes out of what players put in a crate in a rack, and on the floor none does', async () => {
    const [id, other] = [crate(0), crate()];
    expect([await put(id, 'iron', 10), got()]).toEqual([10, noOre()]);
    ask(20);
    // (What went in before the room asked for any is none of that.)
    expect([await put(id, 'iron'), inIt(id), got(), readPack().iron]).toEqual([30, oreOf({ iron: 39 }), oreOf({ iron: 1 }), 0]);
    expect([await put(other, 'ice', 5), inIt(other), got()]).toEqual([5, oreOf({ ice: 5 }), oreOf({ iron: 1 })]);
    // It is a crate's worth like any other to a ship, and to nobody's eye.
    expect([unitsInCrates(), isFullOfCrates(), crates().find(({ id: one }) => one === shareIdOf('home'))]).toEqual([45, false, expect.objectContaining({ stands: true })]);
  });

  it('is the same however few go in at a time, and nothing of what who may edit the room puts in', async () => {
    const id = crate(0);
    ask(10);
    for (let i = 0; i < 25; i++) await put(id, 'iron', 1);
    expect([got(), inIt(id)]).toEqual([oreOf({ iron: 2 }), oreOf({ iron: 23 })]);
    play(ann);
    expect([shareFor(true), await put(id, 'iron', 20), got(), inIt(id)]).toEqual([0, 20, oreOf({ iron: 2 }), oreOf({ iron: 43 })]);
  });

  it('is every tenth unit that a player puts in, whichever crates those go in, and each has a count of their own', async () => {
    ask(10);
    const ids = [0, 1, 2, 3].map((bay) => crate(bay));
    for (const id of [...ids, ...ids]) await put(id, 'iron', 4);
    expect([oreTotal(got()), ids.map((id) => oreTotal(inIt(id)!))]).toEqual([3, [7, 8, 7, 7]]);
    play(cy);
    await put(ids[0], 'iron', 9);
    expect(oreTotal(got())).toBe(3);
    await put(ids[1], 'ice', 1);
    expect(oreTotal(got())).toBe(4);
    // Nor is it ever more, if they carry one out for each unit that they add on the floor.
    play(bo, { ice: 50 });
    const [id, had] = [ids[3], oreTotal(got())];
    for (let i = 0; i < 18; i++) {
      await carry(id);
      await put(id, 'ice', 1);
      await carry(id, 3);
    }
    expect([oreTotal(got()) - had, bayWith(id)?.no]).toEqual([2, 3]);
  });

  it('leaves nothing behind until there is some of it, and one crate of the room’s own after that', async () => {
    const [id, share] = [crate(0), shareIdOf('home')];
    ask(20);
    await put(id, 'iron', 19);
    expect([crateOf(share), stores.get(bo.key)!.get('ssf-ore-pack')!.includes('share-')]).toEqual([undefined, false]);
    let written = 0;
    room.getMap('crates').observe(({ keysChanged }) => { if (keysChanged.has(`crate:${share}`)) written++; });
    for (const units of [1, 20]) await put(id, 'iron', units);
    expect([got(), crateOf(share)!.label, written]).toEqual([oreOf({ iron: 2 }), { by: THE_ROOM, at: 0, opens: [] }, 1]);
  });

  it('goes out of a crate that comes in from the floor or from another room, of what there is the most of', async () => {
    ask(10);
    const id = crate();
    await put(id, 'iron', 12);
    await put(id, 'ice', 10);
    expect(await carry(id, 1)).toMatchObject({ id });
    expect([inIt(id), got(), bayWith(id)]).toEqual([oreOf({ iron: 10, ice: 10 }), oreOf({ iron: 2 }), { rack: 'rack', no: 1 }]);
    // Aboard with it, to another room, where every tenth unit is for that.
    await pickUp(id, around);
    const home = room;
    enter(new Y.Doc(), 'next');
    writeFurnitureItem(piece('rack', 'cargo-rack', 0, 0));
    ask(10);
    const there = await down(2) as { id: string };
    expect([there.id === id, inIt(there.id), got()]).toEqual([false, oreOf({ iron: 8, ice: 10 }), oreOf({ iron: 2 })]);
    enter(home);
    expect(got()).toEqual(oreOf({ iron: 2 }));
  });

  it('is told beforehand, for what goes in and for the crate that one has with them', async () => {
    ask(10);
    const id = crate();
    await put(id, 'iron', 20);
    const held = await pickUp(id, around);
    if (typeof held === 'string') throw new Error(held);
    const due = (what: Parameters<typeof dueOf>[0], editsRoom = edits): Cargo => dueOf(what, { editsRoom }).ore;
    expect([due(held), due(null), due({ kind: 'parasol', id: 'x', room: 'home' })]).toEqual([oreOf({ iron: 2 }), noOre(), noOre()]);
    expect(due(held, () => true)).toEqual(noOre());
    ask(0);
    expect(due(held)).toEqual(noOre());
    ask(20);
    expect(due(held)).toEqual(oreOf({ iron: 1 }));
    await down(0);
    expect(got()).toEqual(oreOf({ iron: 1 }));
  });

  it('is given once for each unit, whichever bay the crate goes in, and not for what is in there', async () => {
    const id = crate(0);
    await put(id, 'iron', 20);
    ask(10);
    for (const bay of [1, undefined, 2]) await carry(id, bay);
    expect([got(), inIt(id), bayWith(id)?.no]).toEqual([noOre(), oreOf({ iron: 20 }), 2]);
    // On the floor some of it goes out, and some more comes in: that is new.
    await carry(id);
    expect(paidFor(id)).toBe(20);
    await take(id, 'iron', 12);
    expect(paidFor(id)).toBe(8);
    await put(id, 'ice', 10);
    await put(id, 'iron', 1);
    expect(paidFor(id)).toBe(8);
    await carry(id, 3);
    expect([got(), inIt(id), bayWith(id)?.no]).toEqual([oreOf({ ice: 1 }), oreOf({ iron: 9, ice: 9 }), 3]);
    // What is taken out of one in a rack has not given any for what goes in later.
    await take(id, 'ice', 7);
    await carry(id);
    expect(paidFor(id)).toBe(11);
    // With nothing left in it there is nothing that has given any.
    for (const kind of ['iron', 'ice'] as const) await take(id, kind);
    expect(paidFor(id)).toBe(0);
    await carry(id, 0);
    expect([oreTotal(got()), bayWith(id)?.no]).toEqual([1, 0]);
  });

  it('is none of building materials', async () => {
    play(ann);
    addMaterials({ ...noMaterials(), beam: 30 });
    const id = crate();
    letOpen(id, bo);
    await put(id, 'beam', 30);
    await put(id, 'iron', 10);
    ask(10);
    play(bo);
    // (With a pallet jack: it is too heavy for one's arms.)
    stores.get(bo.key)!.set('ssf-ore-pack', JSON.stringify({ id: 'Bo', arms: { kind: 'pallet-jack', id: 'jack', room: 'home' } }));
    expect(await carry(id, 0)).toMatchObject({ id });
    expect([inIt(id), got()]).toEqual([{ ...oreOf({ iron: 9 }), beam: 30 }, oreOf({ iron: 1 })]);
  });

  it('is not part of what a player may take back out of somebody else’s crate', async () => {
    ask(10);
    const id = crate(0);
    play(cy);
    const by = at();
    await put(id, 'iron', 20, by);
    expect(by.back).toEqual(oreOf({ iron: 18 }));
    expect([await take(id, 'iron', Infinity, by), by.back, inIt(id), got()]).toEqual([18, noOre(), noOre(), oreOf({ iron: 2 })]);
  });

  it('is nothing that makes up for what came out twice', async () => {
    ask(10);
    const id = crate(0);
    // (Somebody who was out of touch took 25 that were gone by then.)
    noteCrateCount(id, 'dee', { in: noOre(), out: oreOf({ iron: 25 }) });
    await put(id, 'iron', 20);
    expect([inIt(id), got()]).toEqual([noOre(), noOre()]);
    await put(id, 'iron', 6);
    expect([inIt(id), got()]).toEqual([oreOf({ iron: 1 }), noOre()]);
    await put(id, 'iron', 14);
    expect([inIt(id), got()]).toEqual([oreOf({ iron: 13 }), oreOf({ iron: 2 })]);
    // (Or that they took out of one which the player has in their arms by now.)
    play(bo, { iron: 20 });
    const [other, had] = [crate(), got()];
    await put(other, 'iron', 20);
    const held = await pickUp(other, around);
    if (typeof held === 'string') throw new Error(held);
    noteCrateCount(other, 'dee', { in: noOre(), out: oreOf({ iron: 19 }) });
    expect(dueOf(held, around).ore).toEqual(oreOf({ iron: 1 }));
    await down(1);
    expect([inIt(other), oreTotal(got()) - oreTotal(had)]).toEqual([noOre(), 1]);
  });

  it('is there for who may edit the room, as much as fits into their pack', async () => {
    ask(10);
    const id = crate(0);
    await put(id, 'iron');
    await put(id, 'ice');
    expect(got()).toEqual(oreOf({ iron: 4, ice: 1 }));
    expect([await takeShare(edits), readPack()]).toEqual([{ took: noOre(), rest: noOre() }, noOre()]);
    play(ann, { iron: 47 });
    expect([await takeShare(edits), readPack(), got()]).toEqual([{ took: oreOf({ iron: 3 }), rest: oreOf({ iron: 1, ice: 1 }) }, oreOf({ iron: 50 }), oreOf({ iron: 1, ice: 1 })]);
    play(ann, {});
    expect([await takeShare(edits), readPack(), got()]).toEqual([{ took: oreOf({ iron: 1, ice: 1 }), rest: noOre() }, oreOf({ iron: 1, ice: 1 }), noOre()]);
  });

  it('is news for who may edit the room, once a visit, and as the first of it comes in', async () => {
    ask(10);
    const id = crate(0);
    expect([tendShare(true), tendShare(true)]).toEqual([null, null]);
    await put(id, 'iron', 30);
    expect([tendShare(false), tendShare(true), tendShare(true)]).toEqual([null, oreOf({ iron: 3 }), null]);
    await put(id, 'ice');
    expect(tendShare(true)).toBeNull();
    // They come back to it, and hear of it once all of the room is there.
    const [home, away] = [room, new Y.Doc()];
    enter(away, 'elsewhere');
    expect(tendShare(true)).toBeNull();
    enter(home);
    arrived = false;
    expect(tendShare(true)).toBeNull();
    arrived = true;
    expect([tendShare(true), tendShare(true)]).toEqual([oreOf({ iron: 3, ice: 1 }), null]);
    // Once it is out, the next that comes in is news again.
    play(ann, {});
    await takeShare(edits);
    expect(tendShare(true)).toBeNull();
    play(cy);
    await put(id, 'iron', 10);
    expect([tendShare(true), tendShare(true)]).toEqual([oreOf({ iron: 1 }), null]);
  });

  it('comes to the same for two who give it out of touch, and for one who was cut off', async () => {
    ask(10);
    const [one, two] = [crate(0), crate(1)];
    const [here, other] = [room, copyOf(room)];
    await put(one, 'iron', 20);
    enter(other);
    play(cy);
    await put(two, 'ice', 10);
    meet(here, other);
    expect(got()).toEqual(oreOf({ iron: 2, ice: 1 }));
    // Bo's game is cut off right after the next one: the room hears of it on the next visit.
    const before = copyOf(here);
    enter(here);
    play(bo);
    await put(one, 'iron', 20);
    enter(before);
    expect([inIt(one), got()]).toEqual([oreOf({ iron: 18 }), oreOf({ iron: 2, ice: 1 })]);
    settleCrates();
    expect([inIt(one), got()]).toEqual([oreOf({ iron: 36 }), oreOf({ iron: 4, ice: 1 })]);
  });

  it('is not lost with a room that never heard of any of it', async () => {
    const empty = copyOf(room);
    ask(10);
    const id = crate(0);
    await put(id, 'iron', 20);
    enter(empty);
    settleMoves();
    expect([inIt(id), got(), crateOf(id)?.stands]).toEqual([oreOf({ iron: 18 }), oreOf({ iron: 2 }), false]);
  });

  it('is not taken where the pack cannot be kept', async () => {
    ask(10);
    const id = crate(0);
    const by = at();
    full = true;
    expect([await put(id, 'iron', 20, by), inIt(id), got(), by.back, log()]).toEqual(['unsaved', noOre(), noOre(), noOre(), []]);
    // (Nor where it can't any more, right after what goes in. That stays in there then.)
    full = false;
    const { getItem, setItem } = localStorage;
    vi.stubGlobal('localStorage', { getItem, setItem: (k: string, v: string) => { setItem(k, v); full = true; } });
    expect([await put(id, 'iron', 20, by), inIt(id), got(), by.back, log()]).toEqual([20, oreOf({ iron: 20 }), noOre(), oreOf({ iron: 20 }), ['Bo in 0: 20']]);
  });
});

describe('the log of a rack', () => {
  it('says what each player put in and took out, crates too, and what of it was for the room', async () => {
    play(ann);
    askShare(10, true);
    play(bo);
    const id = crate();
    await put(id, 'iron', 20);
    await carry(id, 0);
    await take(id, 'iron', 3);
    await put(id, 'ice', 10);
    expect(log()).toEqual(['Bo in 0: 10 (1)', 'Bo out 0: 3', 'Bo put 0: 20 (2)']);
    play(cy);
    await put(id, 'iron', 1);
    expect(log().at(0)).toBe('Cy in 0: 1');
    play(bo);
    await carry(id, 3);
    expect(log().slice(0, 2)).toEqual(['Bo put 3: 25', 'Bo took 0: 25']);
  });

  it('has a line for a crate that is put away out of it, and none for what goes on elsewhere', async () => {
    const [id, onFloor] = [crate(1), crate()];
    await put(onFloor, 'iron', 5);
    await take(onFloor, 'iron', 2);
    goesAway(onFloor);
    expect([log(), paidFor(onFloor)]).toEqual([[], 0]);
    await put(id, 'ice', 4);
    goesAway(id);
    deleteFurnitureItem(id);
    expect([log(), paidFor(id)]).toEqual([['Bo took 1: 4', 'Bo in 1: 4'], 4]);
    const empty = crate(2);
    takeAway(empty, false);
    expect([log().at(0), readAllFurniture().has(empty)]).toEqual(['Bo took 2: 0', false]);
    // (Nobody but whose it is takes that away.)
    const theirs = crate(2);
    play(cy);
    takeAway(theirs, false);
    expect([log().at(0), readAllFurniture().has(theirs)]).toEqual(['Bo took 2: 0', true]);
  });

  it('is kept by rack and by player, and two who were out of touch lose nothing of it', async () => {
    writeFurnitureItem(piece('rack:2', 'cargo-rack', 3, 0));
    writeCrate('crate-b', { by: cy, at: 1, opens: 'all' }, { ...piece('crate-b', 'cargo-crate', 0, 0), bay: bayOf('rack:2', 0) });
    const id = crate(0);
    const [here, other] = [room, copyOf(room)];
    await put(id, 'iron', 1);
    await put('crate-b', 'iron', 7);
    enter(other);
    play(cy);
    await put(id, 'iron', 2);
    meet(here, other);
    expect([log().sort(), log('rack:2')]).toEqual([['Bo in 0: 1', 'Cy in 0: 2'], ['Bo in 0: 7']]);
    // What somebody wrote where it does not belong is no log of this player's.
    room.getMap('racks').set('log:rack:x', { by: bo, lines: [{ did: 'in', at: 1, crate: 'crate-a', no: 0, what: { iron: 9 } }] });
    room.getMap('racks').set('log:rack:y', 'nonsense');
    expect(log().sort()).toEqual(['Bo in 0: 1', 'Cy in 0: 2']);
  });
});

describe('a rack that is gone', () => {
  it('takes its log along, and no other’s', async () => {
    writeFurnitureItem(piece('rack:2', 'cargo-rack', 3, 0));
    writeCrate('crate-b', { by: bo, at: 1, opens: [] }, { ...piece('crate-b', 'cargo-crate', 0, 0), bay: bayOf('rack:2', 0) });
    await put(crate(0), 'iron', 1);
    await put('crate-b', 'iron', 2);
    play(cy);
    await put('crate-b', 'ice', 3);
    const left = (): string[] => [...room.getMap('racks').keys()].filter((key) => key.startsWith('log:'));
    expect([log().length, log('rack:2').length, left().length]).toEqual([1, 2, 3]);
    forgetLogs('rack');
    expect([log(), log('rack:2').length, left().length]).toEqual([[], 2, 2]);
    // (Nor is anything written for one that has none.)
    let writes = 0;
    room.on('afterTransaction', () => { writes++; });
    forgetLogs('rack');
    forgetLogs('rack:2:x');
    expect([writes, left().length]).toEqual([0, 2]);
    forgetLogs('rack:2');
    expect(left()).toEqual([]);
  });

  it('is, with all crates, once the room gets another set of furniture, unless it has one that is called the same', async () => {
    play(ann);
    askShare(10, true);
    play(bo);
    writeFurnitureItem(piece('other', 'cargo-rack', 3, 0));
    writeFurnitureItem(piece('third', 'cargo-rack', 3, 3));
    const [id, onFloor] = [crate(0), crate()];
    await put(id, 'iron', 20);
    await put(onFloor, 'iron', 5);
    writeCrate('crate-b', { by: bo, at: 1, opens: [] }, { ...piece('crate-b', 'cargo-crate', 0, 0), bay: bayOf('other', 1) });
    writeCrate('crate-c', { by: bo, at: 1, opens: [] }, { ...piece('crate-c', 'cargo-crate', 0, 0), bay: bayOf('third', 1) });
    await put('crate-b', 'ice', 3);
    await put('crate-c', 'ice', 4);
    play(ann);
    dropRacks([{ id: 'rack', kind: 'cargo-rack' }, { id: 'third', kind: 'sofa-back' }]);
    expect([log(), log('other'), log('third')]).toEqual([['Ann took 0: 18', 'Bo in 0: 20 (2)'], [], []]);
    // The room had its share of what was in them.
    expect([id, 'crate-b', 'crate-c', onFloor].map(paidFor)).toEqual([18, 3, 4, 0]);
  });
});

describe('what others wrote about the racks', () => {
  it('makes sense, or holds for nobody', () => {
    const map = room.getMap('racks');
    for (const [who, is] of [[['x', bo, { key: '' }], [bo]], [5, []], [null, []], ['all', 'all']] as const) {
      map.set('who', who);
      expect(usersNoted()).toEqual(is);
    }
    for (const [share, is] of [[20, 20], [5, 0], ['10', 0], [-10, 0]] as const) {
      map.set('share', share);
      expect(shareNoted()).toBe(is);
    }
    for (const [paid, is] of [[7, 7], [-7, 0], ['7', 0], [1.5, 0], [null, 0]] as const) {
      map.set('paid:crate-a', paid);
      expect(paidFor('crate-a')).toBe(is);
    }
  });

  it('is nothing where there is no room', () => {
    const doc = new Y.Doc();
    bindWarehouseDoc(doc);
    letUse('nobody', true);
    doc.destroy();
    expect([usersNoted(), shareNoted(), logsOf('rack'), paidFor('crate-a')]).toEqual(['all', 0, [], 0]);
  });
});
