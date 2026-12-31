// cratesHere.ts and cratesDoc.ts tests: ore goes between the pack and a crate, and building
// materials between the room and it, and neither gets lost or doubled on the way; and only who
// may opens it, names others on it, or takes it away.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import type { Cargo, SomeCargo } from './cargo';
import { CRATE_LIMIT, MAX_CRATES } from './crates';
import { bindCratesDoc, countBy, crateOf, crates, noteCrateCount, noteFreighted, noteToldFreight, subscribeCrates, unitsInCrates, writeCrate } from './cratesDoc';
import {
  atHand, leftForMe, letOpen, mayPutOut, mayTakeAway, movable, moveCargo, newCrate, payFor, putOutAgain, sendTo, settleCrates, takeAway, type AtCrate, type FindSpot,
} from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { MAX_MATERIAL, noMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { MAX_BUILD_SCAN, addMaterials, bindModuleBuildDoc, cratedParts, noteCratedParts, readRoomBuilds, startModuleBuild } from './moduleBuildDoc';
import { lengthSteps } from './moduleSize';
import { noOre, oreOf } from './ore';
import { cratedAll, readPack, spendOre } from './orePack';

const ann = { key: 'ann-key', name: 'Ann' };
const bo = { key: 'bo-key', name: 'Bo' };
const stores = new Map<string, Map<string, string>>();
let full = false;
let room: Y.Doc;

/** This player's browser, with so much in their pack. */
function play(who: typeof ann, ore?: Parameters<typeof oreOf>[0]): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (ore) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get(who.key)!.get('ssf-ore-pack') ?? '{}'), ...oreOf(ore), id: who.name }));
}
function enter(doc: Y.Doc, of = 'home'): void {
  room = doc;
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, of);
  bindCratesDoc(doc);
}
const sofa = { id: 'sofa', kind: 'sofa-back' as const, pos: { x: 3, z: 3 }, rot: 0 as const, movable: true };
const beside: FindSpot = () => ({ x: 1, z: 2 });
const at = (left = Infinity, back: Cargo = noOre(), edits = true): AtCrate => ({ left: () => left, editsRoom: () => edits, back });
/** A new crate of this player's. */
function crate(when = 5): string {
  const put = newCrate(beside, when);
  if (typeof put === 'string') throw new Error(put);
  return put.id;
}

beforeEach(() => {
  stores.clear();
  full = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(player.me.key)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  enter(new Y.Doc());
  writeFurnitureItem(sofa);
  play(ann, { iron: 20, ice: 5 });
});

