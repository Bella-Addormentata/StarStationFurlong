// drawersHere.ts tests: a drawer under a bunk bed is whose claims it, only they open it, and
// what is in it stays theirs, whatever becomes of the bed.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import type { Cargo } from './cargo';
import { CRATE_LIMIT } from './crates';
import { bindCratesDoc, crateOf, crates, drawerAt, drawersOf, fullDrawersOf, heardOf, isFullOfCrates, unitsInCrates, writeCrate } from './cratesDoc';
import { atHand, leftForMe, letOpen, mayPutOut, moveCargo, newCrate, settleCrates, type AtCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { claimDrawer, emptyDrawer, freeDrawer, freeDrawerNear, mayFree, ownDrawers, tendDrawer } from './drawersHere';
import { bindFurnitureDoc, deleteFurnitureItem, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { noMaterials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { readPack } from './orePack';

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
const bed = (id: string, x = 0, z = 0) => ({ id, kind: 'bunk-bed' as const, pos: { x, z }, rot: 0 as const, movable: true });
const sofa = { id: 'sofa', kind: 'sofa-back' as const, pos: { x: 3, z: 3 }, rot: 0 as const, movable: true };
const at = (back: Cargo = noOre(), left = Infinity): AtCrate => ({ left: () => left, editsRoom: () => true, back });
const put = (kind: 'iron' | 'ice', most = Infinity, berth = 'bunk:0', how = at()) => moveCargo(drawerAt(berth)!.id, 'in', kind, most, how);
const take = (kind: 'iron' | 'ice', most = Infinity, berth = 'bunk:0', how = at()) => moveCargo(drawerAt(berth)!.id, 'out', kind, most, how);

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
  for (const item of [bed('bunk'), sofa]) writeFurnitureItem(item);
  play(bo, { iron: 9 });
  play(cy, {});
  play(ann, { iron: 20, ice: 5 });
});

describe('🗄️ a drawer', () => {
  it('is nobody’s until somebody claims it, and theirs alone from then on', async () => {
    expect([drawersOf('bunk'), ownDrawers()]).toEqual([[undefined, undefined], []]);
    expect(claimDrawer('bunk:1', 7)).toBeNull();
    const [drawer] = crates();
    expect(drawer).toEqual({ id: expect.stringMatching(/^drawer-\w+$/), label: { by: ann, at: 7, opens: [], berth: 'bunk:1', turn: 1 }, ore: noOre(), owes: noOre(), stands: true });
    expect([drawerAt('bunk:1'), drawersOf('bunk'), ownDrawers()]).toEqual([drawer, [undefined, drawer], [drawer]]);
    expect(await put('iron', 8, 'bunk:1')).toBe(8);
    expect(await take('iron', 3, 'bunk:1')).toBe(3);
    expect([drawerAt('bunk:1')?.ore, readPack(), fullDrawersOf('bunk').map(({ id }) => id)]).toEqual([oreOf({ iron: 5 }), oreOf({ iron: 15, ice: 5 }), [drawer.id]]);
    play(bo);
    expect([claimDrawer('bunk:1'), ownDrawers(), drawerAt('bunk:1')?.label.by]).toEqual(['taken', [], ann]);
    expect([claimDrawer('bunk:0', 8), drawersOf('bunk').map((one) => one?.label.by.name)]).toEqual([null, ['Bo', 'Ann']]);
  });

  it('is not claimed under a bed that is gone, or that is none', async () => {
    claimDrawer('bunk:0');
    await put('iron', 4);
    expect([claimDrawer('gone:0'), claimDrawer('sofa:0'), drawerAt('bunk:0')?.ore]).toEqual(['taken', 'taken', oreOf({ iron: 4 })]);
  });

  it('is not claimed in a room that is still coming in', () => {
    setRoomStateArrivedCheck(() => false);
    expect([claimDrawer('bunk:0'), crates()]).toEqual(['coming', []]);
  });

  it('takes ore from anybody, who can have back what they just put in, and nobody but its owner opens it', async () => {
    claimDrawer('bunk:0');
    await put('iron', 4);
    play(bo);
    const back = at();
    expect([await take('iron'), await put('iron', 6, 'bunk:0', back), await take('iron', 9, 'bunk:0', back)]).toEqual([0, 6, 6]);
    expect([await put('iron', 6), await take('iron')]).toEqual([6, 0]);
    // Whatever its label says of that, as somebody wrote.
    const { id, label } = drawerAt('bunk:0')!;
    writeCrate(id, { ...label, opens: 'all' });
    expect([drawerAt('bunk:0')?.label.opens, await take('iron'), leftForMe()]).toEqual([[], 0, []]);
    play(ann);
    letOpen(id, bo);
    expect([crateOf(id)?.label.opens, await take('iron')]).toEqual([[], 10]);
  });

  it('holds 50 units of ore and ice, and no building materials, and the ship carries that', async () => {
    addMaterials({ ...noMaterials(), beam: 9 });
    claimDrawer('bunk:0');
    play(ann, { iron: 50 });
    expect([await put('iron', Infinity, 'bunk:0', at(noOre(), 30)), unitsInCrates()]).toEqual([30, 30]);
    const [here, how] = [drawerAt('bunk:0')!, at()];
    expect([atHand(how).spare.beam, await moveCargo(here.id, 'in', 'beam', 5, how)]).toEqual([9, 0]);
    play(ann, { iron: 50 });
    expect([await put('iron'), await put('iron'), unitsInCrates()]).toEqual([CRATE_LIMIT - 30, 0, CRATE_LIMIT]);
  });

  it('is no crate: as many of those stand here as ever, and no new one takes its place', () => {
    replaceAllFurniture([sofa, ...Array.from({ length: 12 }, (_, i) => bed(`bed-${i}`, i))]);
    for (let i = 0; i < 24; i++) writeCrate(`drawer-${i}`, { by: bo, at: i, opens: [], berth: `bed-${i >> 1}:${i % 2}`, turn: 1 });
    expect([crates().filter(({ stands }) => stands).length, isFullOfCrates()]).toEqual([24, false]);
    // (An empty one of the player's own, that was put away.)
    writeCrate('drawer-mine', { by: ann, at: 1, opens: [] });
    const made = newCrate(() => ({ x: 1, z: 1 }));
    expect(made).toEqual({ id: expect.stringMatching(/^crate-/) });
  });
});

describe('🗄️ one for each player in a room', () => {
  it('goes along to another one that they claim, with all that is in it', async () => {
    writeFurnitureItem(bed('other', 5));
    claimDrawer('bunk:0', 1);
    await put('iron', 8);
    const { id } = drawerAt('bunk:0')!;
    expect(claimDrawer('other:1', 2)).toBeNull();
    expect([drawerAt('bunk:0'), drawerAt('other:1')]).toEqual([undefined, { id, label: { by: ann, at: 2, opens: [], berth: 'other:1', turn: 1 }, ore: oreOf({ iron: 8 }), owes: noOre(), stands: true }]);
    expect(crates()).toHaveLength(1);
  });

  it('is the only one, too, where the room lost it and they claim another before it is told of that', async () => {
    const before = copyOf(room);
    claimDrawer('bunk:0', 1);
    await put('iron', 8);
    const { id } = drawerAt('bunk:0')!;
    enter(before);
    expect(claimDrawer('bunk:1', 2)).toBeNull();
    settleCrates(3);
    expect(crates()).toEqual([{ id, label: { by: ann, at: 2, opens: [], berth: 'bunk:1', turn: 1 }, ore: oreOf({ iron: 8 }), owes: noOre(), stands: true }]);
  });

  it('is whose was first, of two who claimed the same one out of touch; the other’s was put away', async () => {
    const [here, there] = [room, copyOf(room)];
    claimDrawer('bunk:0', 5);
    await put('iron', 8);
    enter(there);
    play(bo);
    claimDrawer('bunk:0', 4);
    await put('iron', 9);
    meet(here, there);
    for (const doc of [here, there]) {
      enter(doc);
      expect([drawerAt('bunk:0')?.label.by, crates().map(({ stands, ore }) => [stands, ore.iron])]).toEqual([bo, [[true, 9], [false, 8]]]);
    }
    play(ann);
    expect(claimDrawer('bunk:1', 9)).toBeNull();
    expect([drawerAt('bunk:1')?.ore, drawerAt('bunk:0')?.ore]).toEqual([oreOf({ iron: 8 }), oreOf({ iron: 9 })]);
  });

  it('is nobody’s once whoever was first gives it up, is made to, or moves, not the other’s who was late', async () => {
    for (const go of ['give up', 'free', 'move'] as const) {
      stores.clear();
      for (const who of [ann, bo, cy]) play(who, { iron: 9 });
      enter(new Y.Doc());
      for (const id of ['bunk', 'other']) writeFurnitureItem(bed(id));
      claimDrawer('other:1', 3);
      const [here, there] = [room, copyOf(room)];
      play(ann);
      claimDrawer('bunk:0', 4);
      enter(there);
      play(bo);
      claimDrawer('bunk:0', 5);
      await put('iron', 9);
      meet(here, there);
      expect(drawerAt('bunk:0')?.label.by, go).toEqual(ann);
      play(go === 'free' ? cy : ann);
      if (go === 'move') claimDrawer('bunk:1', 7);
      else freeDrawer(drawerAt('bunk:0')!.id, go === 'free');
      expect([drawerAt('bunk:0'), freeDrawerNear({ x: 0, z: 0 }), drawerAt('bunk:1')?.label.by], go).toEqual([undefined, 'bunk:0', go === 'move' ? ann : undefined]);
      // Nobody else's is.
      expect(drawerAt('other:1')?.label.by, go).toEqual(cy);
      play(bo);
      expect(ownDrawers().map(({ stands, ore }) => [stands, ore.iron]), go).toEqual([[false, 9]]);
      expect([claimDrawer('bunk:0', 8), drawerAt('bunk:0')?.ore], go).toEqual([null, oreOf({ iron: 9 })]);
    }
  });

  it('is nobody’s once it was given up, nor taken from whoever claims it next, by one who was late and nobody had heard of', async () => {
    for (const [next, how] of [[true, 'gives it up'], [false, 'gives it up'], [true, 'moves'], [true, 'moves as the bed is away']] as const) {
      stores.clear();
      for (const who of [ann, bo, cy]) play(who, { iron: 9 });
      enter(new Y.Doc());
      for (const id of ['bunk', 'other']) writeFurnitureItem(bed(id));
      const [here, there] = [room, copyOf(room)];
      play(ann);
      claimDrawer('bunk:0', 1);
      enter(there);
      play(bo);
      claimDrawer('bunk:0', 2);
      await put('iron', 9);
      enter(here);
      play(ann);
      if (how === 'gives it up') freeDrawer(drawerAt('bunk:0')!.id, false);
      if (how === 'moves as the bed is away') deleteFurnitureItem('bunk');
      if (how !== 'gives it up') expect(claimDrawer('other:0', 3)).toBeNull();
      writeFurnitureItem(bed('bunk'));
      play(cy);
      if (next) expect([claimDrawer('bunk:0', 3), await put('iron', 4)]).toEqual([null, 4]);
      meet(here, there);
      for (const doc of [here, there]) {
        enter(doc);
        expect([drawerAt('bunk:0')?.label.by, drawerAt('bunk:0')?.ore.iron], how).toEqual(next ? [cy, 4] : [undefined, undefined]);
      }
      // It is put away with what is in it, and theirs to claim another.
      play(bo);
      expect([tendDrawer(), claimDrawer('bunk:1', 4), drawerAt('bunk:1')?.ore.iron]).toEqual([{ away: oreOf({ iron: 9 }) }, null, 9]);
      // And whoever gave it up may have it again.
      play(ann);
      expect(claimDrawer('bunk:0', 5)).toBe(next ? 'taken' : null);
    }
  });

  it('stays with whoever was first, as the other, who was late, leaves it out of touch', async () => {
    for (const how of ['moves', 'gives it up', 'has to leave', 'is followed'] as const) {
      stores.clear();
      for (const who of [ann, bo, cy]) play(who, { iron: 9 });
      enter(new Y.Doc());
      writeFurnitureItem(bed('bunk'));
      const [here, there] = [room, copyOf(room)];
      play(ann);
      claimDrawer('bunk:0', 1);
      await put('iron', 4);
      enter(there);
      play(bo);
      claimDrawer('bunk:0', 2);
      if (how === 'moves') claimDrawer('bunk:1', 3);
      else freeDrawer(drawerAt('bunk:0')!.id, false);
      play(cy);
      if (how === 'has to leave') freeDrawer(drawerAt('bunk:1')?.id ?? '', true);
      if (how === 'is followed') expect(claimDrawer('bunk:0', 4)).toBeNull();
      meet(here, there);
      for (const doc of [here, there]) {
        enter(doc);
        expect(drawersOf('bunk').map((one) => one && [one.label.by, one.ore.iron]), how).toEqual([[ann, 4], how === 'moves' ? [bo, 0] : undefined]);
      }
      // Once Ann has left it, too, it is free, or whose claimed it after Bo.
      play(ann);
      await take('iron', 4);
      freeDrawer(drawerAt('bunk:0')!.id, false);
      expect(drawerAt('bunk:0')?.label.by, how).toEqual(how === 'is followed' ? cy : undefined);
    }
  });

  it('is whose claims it anew, whenever a tab that had not heard of their claim before wrote that down again', async () => {
    for (const [here, there] of [[1, 2], [2, 1]]) {
      stores.clear();
      for (const who of [ann, bo, cy]) play(who, { iron: 9 });
      enter(new Y.Doc());
      writeFurnitureItem(bed('bunk'));
      const [one, other] = [here, there].map((clientID) => Object.assign(copyOf(room), { clientID }));
      const far = copyOf(room);
      enter(one);
      play(ann);
      claimDrawer('bunk:0', 1);
      await put('iron', 4);
      enter(other);
      settleCrates(9);
      // Nor has Bo heard of any of it, who claimed the same one in between.
      enter(far);
      play(bo);
      claimDrawer('bunk:0', 5);
      enter(one);
      play(cy);
      freeDrawer(drawerAt('bunk:0')!.id, true);
      meet(one, other);
      meet(one, far);
      play(ann);
      expect([drawerAt('bunk:0'), claimDrawer('bunk:0', 10), drawerAt('bunk:0')?.ore.iron], `${here}`).toEqual([undefined, null, 4]);
    }
  });

  it('is the same one’s in everybody’s game, when two claimed it in the same moment', () => {
    const [here, there] = [room, copyOf(room)];
    claimDrawer('bunk:0', 5);
    enter(there);
    play(bo);
    claimDrawer('bunk:0', 5);
    meet(here, there);
    const [one, other] = [here, there].map((doc) => { enter(doc); return drawerAt('bunk:0')?.label.by.name; });
    expect(one).toMatch(/Ann|Bo/);
    expect(other).toBe(one);
  });

  it('is whose claim was the first in the turn that is on, whoever has left it out of touch', () => {
    for (const [here, there, when, stays, whose] of [
      [1, 2, 2, true, bo], [2, 1, 2, false, bo], [1, 2, 5, true, cy], [2, 1, 5, true, cy], [1, 2, 5, false, undefined], [2, 1, 5, false, undefined],
    ] as const) {
      enter(Object.assign(new Y.Doc(), { clientID: 7 }));
      writeFurnitureItem(bed('bunk'));
      play(ann);
      claimDrawer('bunk:0', 1);
      const [far, near] = [here, there].map((clientID) => Object.assign(copyOf(room), { clientID }));
      const leave = () => freeDrawer(drawerAt('bunk:0')!.id, false);
      // Out of touch, at another computer, Ann leaves it, and Bo claims it.
      enter(far);
      leave();
      play(bo);
      claimDrawer('bunk:0', when);
      // Here she left it as well, had it once more, and left it again. Cy was next.
      enter(near);
      play(ann);
      leave();
      claimDrawer('bunk:0', 3);
      leave();
      play(cy);
      claimDrawer('bunk:0', 4);
      if (!stays) leave();
      expect(drawerAt('bunk:0')?.label.turn).toBe(stays ? 3 : undefined);
      meet(far, near);
      for (const doc of [far, near]) {
        enter(doc);
        expect(crates().filter(({ stands }) => stands).map(({ label }) => label.by), `${here} ${when}`).toEqual(whose ? [whose] : []);
      }
    }
  });

  it('can be claimed whatever is noted of who had it before', () => {
    const before = room;
    const [of, was] = ['left:drawer-b:bunk:0:1:0', { by: bo, at: 0, opens: [], berth: 'bunk:0', turn: 1 }];
    for (const [key, noted, turn] of [
      [of, was, 2], [of, true, 1], [of, null, 1], [of, { ...was, by: '' }, 1], [of, { ...was, turn: 2 }, 1], [of, { ...was, berth: 'bunk:1' }, 1], [of, { ...was, at: 1 }, 1],
      ['left:drawer-b:bunk:0:2:0', { ...was, turn: 2 }, 1], ['left:drawer-b:bunk:0:7:0', { ...was, turn: 7 }, 1], ['left:crate-b:bunk:0:1:0', was, 1], ['left:bunk:0:1:0', was, 1],
    ] as const) {
      enter(copyOf(before));
      room.getMap('crates').set(key, noted);
      expect([claimDrawer('bunk:0', 1), drawerAt('bunk:0')?.label.turn], `${key} ${JSON.stringify(noted)}`).toEqual([null, turn]);
      freeDrawer(drawerAt('bunk:0')!.id, false);
      expect(drawerAt('bunk:0')).toBeUndefined();
      expect([claimDrawer('bunk:0', 2), drawerAt('bunk:0')?.label.at], `${key} ${JSON.stringify(noted)}`).toEqual([null, 2]);
    }
    // Nor is it anybody's who claimed it in a turn that is not on, or doesn't say in which. (A crate has none.)
    for (const [id, turn] of [['drawer-b', undefined], ['drawer-b', 2], ['drawer-b', 7], ['crate-b', 1]] as const) {
      enter(copyOf(before));
      writeCrate(id, { by: bo, at: 0, opens: [], berth: 'bunk:0', turn });
      expect([crateOf(id)?.stands, claimDrawer('bunk:0', 1), drawerAt('bunk:0')?.label.by], id).toEqual([false, null, ann]);
    }
  });

  it('is the one under a bed, then any with something in it, of those they began on two computers', () => {
    const label = { by: ann, at: 1, opens: [] as const };
    writeCrate('drawer-a', { ...label });
    writeCrate('drawer-b', { ...label, at: 2 });
    writeCrate('drawer-c', { ...label, at: 3, berth: 'bunk:0', turn: 1 });
    writeCrate('drawer-d', { ...label, at: 4, by: bo });
    writeCrate('crate-e', { ...label, at: 5 });
    room.getMap('crates').set('pack:drawer-b:Ann', { in: { iron: 3 }, out: {} });
    expect(ownDrawers().map(({ id }) => id)).toEqual(['drawer-c', 'drawer-b', 'drawer-a']);
    deleteFurnitureItem('bunk');
    room.getMap('crates').set('pack:drawer-b:Bo', { in: {}, out: { iron: 5 } });
    // (One that owes something is one with something to it, too.)
    expect(ownDrawers().map(({ id }) => id)).toEqual(['drawer-b', 'drawer-a', 'drawer-c']);
  });

  it('is found at the nearest bed that has a free one', () => {
    expect(freeDrawerNear({ x: 4, z: 4 })).toBe('bunk:0');
    replaceAllFurniture([sofa]);
    expect(freeDrawerNear({ x: 4, z: 4 })).toBeNull();
    for (const [id, x, z] of [['far', 9, 9], ['near', 4, 1], ['mid', 1, 1]] as const) writeFurnitureItem(bed(id, x, z));
    expect([freeDrawerNear({ x: 4, z: 4 }), freeDrawerNear({ x: 0, z: 0 }), freeDrawerNear({ x: 9, z: 8 })]).toEqual(['near:0', 'mid:0', 'far:0']);
    claimDrawer('near:0');
    expect(freeDrawerNear({ x: 4, z: 4 })).toBe('near:1');
    play(bo);
    claimDrawer('near:1');
    expect(freeDrawerNear({ x: 4, z: 4 })).toBe('mid:0');
  });
});

describe('🗄️ a drawer whose bed goes, or that is to be somebody else’s', () => {
  it('is put away with what is in it, comes back with that bed, and else is claimed anew', async () => {
    claimDrawer('bunk:0', 1);
    await put('iron', 8);
    const { id } = drawerAt('bunk:0')!;
    replaceAllFurniture([sofa]);
    expect([drawerAt('bunk:0'), crateOf(id)]).toEqual([undefined, expect.objectContaining({ stands: false, ore: oreOf({ iron: 8 }) })]);
    // It doesn't come out as a crate would.
    expect(mayPutOut(crateOf(id)!, true)).toBe(false);
    // Nor is it to be had by anybody else before it is.
    play(bo);
    expect(mayFree(crateOf(id)!, true)).toBe(false);
    play(ann);
    // (Something else that has the bed's name now is no bed.)
    writeFurnitureItem({ ...sofa, id: 'bunk' });
    expect(crateOf(id)?.stands).toBe(false);
    replaceAllFurniture([sofa, bed('bunk')]);
    expect(drawerAt('bunk:0')?.ore).toEqual(oreOf({ iron: 8 }));
    replaceAllFurniture([sofa, bed('new')]);
    expect(claimDrawer('new:1', 2)).toBeNull();
    expect(drawerAt('new:1')).toMatchObject({ id, ore: oreOf({ iron: 8 }) });
  });

  it('is given up by its owner once it is empty, and freed by who may edit the room, with what is in it kept for its owner', async () => {
    claimDrawer('bunk:0', 1);
    await put('iron', 8);
    const { id } = drawerAt('bunk:0')!;
    expect(mayFree(drawerAt('bunk:0')!, true)).toBe(false);
    freeDrawer(id, true);
    expect(drawerAt('bunk:0')).toBeDefined();
    play(bo);
    expect([true, false].map((edits) => mayFree(drawerAt('bunk:0')!, edits))).toEqual([true, false]);
    freeDrawer(id, false);
    expect(drawerAt('bunk:0')).toBeDefined();
    freeDrawer(id, true);
    expect([drawerAt('bunk:0'), crateOf(id)]).toEqual([undefined, { id, label: { by: ann, at: 1, opens: [], berth: 'bunk:0', turn: 1 }, ore: oreOf({ iron: 8 }), owes: noOre(), stands: false }]);
    expect(claimDrawer('bunk:0', 2)).toBeNull();
    play(ann);
    expect([claimDrawer('bunk:0', 3), claimDrawer('bunk:1', 3), drawerAt('bunk:1')?.ore.iron]).toEqual(['taken', null, 8]);
    await take('iron', Infinity, 'bunk:1');
    expect(mayFree(drawerAt('bunk:1')!, false)).toBe(true);
    freeDrawer(id, false);
    expect(drawerAt('bunk:1')).toBeUndefined();
    freeDrawer('drawer-none', true); // nothing comes of that
  });

  it('is not freed on a copy of the room from before', () => {
    claimDrawer('bunk:0');
    setRoomStateArrivedCheck(() => false);
    freeDrawer(drawerAt('bunk:0')!.id, true);
    expect(drawerAt('bunk:0')).toBeDefined();
  });

  it('is emptied from the PACK page by its owner, as far as there is room in their pack', async () => {
    claimDrawer('bunk:0', 1);
    await put('iron', 20);
    await put('ice', 5);
    const { id } = drawerAt('bunk:0')!;
    deleteFurnitureItem('bunk');
    play(ann, { copper: 42 });
    expect(await emptyDrawer(id)).toEqual({ took: oreOf({ iron: 8 }), rest: oreOf({ iron: 12, ice: 5 }) });
    expect([crateOf(id)?.ore, readPack()]).toEqual([oreOf({ iron: 12, ice: 5 }), oreOf({ copper: 42, iron: 8 })]);
    play(bo);
    expect([await emptyDrawer(id), crateOf(id)?.ore]).toEqual([{ took: noOre(), rest: noOre() }, oreOf({ iron: 12, ice: 5 })]);
    play(ann, {});
    // (A crate is not emptied like that.)
    const crate = newCrate(() => ({ x: 1, z: 1 })) as { id: string };
    room.getMap('crates').set(`pack:${crate.id}:x`, { in: { iron: 3 }, out: {} });
    expect(await emptyDrawer(crate.id)).toEqual({ took: noOre(), rest: noOre() });
    full = true;
    expect(await emptyDrawer(id)).toBe('unsaved');
    full = false;
    setRoomStateArrivedCheck(() => false);
    expect(await emptyDrawer(id)).toBe('coming');
    setRoomStateArrivedCheck(() => true);
    expect([await emptyDrawer(id), readPack()]).toEqual([{ took: oreOf({ iron: 12, ice: 5 }), rest: noOre() }, oreOf({ iron: 12, ice: 5 })]);
  });

  it('is where it was if the room lost it, unless somebody has claimed that one since', async () => {
    const before = copyOf(room);
    claimDrawer('bunk:0', 1);
    await put('iron', 8);
    const again = copyOf(before);
    enter(again);
    settleCrates(9);
    expect(drawerAt('bunk:0')).toMatchObject({ label: { by: ann, at: 9, berth: 'bunk:0' }, ore: oreOf({ iron: 8 }) });
    enter(before);
    play(bo);
    claimDrawer('bunk:0', 5);
    play(ann);
    settleCrates(9);
    expect([drawerAt('bunk:0')?.label.by, ownDrawers().map(({ stands, ore }) => [stands, ore.iron])]).toEqual([bo, [[false, 8]]]);
  });
});

describe('🗄️ what its owner hears of it', () => {
  it('is what others put in since they last heard, once, and nothing of their own', async () => {
    expect(tendDrawer()).toBeNull();
    claimDrawer('bunk:0', 1);
    await put('iron', 8);
    expect(tendDrawer()).toBeNull();
    play(bo);
    await put('iron', 4);
    expect(tendDrawer()).toBeNull();
    play(ann);
    expect([tendDrawer(), tendDrawer()]).toEqual([{ more: oreOf({ iron: 4 }) }, null]);
    play(bo);
    await put('iron', 2);
    play(cy, { ice: 3 });
    await put('ice', 3);
    play(ann);
    expect([tendDrawer(), tendDrawer(), heardOf(drawerAt('bunk:0')!.id)]).toEqual([{ more: oreOf({ iron: 2, ice: 3 }) }, null, { [bo.key]: oreOf({ iron: 6 }), [cy.key]: oreOf({ ice: 3 }) }]);
    // On their next visit, too, none of it is news, nor as it moves to another bed.
    enter(copyOf(room));
    expect(tendDrawer()).toBeNull();
    claimDrawer('bunk:1', 2);
    expect(tendDrawer()).toBeNull();
  });

  it('is nothing of what they put in themselves at another computer', async () => {
    claimDrawer('bunk:0', 1);
    const here = stores.get(ann.key)!;
    stores.set(ann.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf({ iron: 9 }), id: 'Ann-2' })]]));
    expect([await put('iron'), tendDrawer()]).toEqual([9, null]);
    stores.set(ann.key, here);
    const written = vi.fn();
    room.on('update', written);
    // (Else the two of them would write it in turns.)
    expect([tendDrawer(), drawerAt('bunk:0')?.ore.iron, written.mock.calls]).toEqual([null, 9, []]);
    // Nor of what nobody is said to have put in.
    room.getMap('crates').set(`pack:${drawerAt('bunk:0')!.id}:X`, { in: { iron: 2 }, out: {}, by: 7 });
    expect([tendDrawer(), drawerAt('bunk:0')?.ore.iron]).toEqual([null, 11]);
  });

  it('is what one of them put in while another took some of theirs back', async () => {
    claimDrawer('bunk:0', 1);
    play(bo);
    const how = at();
    await put('iron', 6, 'bunk:0', how);
    play(ann);
    expect(tendDrawer()).toEqual({ more: oreOf({ iron: 6 }) });
    play(bo);
    await take('iron', 5, 'bunk:0', how);
    play(cy, { iron: 4 });
    await put('iron', 4);
    play(ann);
    expect([tendDrawer(), tendDrawer(), drawerAt('bunk:0')?.ore]).toEqual([{ more: oreOf({ iron: 4 }) }, null, oreOf({ iron: 5 })]);
    expect(heardOf(drawerAt('bunk:0')!.id)).toEqual({ [bo.key]: oreOf({ iron: 1 }), [cy.key]: oreOf({ iron: 4 }) });
  });

  it('is nothing of what was taken back, nor of what is gone from it by then', async () => {
    claimDrawer('bunk:0', 1);
    play(bo);
    const how = at();
    await put('iron', 6, 'bunk:0', how);
    play(ann);
    expect(tendDrawer()).toEqual({ more: oreOf({ iron: 6 }) });
    play(bo);
    await take('iron', 5, 'bunk:0', how);
    play(ann);
    expect([tendDrawer(), heardOf(drawerAt('bunk:0')!.id)]).toEqual([null, { [bo.key]: oreOf({ iron: 1 }) }]);
    play(bo);
    await put('iron', 4);
    play(ann);
    await take('iron', 3);
    expect([tendDrawer(), tendDrawer()]).toEqual([{ more: oreOf({ iron: 2 }) }, null]);
    play(bo);
    await put('iron', 1);
    play(ann);
    await take('iron');
    expect(tendDrawer()).toBeNull();
  });

  it('is nothing that keeps it where it was, should it be freed in the same moment and be somebody else’s, or move', async () => {
    // (Which of two that change the same at once has it goes by their games’ numbers.)
    for (const [first, second, moves] of [[1, 2, false], [2, 1, false], [1, 2, true], [2, 1, true]] as const) {
      stores.clear();
      for (const who of [cy, bo, ann]) play(who, { iron: 9 });
      enter(Object.assign(new Y.Doc(), { clientID: 7 }));
      writeFurnitureItem(bed('bunk'));
      claimDrawer('bunk:0', 1);
      play(bo);
      await put('iron', 4);
      const [here, there] = [first, second].map((clientID) => Object.assign(copyOf(room), { clientID }));
      enter(here);
      play(ann);
      expect(tendDrawer()).toEqual({ more: oreOf({ iron: 4 }) });
      enter(there);
      // (Ann is at another computer, too.)
      if (moves) claimDrawer('bunk:1', 5);
      else {
        play(cy);
        freeDrawer(drawerAt('bunk:0')!.id, true);
        claimDrawer('bunk:0', 5);
      }
      meet(here, there);
      for (const doc of [here, there]) {
        enter(doc);
        expect(drawersOf('bunk').map((one) => one && [one.label.by, one.ore]), `${first}`).toEqual(moves ? [undefined, [ann, oreOf({ iron: 4 })]] : [[cy, noOre()], undefined]);
      }
    }
  });

  it('makes sense of whatever is noted of it', async () => {
    claimDrawer('bunk:0', 1);
    const { id } = drawerAt('bunk:0')!;
    play(bo);
    await put('iron', 4);
    play(ann);
    for (const noted of [7, 'all', null, [3], { [bo.key]: 'much' }]) {
      room.getMap('crates').set(`heard:${id}`, noted);
      expect([heardOf(id), tendDrawer()]).toEqual([{}, { more: oreOf({ iron: 4 }) }]);
    }
    room.getMap('crates').set(`heard:${id}`, { [bo.key]: { iron: 3, ice: -2 }, [cy.key]: 7 });
    expect([heardOf(id), tendDrawer()]).toEqual([{ [bo.key]: oreOf({ iron: 3 }) }, { more: oreOf({ iron: 1 }) }]);
  });

  it('is that it was put away with something in it, once a visit, and again the next time', async () => {
    claimDrawer('bunk:0', 1);
    deleteFurnitureItem('bunk');
    expect(tendDrawer()).toBeNull(); // it is empty
    writeFurnitureItem(bed('bunk'));
    await put('iron', 8);
    expect(tendDrawer()).toBeNull();
    deleteFurnitureItem('bunk');
    expect([tendDrawer(), tendDrawer()]).toEqual([{ away: oreOf({ iron: 8 }) }, null]);
    enter(copyOf(room));
    expect([tendDrawer(), tendDrawer()]).toEqual([{ away: oreOf({ iron: 8 }) }, null]);
    writeFurnitureItem(bed('bunk'));
    expect(tendDrawer()).toBeNull();
    deleteFurnitureItem('bunk');
    expect(tendDrawer()).toEqual({ away: oreOf({ iron: 8 }) });
    // Nobody else hears of it.
    play(bo);
    enter(copyOf(room));
    expect(tendDrawer()).toBeNull();
  });

  it('is nothing at all on a copy of the room from before', async () => {
    claimDrawer('bunk:0', 1);
    play(bo);
    await put('iron', 4);
    play(ann);
    setRoomStateArrivedCheck(() => false);
    expect(tendDrawer()).toBeNull();
    setRoomStateArrivedCheck(() => true);
    expect(tendDrawer()).toEqual({ more: oreOf({ iron: 4 }) });
  });
});
