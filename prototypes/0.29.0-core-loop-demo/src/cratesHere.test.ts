// cratesHere.ts and cratesDoc.ts tests: ore goes between the pack and a crate and never gets
// lost or doubled on the way, and only who may opens it, names others on it, or takes it away.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));

import { CRATE_LIMIT, MAX_CRATES } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, subscribeCrates, unitsInCrates, writeCrate } from './cratesDoc';
import {
  leftForMe, letOpen, mayPutOut, mayTakeAway, movable, moveOre, newCrate, putOutAgain, settleCrates, takeAway, type AtCrate, type FindSpot,
} from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { cratedAll, readPack } from './orePack';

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
const at = (left = Infinity, back = noOre()): AtCrate => ({ left: () => left, back });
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
  it('goes in and comes out, as much as was asked for and there is room for', async () => {
    const id = crate();
    expect(await moveOre(id, 'in', 'iron', 8, at())).toBe(8);
    expect(await moveOre(id, 'in', 'ice', Infinity, at())).toBe(5);
    expect([crateOf(id)?.ore, readPack()]).toEqual([oreOf({ iron: 8, ice: 5 }), oreOf({ iron: 12 })]);
    expect(unitsInCrates(room)).toBe(13);
    expect(await moveOre(id, 'out', 'iron', 3, at())).toBe(3);
    expect(await moveOre(id, 'out', 'copper', 3, at())).toBe(0);
    expect([crateOf(id)?.ore, readPack()]).toEqual([oreOf({ iron: 5, ice: 5 }), oreOf({ iron: 15 })]);
  });

  it('goes in up to what a crate holds, and what the ship can still carry', async () => {
    const id = crate();
    play(ann, { iron: 50 });
    expect(await moveOre(id, 'in', 'iron', Infinity, at(30))).toBe(30);
    expect(await moveOre(id, 'in', 'iron', Infinity, at(0))).toBe(0);
    play(bo, { silica: 50 });
    expect(await moveOre(id, 'in', 'silica', Infinity, at())).toBe(CRATE_LIMIT - 30);
    expect(movable(crateOf(id)!, 'in', 'silica', at())).toBe(0);
    // Two who each fill it, out of touch with each other, make it more than full.
    noteCrateCount(id, 'cy', { in: oreOf({ iron: 30 }), out: noOre() });
    expect(movable(crateOf(id)!, 'in', 'silica', at())).toBe(0);
  });

  it('comes out as far as the pack has room', async () => {
    const id = crate();
    await moveOre(id, 'in', 'iron', Infinity, at());
    play(ann, { copper: 45, iron: 0, ice: 0 });
    expect(await moveOre(id, 'out', 'iron', Infinity, at())).toBe(5);
    expect([crateOf(id)?.ore.iron, readPack()]).toEqual([15, oreOf({ copper: 45, iron: 5 })]);
  });

  it('is handed to a friend who is named on it, and to nobody else', async () => {
    const id = crate();
    await moveOre(id, 'in', 'iron', Infinity, at());
    play(bo, {});
    expect(await moveOre(id, 'out', 'iron', Infinity, at())).toBe(0);
    expect(cratedAll().crates.size).toBe(0); // not a word of it is written
    play(ann);
    letOpen(id, bo);
    play(bo);
    expect(await moveOre(id, 'out', 'iron', 15, at())).toBe(15);
    expect([crateOf(id)?.ore.iron, readPack().iron]).toEqual([5, 15]);
    play({ key: 'cy-key', name: 'Cy' }, {});
    expect(await moveOre(id, 'out', 'iron', 5, at())).toBe(0);
    play(ann);
    letOpen(id, 'all');
    play({ key: 'cy-key', name: 'Cy' });
    expect(await moveOre(id, 'out', 'iron', 5, at())).toBe(5);
  });

  it('can be taken back by anybody who has just put it in', async () => {
    const id = crate();
    await moveOre(id, 'in', 'iron', 5, at());
    play(bo, { iron: 9 });
    await moveOre(id, 'in', 'iron', Infinity, at());
    expect(await moveOre(id, 'out', 'iron', Infinity, at(Infinity, oreOf({ iron: 9 })))).toBe(9);
    expect([crateOf(id)?.ore.iron, readPack().iron]).toEqual([5, 9]);
  });

  it('is taken back once, however fast one presses', async () => {
    const id = crate();
    await moveOre(id, 'in', 'iron', 10, at());
    // Another tab has the pack for a moment, and both presses wait for it.
    let turn: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: (_: string, run: () => unknown) => (turn = turn.then(run)) } });
    play(bo, { iron: 3 });
    const bos = at();
    expect(await moveOre(id, 'in', 'iron', Infinity, bos)).toBe(3);
    expect(bos.back).toEqual(oreOf({ iron: 3 }));
    expect(await Promise.all([moveOre(id, 'out', 'iron', Infinity, bos), moveOre(id, 'out', 'iron', Infinity, bos)])).toEqual([3, 0]);
    expect([crateOf(id)?.ore.iron, readPack().iron, bos.back]).toEqual([10, 3, noOre()]);
  });

  it('makes up for what was taken twice, though the crate or the ship is full', async () => {
    const id = crate();
    noteCrateCount(id, 'cy', { in: oreOf({ ice: 50 }), out: oreOf({ iron: 4 }) });
    expect(crateOf(id)).toMatchObject({ ore: oreOf({ ice: 50 }), owes: oreOf({ iron: 4 }) });
    expect(['iron', 'ice'].map((kind) => movable(crateOf(id)!, 'in', kind as 'iron' | 'ice', at(0)))).toEqual([4, 0]);
    expect(await moveOre(id, 'in', 'iron', Infinity, at(0))).toBe(4);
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
    expect(await moveOre(id, 'in', 'iron', 5, at())).toBe('coming');
    setRoomStateArrivedCheck(() => true);
    full = true;
    expect(await moveOre(id, 'in', 'iron', 5, at())).toBe('unsaved');
    full = false;
    expect([crateOf(id)?.ore, readPack()]).toEqual([noOre(), oreOf({ iron: 20, ice: 5 })]);
    // Another tab has the pack, and the player walks out meanwhile.
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { enter(new Y.Doc()); return run(); } } });
    expect(await moveOre(id, 'in', 'iron', 5, at())).toBe(0);
    expect(readPack().iron).toBe(20);
  });

  it('is in the room’s record on the next visit where the last one was cut off in between', async () => {
    const id = crate();
    const before = Y.encodeStateAsUpdate(room);
    await moveOre(id, 'in', 'iron', 12, at());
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
    expect(await moveOre(id, 'out', 'iron', Infinity, at())).toBe(12);
  });
});