describe('ore between the pack and a crate', () => {
  it('goes in no further than a ship can carry, though another tab of the same player filled it up a moment ago', async () => {
    const aboard = { ...at(), left: () => 10 - unitsInCrates() - readRoomBuilds().stock.beam };
    const id = crate();
    expect(await moveCargo(id, 'in', 'iron', 7, aboard)).toBe(7);
    const [here, other] = [room, new Y.Doc()];
    Y.applyUpdate(other, Y.encodeStateAsUpdate(here));
    // One more goes in over there, and two beams are made. Nobody has told this tab yet.
    enter(other);
    expect(await moveCargo(id, 'in', 'iron', 1, aboard)).toBe(1);
    expect(spendOre(oreOf({ iron: 4 }), { ...noMaterials(), beam: 2 }, 'home')).toBe(true);
    enter(here);
    expect(aboard.left()).toBe(3);
    expect(await moveCargo(id, 'in', 'iron', 5, aboard)).toBe(0);
    expect([aboard.left(), readPack().iron]).toEqual([0, 20 - 8 - 4]);
  });

  it('goes in and comes out, as much as was asked for and there is room for', async () => {
    const id = crate();
    expect(await moveCargo(id, 'in', 'iron', 8, at())).toBe(8);
    expect(await moveCargo(id, 'in', 'ice', Infinity, at())).toBe(5);
    expect([crateOf(id)?.ore, readPack()]).toEqual([oreOf({ iron: 8, ice: 5 }), oreOf({ iron: 12 })]);
    expect(unitsInCrates(room)).toBe(13);
    expect(await moveCargo(id, 'out', 'iron', 3, at())).toBe(3);
    expect(await moveCargo(id, 'out', 'copper', 3, at())).toBe(0);
    expect([crateOf(id)?.ore, readPack()]).toEqual([oreOf({ iron: 5, ice: 5 }), oreOf({ iron: 15 })]);
  });

  it('goes in up to what a crate holds, and what the ship can still carry', async () => {
    const id = crate();
    play(ann, { iron: 50 });
    expect(await moveCargo(id, 'in', 'iron', Infinity, at(30))).toBe(30);
    expect(await moveCargo(id, 'in', 'iron', Infinity, at(0))).toBe(0);
    play(bo, { silica: 50 });
    expect(await moveCargo(id, 'in', 'silica', Infinity, at())).toBe(CRATE_LIMIT - 30);
    expect(movable(crateOf(id)!, 'in', 'silica', at())).toBe(0);
    // Two who each fill it, out of touch with each other, make it more than full.
    noteCrateCount(id, 'cy', { in: oreOf({ iron: 30 }), out: noOre() });
    expect(movable(crateOf(id)!, 'in', 'silica', at())).toBe(0);
  });

  it('comes out as far as the pack has room', async () => {
    const id = crate();
    await moveCargo(id, 'in', 'iron', Infinity, at());
    play(ann, { copper: 45, iron: 0, ice: 0 });
    expect(await moveCargo(id, 'out', 'iron', Infinity, at())).toBe(5);
    expect([crateOf(id)?.ore.iron, readPack()]).toEqual([15, oreOf({ copper: 45, iron: 5 })]);
  });

  it('is handed to a friend who is named on it, and to nobody else', async () => {
    const id = crate();
    await moveCargo(id, 'in', 'iron', Infinity, at());
    play(bo, {});
    expect(await moveCargo(id, 'out', 'iron', Infinity, at())).toBe(0);
    expect(cratedAll().crates.size).toBe(0); // not a word of it is written
    play(ann);
    letOpen(id, bo);
    play(bo);
    expect(await moveCargo(id, 'out', 'iron', 15, at())).toBe(15);
    expect([crateOf(id)?.ore.iron, readPack().iron]).toEqual([5, 15]);
    play({ key: 'cy-key', name: 'Cy' }, {});
    expect(await moveCargo(id, 'out', 'iron', 5, at())).toBe(0);
    play(ann);
    letOpen(id, 'all');
    play({ key: 'cy-key', name: 'Cy' });
    expect(await moveCargo(id, 'out', 'iron', 5, at())).toBe(5);
  });

  it('can be taken back by anybody who has just put it in', async () => {
    const id = crate();
    await moveCargo(id, 'in', 'iron', 5, at());
    play(bo, { iron: 9 });
    await moveCargo(id, 'in', 'iron', Infinity, at());
    expect(await moveCargo(id, 'out', 'iron', Infinity, at(Infinity, oreOf({ iron: 9 })))).toBe(9);
    expect([crateOf(id)?.ore.iron, readPack().iron]).toEqual([5, 9]);
  });

  it('is taken back once, however fast one presses', async () => {
    const id = crate();
    await moveCargo(id, 'in', 'iron', 10, at());
    // Another tab has the pack for a moment, and both presses wait for it.
    let turn: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: (_: string, run: () => unknown) => (turn = turn.then(run)) } });
    play(bo, { iron: 3 });
    const bos = at();
    expect(await moveCargo(id, 'in', 'iron', Infinity, bos)).toBe(3);
    expect(bos.back).toEqual(oreOf({ iron: 3 }));
    expect(await Promise.all([moveCargo(id, 'out', 'iron', Infinity, bos), moveCargo(id, 'out', 'iron', Infinity, bos)])).toEqual([3, 0]);
    expect([crateOf(id)?.ore.iron, readPack().iron, bos.back]).toEqual([10, 3, noOre()]);
  });

  it('makes up for what was taken twice, though the crate or the ship is full', async () => {
    const id = crate();
    noteCrateCount(id, 'cy', { in: oreOf({ ice: 50 }), out: oreOf({ iron: 4 }) });
    expect(crateOf(id)).toMatchObject({ ore: oreOf({ ice: 50 }), owes: oreOf({ iron: 4 }) });
    expect(['iron', 'ice'].map((kind) => movable(crateOf(id)!, 'in', kind as 'iron' | 'ice', at(0)))).toEqual([4, 0]);
    expect(await moveCargo(id, 'in', 'iron', Infinity, at(0))).toBe(4);
    expect(crateOf(id)).toMatchObject({ ore: oreOf({ ice: 50 }), owes: noOre() });
    // As far as there is room beside that; and none is made in one that is over full.
    noteCrateCount(id, 'cy', { in: oreOf({ ice: 50 }), out: oreOf({ iron: 7, ice: 5 }) });
    expect(movable(crateOf(id)!, 'in', 'iron', at(2))).toBe(3 + 2);
    noteCrateCount(id, 'cy', { in: oreOf({ ice: 90 }), out: oreOf({ iron: 7, ice: 5 }) });
    expect(movable(crateOf(id)!, 'in', 'iron', at())).toBe(3);
  });

  it('stays where it is on a copy of the room from before, where the pack can’t be kept, and once the player has left', async () => {
    const id = crate();
    setRoomStateArrivedCheck(() => false);
    expect(await moveCargo(id, 'in', 'iron', 5, at())).toBe('coming');
    setRoomStateArrivedCheck(() => true);
    full = true;
    expect(await moveCargo(id, 'in', 'iron', 5, at())).toBe('unsaved');
    full = false;
    expect([crateOf(id)?.ore, readPack()]).toEqual([noOre(), oreOf({ iron: 20, ice: 5 })]);
    // Another tab has the pack, and the player walks out meanwhile, or even comes back.
    const here = room;
    for (const next of [() => {}, () => enter(here)]) {
      vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { enter(new Y.Doc()); next(); return run(); } } });
      expect([await moveCargo(id, 'in', 'iron', 5, at()), readPack().iron]).toEqual(['coming', 20]);
      enter(here);
    }
    expect(crateOf(id)?.ore).toEqual(noOre());
  });

  it('is in the room’s record on the next visit where the last one was cut off in between', async () => {
    const id = crate();
    const before = Y.encodeStateAsUpdate(room);
    await moveCargo(id, 'in', 'iron', 12, at());
    const again = new Y.Doc();
    Y.applyUpdate(again, before);
    enter(again);
    expect([crateOf(id)?.ore.iron, readPack().iron]).toEqual([0, 8]);
    setRoomStateArrivedCheck(() => false);
    settleCrates();
    expect(crateOf(id)?.ore.iron).toBe(0);
    setRoomStateArrivedCheck(() => true);
    settleCrates();
    expect(crateOf(id)?.ore.iron).toBe(12);
    // And that is settled once: nothing more is written for it.
    const writes = vi.fn();
    subscribeCrates(writes);
    settleCrates();
    expect(writes).not.toHaveBeenCalled();
    expect([...cratedAll().crates.keys()]).toEqual([id]);
    // Whoever is at the crate before that finds it as it should be.
    const once = new Y.Doc();
    Y.applyUpdate(once, before);
    enter(once);
    expect(await moveCargo(id, 'out', 'iron', Infinity, at())).toBe(12);
  });

  it('has no room to go to as long as there is none, as when the game has just been opened', async () => {
    vi.resetModules();
    const { settleCrates: settle } = await import('./cratesHere');
    expect(() => settle()).not.toThrow();
  });
});

