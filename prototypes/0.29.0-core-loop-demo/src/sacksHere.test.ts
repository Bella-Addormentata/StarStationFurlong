// sacksHere.ts tests: what one player gives another waits in a sack with their name on it until
// they take it, or whoever gave it takes it back, and none of it is lost or doubled on the way.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import { CRATE_LIMIT, MAX_CRATES, isSack, noCount } from './crates';
import { bindCratesDoc, crateOf, crates, isFullOfCrates, noteCrateCount, unitsInCrates, writeCrate } from './cratesDoc';
import { leftForMe, letOpen, mayPutOut, moveCargo, newCrate, putOutAgain, settleCrates, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { PACK_LIMIT, moveCrated, readPack } from './orePack';
import { givable, give, sackFor, takeOut, tendSacks } from './sacksHere';

const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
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
const sofa = { id: 'sofa', kind: 'sofa-back' as const, pos: { x: 3, z: 3 }, rot: 0 as const, movable: true };
const beside: FindSpot = () => ({ x: 1, z: 2 });
const endless = (): number => Infinity;
/** Ann gives Bo this. */
const toBo = (kind: Parameters<typeof give>[1], most = Infinity, left = endless, find = beside, now = 5) => give(bo, kind, most, left, find, now);
/** What stands here for sacks. */
const standing = (): string[] => [...readAllFurniture()].filter(([, { kind }]) => kind === 'gift-sack').map(([id]) => id);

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
  play(bo, {});
  play(cy, {});
  play(ann, { iron: 20, ice: 5 });
});

describe('what one player gives another', () => {
  it('goes out of the pack into a sack with the other’s name on it, which stands where there is floor', async () => {
    expect(sackFor(bo.key)).toBeUndefined();
    expect(await toBo('iron', 8)).toBe(8);
    const [sack] = crates();
    expect(isSack(sack.id)).toBe(true);
    expect(sack).toMatchObject({ label: { by: ann, at: 5, opens: [bo] }, ore: oreOf({ iron: 8 }), stands: true });
    expect(readAllFurniture().get(sack.id)).toMatchObject({ kind: 'gift-sack', x: 1, z: 2, movable: true });
    expect([readPack(), sackFor(bo.key)?.id, sackFor(cy.key), sackFor(ann.key)]).toEqual([oreOf({ iron: 12, ice: 5 }), sack.id, undefined, undefined]);
    // The next goes in with it, wherever there is floor now, and another player gets their own.
    expect(await toBo('ice', Infinity, endless, () => null, 6)).toBe(5);
    expect([crates().length, crateOf(sack.id)?.ore, crateOf(sack.id)?.label.at]).toEqual([1, oreOf({ iron: 8, ice: 5 }), 5]);
    expect(await give(cy, 'iron', 2, endless, beside)).toBe(2);
    expect([standing().length, sackFor(cy.key)?.ore]).toEqual([2, oreOf({ iron: 2 })]);
    // So does somebody else’s gift to the same one.
    play(cy, { ice: 9 });
    expect([sackFor(bo.key), await toBo('ice', 4), sackFor(bo.key)?.ore, standing().length]).toEqual([undefined, 4, oreOf({ ice: 4 }), 3]);
  });

  it('is as much as they have of it, as the sack holds, and as the ship can still carry', async () => {
    play(ann, { iron: 50 });
    expect([givable(bo.key, 'iron', endless), givable(bo.key, 'iron', () => 7), givable(bo.key, 'ice', endless)]).toEqual([50, 7, 0]);
    expect(await toBo('iron', Infinity, () => 7)).toBe(7);
    expect(await toBo('iron', Infinity, () => 0)).toBe(0);
    expect(await toBo('ice')).toBe(0);
    expect(await toBo('iron', 33)).toBe(33);
    play(ann, { iron: 50 });
    expect([givable(bo.key, 'iron', endless), givable(cy.key, 'iron', endless)]).toEqual([CRATE_LIMIT - 40, 50]);
    expect([await toBo('iron'), readPack().iron, unitsInCrates()]).toEqual([10, 40, CRATE_LIMIT]);
    // Nothing given leaves no empty sack behind.
    expect([await give(cy, 'iron', 5, () => 0, beside), await give(cy, 'ice', 5, endless, beside), sackFor(cy.key)]).toEqual([0, 0, undefined]);
  });

  it('stays with them where there is no room for a sack, or the pack can’t be kept', async () => {
    const pack = readPack();
    expect(await toBo('iron', 8, endless, () => null)).toBe('no floor');
    full = true;
    expect(await toBo('iron', 8)).toBe('unsaved');
    full = false;
    expect([crates(), readPack()]).toEqual([[], pack]);
    enter(new Y.Doc());
    expect(await toBo('iron', 8)).toBe('bare');
    expect([crates(), readPack()]).toEqual([[], pack]);
  });

  it('stays where it is on a copy of the room from before', async () => {
    await toBo('iron', 8);
    const { id } = sackFor(bo.key)!;
    setRoomStateArrivedCheck(() => false);
    expect([await toBo('iron', 1), await takeOut(id), crateOf(id)?.ore, readPack().iron]).toEqual(['coming', 'coming', oreOf({ iron: 8 }), 12]);
    noteCrateCount(id, 'Bo', { in: noOre(), out: oreOf({ iron: 8 }) });
    expect([tendSacks(), standing()]).toEqual([[], [id]]);
  });

  it('stays with them if they left the room before it was this tab’s turn at the pack', async () => {
    const [here, there] = [room, new Y.Doc()];
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { enter(there, 'gym'); writeFurnitureItem(sofa); return run(); } } });
    expect([await toBo('iron', 8), crates(), readPack().iron]).toEqual(['coming', [], 20]);
    enter(here);
    expect(crates()).toEqual([]);
  });

  it('is no crate: it has none of their places, and a new crate is none of the sacks that were emptied', async () => {
    for (let i = 0; i < MAX_CRATES; i++) writeCrate(`crate-${i}`, { by: cy, at: i, opens: [] }, { ...sofa, id: `crate-${i}`, kind: 'cargo-crate' });
    expect([isFullOfCrates(), newCrate(beside), await toBo('iron', 3)]).toEqual([true, 'many', 3]);
    deleteFurnitureItem('crate-0');
    expect(isFullOfCrates()).toBe(false);
    await takeOut(sackFor(bo.key)!.id);
    const put = newCrate(beside);
    expect(typeof put === 'string' ? put : isSack(put.id)).toBe(false);
  });
});