describe('a crate that nobody but its owner ever heard of', () => {
  it('is there again on their next visit, put away with what they had put in it', async () => {
    const [before, other] = [Y.encodeStateAsUpdate(room), Y.encodeStateAsUpdate(room)];
    const [id, empty] = [crate(), crate()];
    letOpen(id, bo);
    await moveOre(id, 'in', 'iron', 12, at());
    await moveOre(empty, 'in', 'ice', 5, at());
    await moveOre(empty, 'out', 'ice', 5, at());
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
      await moveOre(id, 'in', 'iron', 10, at());
    }
    play(bo, { copper: 4 });
    await moveOre(mixed, 'out', 'iron', 4, at());
    await moveOre(mixed, 'in', 'copper', 4, at());
    await moveOre(less, 'out', 'iron', 2, at());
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
    await moveOre(id, 'in', 'iron', 12, at());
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
    await moveOre(id, 'in', 'iron', 1, at());
    expect(mayTakeAway(crateOf(id)!, true)).toBe(false);
    takeAway(id, true);
    expect(crateOf(id)?.stands).toBe(true);
    await moveOre(id, 'out', 'iron', 1, at());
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
    await moveOre(id, 'in', 'iron', 7, at());
    expect(mayPutOut(crateOf(id)!, true)).toBe(false); // it stands there
    replaceAllFurniture([sofa]);
    expect(crateOf(id)).toMatchObject({ stands: false, ore: oreOf({ iron: 7 }) });
    const empty = crate();
    deleteFurnitureItem(empty);
    expect(mayPutOut(crateOf(empty)!, true)).toBe(false);
    // Nothing goes in or out meanwhile, and a new crate is another one.
    expect(await moveOre(id, 'out', 'iron', 7, at())).toBe(0);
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
    for (const one of [id, other, open]) await moveOre(one, 'in', 'iron', 5, at());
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
    await moveOre(id, 'out', 'iron', 5, at());
    enter(room);
    expect([names(), names()]).toEqual([[other], []]);
    replaceAllFurniture([sofa]);
    enter(room);
    expect(names()).toEqual([]);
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