describe('🧱 building materials', () => {
  const mats = (more: Partial<Materials>): Materials => ({ ...noMaterials(), ...more });
  const cargo = (more: SomeCargo): Cargo => ({ ...noOre(), ...more });
  const stock = (): Materials => readRoomBuilds().stock;

  it('go out of the room’s own into a crate, but for those that its builds will use, and none through the pack', async () => {
    addMaterials(mats({ beam: 40, copper: 6 }));
    const id = crate();
    play(ann, { iron: 50, ice: 0 });
    expect(await moveCargo(id, 'in', 'pipe', 4, at())).toBe(4);
    expect([crateOf(id)?.ore, stock(), readPack()]).toEqual([cargo({ pipe: 4 }), mats({ beam: 40, copper: 2 }), oreOf({ iron: 50 })]);
    // The room is about to be made longer.
    const [dims, to] = [{ cols: 2, rows: 2 }, { cols: 2, rows: 3 }];
    startModuleBuild({ kind: 'longer', roomId: 'home', name: 'Hub', dims, to, end: 'y+', steps: lengthSteps(dims, to) }, 5);
    const { spare } = readRoomBuilds();
    expect(spare.beam).toBeGreaterThan(0);
    expect(spare).toEqual(mats({ beam: spare.beam }));
    expect(atHand(at())).toMatchObject({ pack: oreOf({ iron: 50 }), spare });
    expect(await moveCargo(id, 'in', 'beam', Infinity, at())).toBe(spare.beam);
    expect(await moveCargo(id, 'in', 'pipe', Infinity, at())).toBe(0);
    expect([crateOf(id)?.ore, stock()]).toEqual([cargo({ pipe: 4, beam: spare.beam }), mats({ beam: 40 - spare.beam, copper: 2 })]);
  });

  it('go in up to what the crate holds, whatever the ship can still carry, as it has them aboard already', async () => {
    addMaterials(mats({ beam: 90 }));
    const id = crate();
    await moveCargo(id, 'in', 'iron', 10, at());
    expect(await moveCargo(id, 'in', 'beam', Infinity, at(0))).toBe(CRATE_LIMIT - 10);
    expect(await moveCargo(id, 'in', 'iron', 1, at())).toBe(0);
  });

  it('come out of it for the room that it stands in, however full the pack is', async () => {
    addMaterials(mats({ beam: 9 }));
    const id = crate();
    await moveCargo(id, 'in', 'beam', 8, at());
    const inIt = Y.encodeStateAsUpdate(room);
    play(ann, { iron: 50, ice: 0 });
    // (It has been carried next door.)
    const next = new Y.Doc();
    enter(next, 'next');
    writeFurnitureItem(sofa);
    const there = crate();
    noteCrateCount(there, 'carried', { in: cargo({ beam: 8 }), out: noOre() });
    expect(await moveCargo(there, 'out', 'beam', 5, at(0))).toBe(5);
    expect([crateOf(there)?.ore, stock(), readPack()]).toEqual([cargo({ beam: 3 }), mats({ beam: 5 }), oreOf({ iron: 50 })]);
    // The room they came from has its own count of them, and this one too.
    expect(cratedParts('Ann')).toEqual({ used: noMaterials(), back: mats({ beam: 5 }) });
    const home = new Y.Doc();
    Y.applyUpdate(home, inIt);
    enter(home);
    expect([stock(), cratedParts('Ann')]).toEqual([mats({ beam: 1 }), { used: mats({ beam: 8 }), back: noMaterials() }]);
  });

  it('stay where they are, on either side, once the room can note no more of them', async () => {
    addMaterials(mats({ beam: 30, plate: 30 }));
    const id = crate();
    await moveCargo(id, 'in', 'beam', 10, at());
    await moveCargo(id, 'in', 'plate', 10, at());
    // (One who has moved a million of them, less a few.)
    noteCratedParts('Ann', { used: mats({ beam: MAX_MATERIAL - 4, plate: 10 }), back: mats({ beam: MAX_MATERIAL - 14, plate: MAX_MATERIAL - 1 }) });
    addMaterials(mats({ beam: 50 }));
    const all = (): number[] => [crateOf(id)!.ore.beam!, stock().beam, crateOf(id)!.ore.plate!, stock().plate];
    const before = all();
    expect([atHand(at()).spare.beam, atHand(at()).stuck.beam, atHand(at()).stuck.insulation]).toEqual([4, stock().beam - 4, 0]);
    expect(await moveCargo(id, 'in', 'beam', Infinity, at())).toBe(4);
    expect(await moveCargo(id, 'in', 'beam', Infinity, at())).toBe(0);
    expect(await moveCargo(id, 'out', 'plate', Infinity, at())).toBe(1);
    expect(await moveCargo(id, 'out', 'plate', Infinity, at())).toBe(0);
    expect(await moveCargo(id, 'in', 'plate', 3, at())).toBe(3);
    expect(all()).toEqual([before[0] + 4, before[1] - 4, before[2] + 2, before[3] - 2]);
    // Bo has a count of their own, for as long as the room has a place for it.
    play(bo, { iron: 5 });
    letOpen(id, 'all');
    const map = room.getMap('moduleBuild');
    while (map.size < MAX_BUILD_SCAN) map.set(`junk:${map.size}`, 0);
    expect(atHand(at())).toEqual({ pack: readPack(), spare: noMaterials(), stuck: stock(), takes: noMaterials() });
    expect(atHand(at(Infinity, noOre(), false)).stuck).toEqual(noMaterials());
    for (const way of ['in', 'out'] as const) for (const kind of ['beam', 'plate'] as const) expect(await moveCargo(id, way, kind, 1, at())).toBe(0);
    map.delete('junk:40');
    expect(await moveCargo(id, 'out', 'plate', 2, at(Infinity, cargo({ plate: 2 })))).toBe(2);
    expect(map.size).toBe(MAX_BUILD_SCAN);
    expect(await moveCargo(id, 'out', 'plate', 2, at(Infinity, cargo({ plate: 2 })))).toBe(2);
    // With one more nobody can tell what there is of them here. Ore is no matter to that.
    map.set('junk', 0);
    const there = [crateOf(id)?.ore, cratedParts('Bo')];
    for (const way of ['in', 'out'] as const) for (const kind of ['beam', 'plate'] as const) expect(await moveCargo(id, way, kind, 1, at(Infinity, cargo({ plate: 2 })))).toBe(0);
    expect([crateOf(id)?.ore, cratedParts('Bo')]).toEqual(there);
    expect(await moveCargo(id, 'in', 'iron', 5, at())).toBe(5);
  });

  it('are for who may edit the room to put in, and for who may open the crate to take out', async () => {
    addMaterials(mats({ plate: 20 }));
    const id = crate();
    expect(atHand(at(9, noOre(), false)).spare).toEqual(noMaterials());
    expect(await moveCargo(id, 'in', 'plate', 5, at(9, noOre(), false))).toBe(0);
    expect(await moveCargo(id, 'in', 'plate', 5, at())).toBe(5);
    play(bo, {});
    expect(await moveCargo(id, 'out', 'plate', 5, at())).toBe(0);
    // What Bo put in by mistake is Bo's to take out again, that and no more.
    const bos = at();
    expect(await moveCargo(id, 'in', 'plate', 2, bos)).toBe(2);
    expect(await moveCargo(id, 'out', 'plate', Infinity, bos)).toBe(2);
    play(ann);
    letOpen(id, bo);
    play(bo);
    // A gift to the room, from somebody who has no say in it.
    expect(await moveCargo(id, 'out', 'plate', 4, at(9, noOre(), false))).toBe(4);
    expect([crateOf(id)?.ore, stock()]).toEqual([cargo({ plate: 1 }), mats({ plate: 19 })]);
  });

  it('are in both of the room’s records on the next visit, or in neither, where the last one was cut off in between', async () => {
    addMaterials(mats({ beam: 9 }));
    const id = crate();
    const before = Y.encodeStateAsUpdate(room);
    // Nobody ever hears of half of it.
    const heard: Array<[number, number]> = [];
    const all = (): [number, number] => [crateOf(id)?.ore.beam ?? 0, stock().beam];
    room.on('update', () => heard.push(all()));
    await moveCargo(id, 'in', 'beam', 6, at());
    await moveCargo(id, 'out', 'beam', 2, at());
    expect(heard).toEqual([[6, 3], [4, 5]]);
    const again = new Y.Doc();
    Y.applyUpdate(again, before);
    enter(again);
    expect(all()).toEqual([0, 9]);
    setRoomStateArrivedCheck(() => false);
    settleCrates();
    expect(all()).toEqual([0, 9]);
    setRoomStateArrivedCheck(() => true);
    const wrote = vi.fn();
    again.on('update', wrote);
    settleCrates();
    settleCrates();
    expect([all(), wrote.mock.calls.length]).toEqual([[4, 5], 1]);
    // A room of another name has nothing to do with it.
    const other = new Y.Doc();
    enter(other, 'other');
    settleCrates();
    expect(other.getMap('moduleBuild').size).toBe(0);
    // And it stays as it was where the pack can't be kept.
    enter(again);
    full = true;
    expect(await moveCargo(id, 'in', 'beam', 1, at())).toBe('unsaved');
    expect(all()).toEqual([4, 5]);
  });

  it('are counted on from what the room has down, where the pack has lost its count, as v0.60.0 drops it', async () => {
    addMaterials(mats({ beam: 20 }));
    const id = crate();
    await moveCargo(id, 'in', 'beam', 8, at());
    await moveCargo(id, 'out', 'beam', 2, at());
    const { crates: _, parts: __, ...kept } = JSON.parse(stores.get(ann.key)!.get('ssf-ore-pack')!) as Record<string, unknown>;
    stores.get(ann.key)!.set('ssf-ore-pack', JSON.stringify(kept));
    expect(cratedAll().parts.size).toBe(0);
    await moveCargo(id, 'in', 'beam', 3, at());
    expect([crateOf(id)?.ore.beam, stock().beam]).toEqual([9, 11]);
    await moveCargo(id, 'out', 'beam', 4, at());
    expect([crateOf(id)?.ore.beam, stock().beam]).toEqual([5, 15]);
  });

  it('are made up for, those that two players took at once: in the crate, and in the room', async () => {
    addMaterials(mats({ beam: 6 }));
    const id = crate();
    letOpen(id, 'all');
    await moveCargo(id, 'in', 'beam', 4, at());
    const [one, two] = [new Y.Doc(), new Y.Doc()];
    for (const doc of [one, two]) Y.applyUpdate(doc, Y.encodeStateAsUpdate(room));
    // Both put the last two beams of the room in, and take all four out that they saw in there.
    for (const [who, doc] of [[ann, one], [bo, two]] as const) {
      play(who, {});
      enter(doc);
      const other = crate(who === ann ? 6 : 7);
      expect(await moveCargo(other, 'in', 'beam', Infinity, at())).toBe(2);
      expect(await moveCargo(id, 'out', 'beam', Infinity, at())).toBe(4);
    }
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    enter(one);
    // Ten of six, as long as the first crate owes four of them.
    expect([stock().beam, ...crates().map(({ ore }) => ore.beam ?? 0)]).toEqual([6, 0, 2, 2]);
    expect(crateOf(id)?.owes).toEqual(cargo({ beam: 4 }));
    expect(await moveCargo(id, 'in', 'beam', Infinity, at(0))).toBe(6);
    expect([stock().beam, ...crates().map(({ ore }) => ore.beam ?? 0)]).toEqual([0, 2, 2, 2]);
    expect(crateOf(id)?.owes.beam ?? 0).toBe(0);
  });
});