describe('a sack', () => {
  it('keeps what is in it from a click of before its player left the room, once they are back too', async () => {
    await toBo('iron', 8);
    const { id } = sackFor(bo.key)!;
    play(bo);
    const here = room;
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { enter(new Y.Doc(), 'gym'); enter(here); return run(); } } });
    expect([await takeOut(id), crateOf(id)?.ore, readPack().iron]).toEqual(['coming', oreOf({ iron: 8 }), 0]);
  });

  it('is emptied by who it is for, as far as their pack has room, and gone once it is empty', async () => {
    await toBo('iron', 8);
    await toBo('ice', 5);
    const { id } = sackFor(bo.key)!;
    play(cy);
    expect([await takeOut(id), readPack()]).toEqual([{ took: noOre(), rest: noOre() }, noOre()]);
    play(bo, { silica: PACK_LIMIT - 10 });
    expect(await takeOut(id)).toEqual({ took: oreOf({ iron: 8, ice: 2 }), rest: oreOf({ ice: 3 }) });
    expect([readPack(), crateOf(id)?.ore, standing()]).toEqual([oreOf({ silica: 40, iron: 8, ice: 2 }), oreOf({ ice: 3 }), [id]]);
    expect(await takeOut(id)).toEqual({ took: noOre(), rest: oreOf({ ice: 3 }) });
    play(bo, {});
    full = true;
    expect([await takeOut(id), standing()]).toEqual(['unsaved', [id]]);
    full = false;
    expect(await takeOut(id)).toEqual({ took: oreOf({ ice: 3 }), rest: noOre() });
    expect([standing(), crateOf(id)?.ore, readPack()]).toEqual([[], noOre(), oreOf({ ice: 3 })]);
    expect(await takeOut(id)).toEqual({ took: noOre(), rest: noOre() });
  });

  it('is there again for the next gift, the same one, and says on it what they are called now', async () => {
    await toBo('iron', 8);
    const { id } = sackFor(bo.key)!;
    // Whoever gave it can take it back, for as long as nobody else did.
    expect(await takeOut(id)).toEqual({ took: oreOf({ iron: 8 }), rest: noOre() });
    expect([standing(), readPack()]).toEqual([[], oreOf({ iron: 20, ice: 5 })]);
    expect(await give({ ...bo, name: 'Bobo' }, 'ice', 1, endless, () => ({ x: 4, z: 4, rot: 1 }), 9)).toBe(1);
    expect(crates()).toMatchObject([{ id, label: { by: ann, at: 5, opens: [{ key: bo.key, name: 'Bobo' }] }, ore: oreOf({ ice: 1 }), stands: true }]);
    expect(readAllFurniture().get(id)).toMatchObject({ x: 4, z: 4, rot: 1 });
    await toBo('ice', 1);
    expect([crateOf(id)?.label.opens, readAllFurniture().get(id)?.x]).toEqual([[bo], 4]);
  });

  it.each([0, 200])('is emptied once by a player whose other tab has not heard of that, and who was at %i others since', async (since) => {
    await toBo('iron', 8);
    const [here, there] = [room, copyOf(room)];
    const { id, label } = sackFor(bo.key)!;
    play(bo);
    await takeOut(id);
    for (let i = 0; i < since; i++) for (const way of ['in', 'out'] as const) moveCrated({ id: `sack-${i}`, label }, 'home', way, oreOf({ iron: 1 }), noCount);
    enter(there);
    expect([await takeOut(id), readPack().iron, standing()]).toEqual([{ took: noOre(), rest: noOre() }, 8, []]);
    meet(here, there);
    expect(crateOf(id)).toMatchObject({ ore: noOre(), owes: noOre(), stands: false });
  });

  it('stays, with what was put in while it was emptied', async () => {
    await toBo('iron', 8);
    const [here, there] = [room, copyOf(room)];
    const { id } = sackFor(bo.key)!;
    enter(there);
    play(bo);
    expect(await takeOut(id)).toEqual({ took: oreOf({ iron: 8 }), rest: noOre() });
    enter(here);
    play(ann);
    expect(await toBo('ice', 2)).toBe(2);
    meet(here, there);
    for (const doc of [here, there]) {
      enter(doc);
      expect(crateOf(id)).toMatchObject({ ore: oreOf({ ice: 2 }), stands: true });
      expect(readAllFurniture().get(id)).toMatchObject({ x: 1, z: 2, rot: 0, movable: true });
    }
  });

  it('owes what the two of them took out of it at the same time, and what is given next makes up for that', async () => {
    await toBo('iron', 8);
    const [here, there] = [room, copyOf(room)];
    const { id } = sackFor(bo.key)!;
    await takeOut(id);
    enter(there);
    play(bo);
    await takeOut(id);
    meet(here, there);
    enter(here);
    play(ann);
    expect(readPack().iron).toBe(20);
    expect([crateOf(id)?.owes, standing(), sackFor(bo.key)?.id]).toEqual([oreOf({ iron: 8 }), [], id]);
    // That needs no sack on the floor. (Nor is one put out that only owes something.)
    expect([await toBo('iron', 5, endless, () => null), standing(), crateOf(id)?.owes]).toEqual([5, [], oreOf({ iron: 3 })]);
    expect([mayPutOut(crateOf(id)!, true), mayPutOut({ ...crateOf(id)!, id: 'crate-a' }, true)]).toEqual([false, true]);
    expect([await toBo('ice', 1), standing(), crateOf(id)?.owes]).toEqual([1, [id], oreOf({ iron: 3 })]);
    // But one that somebody put away with something else in it comes out again even so.
    deleteFurnitureItem(id);
    expect([await toBo('iron', 1), standing(), crateOf(id)?.owes]).toEqual([1, [id], oreOf({ iron: 2 })]);
    expect([await toBo('iron', 5), crateOf(id)?.ore, crateOf(id)?.owes]).toEqual([5, oreOf({ iron: 3, ice: 1 }), noOre()]);
  });

  it('comes out again with what is in it after somebody put it away, from the page of either of them, or with the next gift', async () => {
    await toBo('iron', 8);
    const { id } = sackFor(bo.key)!;
    for (const who of [ann, bo]) {
      play(who);
      deleteFurnitureItem(id);
      expect([await takeOut(id), mayPutOut(crateOf(id)!, false)]).toEqual([{ took: noOre(), rest: noOre() }, true]);
      expect(putOutAgain(id, () => ({ x: 5, z: 5 }))).toEqual({ id });
      expect(readAllFurniture().get(id)).toMatchObject({ kind: 'gift-sack', x: 5, z: 5 });
    }
    play(cy);
    deleteFurnitureItem(id);
    expect([mayPutOut(crateOf(id)!, false), mayPutOut(crateOf(id)!, true)]).toEqual([false, true]);
    play(ann);
    expect([await toBo('ice', 1), crateOf(id)?.ore, standing()]).toEqual([1, oreOf({ iron: 8, ice: 1 }), [id]]);
  });

  it('is the same one in another tab, and the one that stands there, where a player began one each on two computers', async () => {
    const [here, there] = [room, copyOf(room)];
    await toBo('iron', 1);
    const { id } = sackFor(bo.key)!;
    enter(there);
    expect([await toBo('iron', 1), sackFor(bo.key)?.id]).toEqual([1, id]);
    enter(new Y.Doc());
    writeFurnitureItem(sofa);
    stores.delete(ann.key);
    play(ann, { iron: 5 });
    await toBo('iron', 2, endless, beside, 6);
    for (const other of [here, there]) meet(room, other);
    expect(crates().map(({ stands }) => stands)).toEqual([true, true]);
    const [older, newer] = crates().map((one) => one.id);
    expect(older).toBe(id);
    expect(sackFor(bo.key)?.id).toBe(older);
    deleteFurnitureItem(older);
    expect(sackFor(bo.key)?.id).toBe(newer);
  });
});