describe('a crate that nobody but its owner ever heard of', () => {
  it('is there again on their next visit, put away with what they had put in it', async () => {
    const [before, other] = [Y.encodeStateAsUpdate(room), Y.encodeStateAsUpdate(room)];
    const [id, empty] = [crate(), crate()];
    letOpen(id, bo);
    await moveCargo(id, 'in', 'iron', 12, at());
    await moveCargo(empty, 'in', 'ice', 5, at());
    await moveCargo(empty, 'out', 'ice', 5, at());
    const again = new Y.Doc();
    Y.applyUpdate(again, before);
    enter(again);
    expect(crates()).toEqual([]);
    settleCrates();
    expect(crates()).toEqual([{ id, label: { by: ann, at: 5, opens: [bo] }, ore: oreOf({ iron: 12 }), owes: noOre(), stands: false }]);
    expect(putOutAgain(id, beside)).toEqual({ id });
    // Not so in any other room, nor where the player is in none.
    for (const of of ['barn', '']) {
      const elsewhere = new Y.Doc();
      Y.applyUpdate(elsewhere, other);
      enter(elsewhere, of);
      settleCrates();
      expect(elsewhere.getMap('crates').size).toBe(0);
    }
  });

  it('is there again for a friend, too, who had only taken something out of it, or changed one ore for another', async () => {
    const before = Y.encodeStateAsUpdate(room);
    const [mixed, less] = [crate(), crate(6)];
    for (const id of [mixed, less]) {
      letOpen(id, bo);
      await moveCargo(id, 'in', 'iron', 10, at());
    }
    play(bo, { copper: 4 });
    await moveCargo(mixed, 'out', 'iron', 4, at());
    await moveCargo(mixed, 'in', 'copper', 4, at());
    await moveCargo(less, 'out', 'iron', 2, at());
    const again = new Y.Doc();
    Y.applyUpdate(again, before);
    enter(again);
    settleCrates();
    expect(crates().map(({ id, ore, owes, stands }) => [id, ore, owes, stands])).toEqual([
      [mixed, oreOf({ copper: 4 }), oreOf({ iron: 4 }), false], [less, noOre(), oreOf({ iron: 2 }), false],
    ]);
    // And what the owner's game knows of them comes on top of that.
    play(ann);
    settleCrates();
    expect(crates().map(({ ore, owes }) => [ore, owes])).toEqual([[oreOf({ iron: 6, copper: 4 }), noOre()], [oreOf({ iron: 8 }), noOre()]]);
  });

  it('has no room of its own to come back to where there was none', async () => {
    enter(room, '');
    const id = crate();
    await moveCargo(id, 'in', 'iron', 12, at());
    const none = new Y.Doc();
    enter(none, '');
    settleCrates();
    expect(crates()).toEqual([]);
  });
});