describe('once a second', () => {
  const told = (): string[] => tendSacks().map(({ name }) => name);

  it('whoever gave something hears that all of it was taken, and by whom, but not what they took back themselves', async () => {
    await toBo('iron', 8);
    await give(cy, 'ice', 2, endless, beside);
    const [forBo, forCy] = [sackFor(bo.key)!.id, sackFor(cy.key)!.id];
    expect([told(), told()]).toEqual([[], []]);
    play(bo, { silica: PACK_LIMIT - 5 });
    await takeOut(forBo);
    play(ann);
    expect(told()).toEqual([]);
    play(bo, {});
    await takeOut(forBo);
    play(cy);
    await takeOut(forCy);
    play(ann);
    expect([told(), told()]).toEqual([['Bo', 'Cy'], []]);
    // Taken back; and put away by somebody else, which is not taken.
    await toBo('iron', 3);
    expect(told()).toEqual([]);
    await takeOut(forBo);
    expect(told()).toEqual([]);
    await toBo('iron', 3);
    expect(told()).toEqual([]);
    deleteFurnitureItem(forBo);
    expect(told()).toEqual([]);
    play(bo);
    putOutAgain(forBo, beside);
    await takeOut(forBo);
    play(ann);
    expect(told()).toEqual(['Bo']);
  });

  it('whoever gave something hears of it, too, if it was taken faster than they could look', async () => {
    const take = async (who = bo): Promise<void> => { play(who); await takeOut(crates().find(({ stands }) => stands)!.id); play(ann); };
    await toBo('iron', 8);
    await take();
    expect([told(), told()]).toEqual([['Bo'], []]);
    // Not what they took back as fast as that, though Bo has taken something before.
    await toBo('iron', 1);
    await take(ann);
    expect(told()).toEqual([]);
    // Also where they had taken back what they gave before, and gave something else.
    await toBo('iron', 3);
    expect(told()).toEqual([]);
    await take(ann);
    await toBo('ice', 1);
    await take();
    expect(told()).toEqual(['Bo']);
    // But not of what was only made up for by it, as Bo has it already.
    const { id } = sackFor(bo.key)!;
    play(bo);
    noteCrateCount(id, 'other', { in: noOre(), out: oreOf({ iron: 2 }) });
    play(ann);
    expect([await toBo('iron', 2), standing(), told()]).toEqual([2, [], []]);
    // Nor in another room.
    await toBo('iron', 1);
    await take();
    enter(room);
    expect(told()).toEqual([]);
  });

  it('whoever gave something hears of who it was for alone, whatever they took back themselves, at another computer too', async () => {
    await toBo('iron', 8);
    const { id } = sackFor(bo.key)!;
    expect(told()).toEqual([]);
    play(ann, { silica: PACK_LIMIT - 3 });
    await takeOut(id);
    play(bo);
    await takeOut(id);
    play(ann, { iron: 20 });
    expect([crateOf(id)?.stands, told()]).toEqual([false, ['Bo']]);
    await toBo('iron', 4);
    expect(told()).toEqual([]);
    noteCrateCount(id, 'other', { in: noOre(), out: oreOf({ iron: 4 }) });
    expect([crateOf(id)?.ore, told(), standing()]).toEqual([noOre(), [], []]);
  });

  it('who it was for hears nothing of it as it is taken back, and nobody of an empty crate, which stays', async () => {
    const put = newCrate(beside);
    if (typeof put === 'string') throw new Error(put);
    await toBo('iron', 8);
    const { id } = sackFor(bo.key)!;
    play(bo);
    expect(told()).toEqual([]);
    play(ann);
    await takeOut(id);
    play(bo);
    expect(told()).toEqual([]);
    play(ann);
    expect([told(), crateOf(put.id)?.stands, crateOf(id)?.stands]).toEqual([[], true, false]);
  });

  it('nobody hears of what was taken before they came, or in another room', async () => {
    await toBo('iron', 8);
    expect(told()).toEqual([]);
    const { id } = sackFor(bo.key)!;
    play(bo);
    await takeOut(id);
    play(ann);
    enter(room);
    expect(told()).toEqual([]);
  });

  it('a sack goes that stands there with nothing in it, as whoever emptied it was cut off in between', async () => {
    await toBo('iron', 8);
    await give(cy, 'ice', 2, endless, beside);
    const [forBo, forCy] = [sackFor(bo.key)!.id, sackFor(cy.key)!.id];
    expect(told()).toEqual([]);
    // Bo's pack has it, and the room hears of that on their next visit.
    play(bo);
    noteCrateCount(forBo, 'Bo', { in: noOre(), out: oreOf({ iron: 8 }) });
    play(ann);
    expect([crateOf(forBo)?.stands, told(), standing()]).toEqual([true, ['Bo'], [forCy]]);
    // Theirs is no business of anybody else.
    play(cy);
    noteCrateCount(forCy, 'Cy', { in: noOre(), out: oreOf({ ice: 2 }) });
    play(bo);
    expect([told(), standing()]).toEqual([[], [forCy]]);
    play(cy);
    expect([told(), standing()]).toEqual([[], []]);
  });

  it('who it is for hears of it, and again whenever more was put in for them', async () => {
    const heard = (): string[] => { play(bo); const ids = leftForMe().map(({ id }) => id); play(ann); return ids; };
    await toBo('iron', 8);
    const { id } = sackFor(bo.key)!;
    expect([leftForMe(), heard(), heard()]).toEqual([[], [id], []]);
    await toBo('ice', 1);
    expect([heard(), heard()]).toEqual([[id], []]);
    // Not of what they left in it.
    play(bo, { silica: PACK_LIMIT - 5 });
    await takeOut(id);
    expect(heard()).toEqual([]);
    play(bo, {});
    await takeOut(id);
    expect(heard()).toEqual([]);
    play(ann);
    await toBo('iron', 1);
    expect([heard(), heard()]).toEqual([[id], []]);
    // And of what came while they took out more than that.
    play(bo, { silica: PACK_LIMIT - 1 });
    play(ann);
    await toBo('iron', 4);
    expect(heard()).toEqual([id]);
    play(bo, {});
    await takeOut(id);
    play(ann);
    await toBo('iron', 2);
    expect([heard(), heard(), crateOf(id)?.ore]).toEqual([[id], [], oreOf({ iron: 2 })]);
    // A crate is told of once a visit, however much goes in.
    const crate = newCrate(beside);
    if (typeof crate === 'string') throw new Error(crate);
    letOpen(crate.id, bo);
    const more = () => moveCargo(crate.id, 'in', 'iron', 1, { left: endless, editsRoom: () => true, back: noOre() });
    await more();
    expect(heard()).toEqual([crate.id]);
    await more();
    expect(heard()).toEqual([]);
    enter(room);
    expect(heard().sort()).toEqual([crate.id, id].sort());
  });

  it('what was cut off in between is made up for on the next visit', async () => {
    const before = copyOf(room);
    await toBo('iron', 8);
    const { id } = sackFor(bo.key)!;
    // The room never heard of it: it has it back put away, and nothing of it is lost.
    enter(before);
    settleCrates();
    expect(crates()).toMatchObject([{ id, label: { by: ann, opens: [bo] }, ore: oreOf({ iron: 8 }), stands: false }]);
  });
});