describe('a crate itself', () => {
  it('stands where there is floor, with its owner’s name on it, and is theirs alone at first', () => {
    const id = crate();
    expect(crates()).toEqual([{ id, label: { by: ann, at: 5, opens: [] }, ore: noOre(), owes: noOre(), stands: true }]);
    expect(readAllFurniture().get(id)).toMatchObject({ kind: 'cargo-crate', x: 1, z: 2, movable: true });
    expect(newCrate(() => null)).toBe('no floor');
  });

  it('is not put into a room that is still coming in, or has no furniture yet, or is full of them', () => {
    setRoomStateArrivedCheck(() => false);
    expect(newCrate(beside)).toBe('coming');
    setRoomStateArrivedCheck(() => true);
    const all = Array.from({ length: MAX_CRATES }, () => crate());
    expect(newCrate(beside)).toBe('many');
    // Those that were put away don't count.
    deleteFurnitureItem(all[3]);
    expect(newCrate(beside)).toEqual({ id: all[3] });
    enter(new Y.Doc());
    expect(newCrate(beside)).toBe('bare');
  });

  it('is taken away empty by its owner or who edits the room, and used again for the next', async () => {
    const id = crate();
    await moveCargo(id, 'in', 'iron', 1, at());
    expect(mayTakeAway(crateOf(id)!, true)).toBe(false);
    takeAway(id, true);
    expect(crateOf(id)?.stands).toBe(true);
    await moveCargo(id, 'out', 'iron', 1, at());
    play(bo, {});
    expect([mayTakeAway(crateOf(id)!, false), mayTakeAway(crateOf(id)!, true)]).toEqual([false, true]);
    play(ann);
    letOpen(id, 'all');
    setRoomStateArrivedCheck(() => false);
    takeAway(id, false);
    letOpen(id, 'nobody');
    expect(crateOf(id)).toMatchObject({ stands: true, label: { opens: 'all' } });
    setRoomStateArrivedCheck(() => true);
    takeAway(id, false);
    expect([crateOf(id)?.stands, readAllFurniture().has(id)]).toEqual([false, false]);
    // It is Ann’s alone again, and nobody else's crate is made of it.
    play(bo);
    expect(crate()).not.toBe(id);
    play(ann);
    expect(crate(8)).toBe(id);
    expect(crateOf(id)?.label).toEqual({ by: ann, at: 8, opens: [] });
  });

  it('keeps what is in it when it is put away, and can be put out again', async () => {
    const id = crate();
    await moveCargo(id, 'in', 'iron', 7, at());
    expect(mayPutOut(crateOf(id)!, true)).toBe(false); // it stands there
    replaceAllFurniture([sofa]);
    expect(crateOf(id)).toMatchObject({ stands: false, ore: oreOf({ iron: 7 }) });
    const empty = crate();
    deleteFurnitureItem(empty);
    expect(mayPutOut(crateOf(empty)!, true)).toBe(false);
    // Nothing goes in or out meanwhile, and a new crate is another one.
    expect(await moveCargo(id, 'out', 'iron', 7, at())).toBe(0);
    expect(crate()).not.toBe(id);
    expect(mayPutOut(crateOf(id)!, false)).toBe(true);
    play(bo);
    expect([mayPutOut(crateOf(id)!, false), mayPutOut(crateOf(id)!, true)]).toEqual([false, true]);
    expect(putOutAgain(id, beside)).toEqual({ id });
    expect(crateOf(id)).toMatchObject({ stands: true, label: { by: ann }, ore: oreOf({ iron: 7 }) });
  });

  it('can be put out again empty, if it owes something', () => {
    const id = crate();
    noteCrateCount(id, 'cy', { in: noOre(), out: oreOf({ iron: 4 }) });
    expect(mayPutOut(crateOf(id)!, true)).toBe(false); // it stands there
    takeAway(id, false);
    expect(crateOf(id)?.stands).toBe(false);
    expect(crate()).not.toBe(id);
    expect(mayPutOut(crateOf(id)!, false)).toBe(true);
  });

  it('is read as it is now by whoever hears of a change first, and only once for each', () => {
    const doc = new Y.Doc();
    // (Somebody who listened to the room before the crates did.)
    const heard: number[] = [];
    doc.getMap('crates').observe(() => heard.push(unitsInCrates(doc)));
    enter(doc);
    writeFurnitureItem(sofa);
    const id = crate();
    const list = crates();
    noteCrateCount(id, 'p', { in: oreOf({ iron: 9 }), out: noOre() });
    expect(heard).toEqual([0, 9]);
    expect(crates()).not.toBe(list);
    const now = crates();
    doc.getMap('ship').set('name', 'Bo');
    expect(crates()).toBe(now);
    const read = vi.spyOn(doc, 'getMap');
    expect(unitsInCrates(doc)).toBe(9);
    expect(read).not.toHaveBeenCalled();
    // A room that is not this one.
    enter(new Y.Doc());
    expect([unitsInCrates(), unitsInCrates(doc)]).toEqual([0, 9]);
  });

  it('has nobody’s name put on it but by its owner', () => {
    const id = crate();
    play(bo);
    letOpen(id, 'all');
    letOpen(id, bo);
    expect(crateOf(id)?.label.opens).toEqual([]);
    play(ann);
    letOpen(id, bo);
    letOpen(id, { key: 'cy-key', name: 'Cy' });
    letOpen(id, bo);
    expect(crateOf(id)?.label.opens).toEqual([{ key: 'cy-key', name: 'Cy' }]);
    letOpen(id, 'nobody');
    expect(crateOf(id)?.label.opens).toEqual([]);
  });

  it('is told to a friend it was left for, once a visit, and with something in it', async () => {
    const [id, other, open] = [crate(), crate(), crate()];
    for (const one of [id, other, open]) await moveCargo(one, 'in', 'iron', 5, at());
    const names = (): string[] => leftForMe().map((one) => one.id);
    letOpen(open, 'all');
    letOpen(id, bo);
    expect(names()).toEqual([]); // Ann’s own
    play(bo, {});
    setRoomStateArrivedCheck(() => false);
    expect(names()).toEqual([]);
    setRoomStateArrivedCheck(() => true);
    expect([names(), names()]).toEqual([[id], []]);
    // One more while Bo is here; and all of them, on Bo’s next visit, as far as they still are.
    play(ann);
    letOpen(other, bo);
    play(bo);
    expect(names()).toEqual([other]);
    // Not again as it is emptied, and filled once more.
    await moveCargo(id, 'out', 'iron', 5, at());
    expect(names()).toEqual([]);
    await moveCargo(id, 'in', 'iron', 5, at());
    expect(names()).toEqual([]);
    await moveCargo(id, 'out', 'iron', 5, at());
    enter(room);
    expect([names(), names()]).toEqual([[other], []]);
    replaceAllFurniture([sofa]);
    enter(room);
    expect(names()).toEqual([]);
  });

  it('📮 is sent somewhere by its owner alone, from where it stands, until they keep it', () => {
    const moon = { station: 'moon', room: 'moon-dock', name: 'Moon base' };
    const id = crate();
    const { label } = crateOf(id)!;
    play(bo);
    letOpen(id, 'all');
    sendTo(id, moon, 9);
    expect(crateOf(id)?.label).toEqual(label);
    play(ann);
    setRoomStateArrivedCheck(() => false);
    sendTo(id, moon, 9);
    expect(crateOf(id)?.label).toEqual(label);
    setRoomStateArrivedCheck(() => true);
    sendTo(id, moon, 9);
    letOpen(id, bo);
    expect(crateOf(id)?.label).toEqual({ ...label, opens: [bo], to: { ...moon, at: 9 } });
    // Once more there is nothing new; somewhere else is.
    sendTo(id, { ...moon, name: 'The Moon' }, 10);
    expect(crateOf(id)?.label.to).toEqual({ ...moon, at: 9 });
    sendTo(id, { ...moon, room: 'mars-dock' }, 11);
    expect(crateOf(id)?.label.to).toEqual({ ...moon, room: 'mars-dock', at: 11 });
    sendTo(id, null, 12);
    expect(crateOf(id)?.label).toEqual({ ...label, opens: [bo] });
    // One that is put away goes nowhere.
    deleteFurnitureItem(id);
    sendTo(id, moon, 13);
    expect(crateOf(id)?.label).toEqual({ ...label, opens: [bo] });
    sendTo('crate-none', moon, 14);
    expect(crates()).toHaveLength(1);
  });

  it('📮 pays what its owner says, and nobody else, for as long as it is on its way', () => {
    const [moon, five] = [{ station: 'moon', room: 'moon-dock', name: 'Moon base' }, oreOf({ iron: 5 })];
    const id = crate();
    const pays = () => crateOf(id)?.label.pays;
    payFor(id, five);
    expect(pays()).toBeUndefined();
    sendTo(id, moon, 9);
    play(bo);
    payFor(id, five);
    expect(pays()).toBeUndefined();
    play(ann);
    setRoomStateArrivedCheck(() => false);
    payFor(id, five);
    expect(pays()).toBeUndefined();
    setRoomStateArrivedCheck(() => true);
    payFor(id, five);
    letOpen(id, bo);
    expect([pays(), crateOf(id)?.label.opens]).toEqual([five, [bo]]);
    payFor(id, oreOf({ ice: 2 }));
    expect(pays()).toEqual(oreOf({ ice: 2 }));
    // It stays that for another stop, and is over with being sent, or once they take it back.
    sendTo(id, { ...moon, room: 'mars-dock' }, 11);
    expect(pays()).toEqual(oreOf({ ice: 2 }));
    payFor(id, noOre());
    expect(crateOf(id)?.label).not.toHaveProperty('pays');
    payFor(id, five);
    sendTo(id, null, 12);
    expect(pays()).toBeUndefined();
    sendTo(id, moon, 13);
    // Once it is there it says who got what, and nobody else can come for more, until it is sent on.
    const paid = { who: bo, ore: oreOf({ iron: 3 }) };
    writeCrate(id, { ...crateOf(id)!.label, came: bo, paid });
    payFor(id, five);
    expect(crateOf(id)?.label).toMatchObject({ came: bo, paid });
    expect(pays()).toBeUndefined();
    sendTo(id, { ...moon, room: 'mars-dock' }, 14);
    expect([pays(), crateOf(id)?.label.paid]).toEqual([undefined, undefined]);
    deleteFurnitureItem(id);
    payFor(id, five);
    payFor('crate-none', five);
    expect([pays(), crates().length]).toEqual([undefined, 1]);
  });

  it('📮 is used again for the next only once its owner knows what became of it', () => {
    const id = crate();
    sendTo(id, { station: 'moon', room: 'moon-dock', name: 'Moon base' }, 9);
    deleteFurnitureItem(id);
    noteFreighted('took', crateOf(id)!, bo);
    noteToldFreight(crateOf(id)!, 'took', bo);
    const other = crate();
    expect(other).not.toBe(id);
    noteToldFreight(crateOf(id)!, 'there', bo);
    expect(crate()).toBe(id);
  });

  it('📮 is told to who it is for, and to its owner, where somebody brought it, but not to those', async () => {
    const [cy, moon] = [{ key: 'cy-key', name: 'Cy' }, { station: 'moon', room: 'moon-dock', name: 'Moon base', at: 9 }];
    const [id, empty] = [crate(), crate()];
    await moveCargo(id, 'in', 'iron', 5, at());
    for (const one of [id, empty]) writeCrate(one, { by: ann, at: 5, opens: [bo, cy], to: moon, came: cy });
    const names = (): string[] => leftForMe().map((one) => one.id);
    expect([names(), names()]).toEqual([[id], []]);
    for (const [who, hears] of [[bo, [id]], [cy, []]] as const) {
      play(who, {});
      enter(room);
      expect(names()).toEqual(hears);
    }
    // On its way it is told to who it is for, too, but not to its owner.
    writeCrate(id, { by: ann, at: 5, opens: [bo], to: moon });
    for (const [who, hears] of [[bo, [id]], [ann, []]] as const) {
      play(who);
      enter(room);
      expect(names()).toEqual(hears);
    }
  });

  it('is listed with the others of this room, the oldest first, and with none of the last one’s', () => {
    for (const [id, at] of [['crate-c', 7], ['crate-b', 9], ['crate-a', 9]] as const) writeCrate(id, { by: ann, at, opens: [] });
    expect(crates().map(({ id }) => id)).toEqual(['crate-c', 'crate-a', 'crate-b']);
    const told = vi.fn();
    const off = subscribeCrates(told);
    enter(new Y.Doc());
    expect([crates(), told.mock.calls]).toEqual([[], [[false]]]);
    off();
    enter(new Y.Doc());
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('has counts that only ever go up', () => {
    const id = crate();
    noteCrateCount(id, 'p', { in: oreOf({ iron: 9 }), out: oreOf({ iron: 4 }) });
    noteCrateCount(id, 'p', { in: oreOf({ iron: 20 }), out: noOre() });
    expect(crateOf(id)?.ore.iron).toBe(16);
    noteCrateCount(id, 'p', { in: noOre(), out: oreOf({ iron: 4 }) });
    expect(crateOf(id)?.ore.iron).toBe(16);
  });

  it('has counts of who moved what, whichever computer they were at', () => {
    const [id, other] = [crate(), crate()];
    const all = { in: oreOf({ iron: 9, ice: 2 }), out: oreOf({ iron: 4 }) };
    const by = (who: typeof ann) => countBy(id, (key) => key === who.key);
    expect(by(ann)).toEqual({ in: noOre(), out: noOre() });
    noteCrateCount(id, 'p', all);
    noteCrateCount(id, 'q', all);
    noteCrateCount(other, 'p', all);
    play(bo, {});
    noteCrateCount(id, 'r', { in: oreOf({ iron: 1 }), out: oreOf({ ice: 1 }) });
    room.getMap('crates').set(`pack:${id}:s`, 'nonsense');
    expect([by(ann), by(bo)]).toEqual([{ in: oreOf({ iron: 18, ice: 4 }), out: oreOf({ iron: 8 }) }, { in: oreOf({ iron: 1 }), out: oreOf({ ice: 1 }) }]);
    // (Any note of a pack’s has whose it is, by now.)
    noteCrateCount(id, 'r', { in: oreOf({ iron: 2 }), out: noOre() });
    expect([by(bo).in, room.getMap('crates').get(`pack:${id}:r`)]).toEqual([oreOf({ iron: 2 }), { in: oreOf({ iron: 2 }), out: oreOf({ ice: 1 }), by: bo.key }]);
  });

  it('is nothing else that has a record under its name', () => {
    room.getMap('crates').set('crate:sofa', { by: ann, at: 1, opens: 'all' });
    room.getMap('crates').set('crate:crate-x', { by: 'ann' });
    room.getMap('crates').set('pack:sofa:p', { in: { iron: 3 }, out: {} });
    expect(crates()).toEqual([]);
    writeFurnitureItem({ ...sofa, id: 'crate-y' });
    room.getMap('crates').set('crate:crate-y', { by: ann, at: 1, opens: 'all' });
    expect(crateOf('crate-y')?.stands).toBe(false);
    deleteFurnitureItem('crate-y');
  });
});
