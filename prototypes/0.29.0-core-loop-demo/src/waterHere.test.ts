/**
 * 💧 The water where the player is, and ice out of their pack into it
 * (waterHere.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => {
  const kept = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { if (kept.has('full')) throw new Error('quota'); kept.set(k, v); },
    removeItem: (k: string) => { kept.delete(k); },
  };
  return kept;
});

import * as Y from 'yjs';
import { setRoomStateArrivedCheck } from './croupier';
import { putOnHull } from './exteriorDoc';
import type { FurnitureKind } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import type { HullSurface } from './hullSection';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { readPack, stowFrom, tookAll } from './orePack';
import type { AtlasDoor, AtlasEntry } from './stationAtlas';
import type { WaterNews } from './water';
import { bindWaterDoc, ownWater, sownOn } from './waterDoc';
import { isWatered, meltIce, setWaterBeside, settleWater, takeIce, waterBeside, waterHere, waterIn } from './waterHere';

const carry = (ice: number): void => { store.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(store.get('ssf-ore-pack') ?? '{}'), iron: 3, ice })); };
let room: Y.Doc;
const enter = (doc: Y.Doc, roomId = 'spa'): Y.Doc => {
  bindModuleBuildDoc(doc, roomId);
  bindWaterDoc(doc);
  bindFurnitureDoc(doc);
  return room = doc;
};
/** A water tank outside, for 80 ice. */
const tank = (side: HullSurface = 'ridge'): void => putOnHull(room, { side, across: 3, long: 12, along: 0, kind: 'water', took: noMaterials(), job: 'hub@1' });
const owner = () => true;
const put = (id: string, kind: FurnitureKind): void => writeFurnitureItem({ id, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });

/** What a pool wants by the time it gets it. */
const wanted = (id: string) => (): number => waterIn(id)!.wants;

beforeEach(() => {
  store.clear();
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  setWaterBeside([]);
  enter(new Y.Doc());
});

describe('ice out of the pack', () => {
  it('goes into the pool, no more than is asked for, and the rest stays', async () => {
    put('p', 'lazy-pool');
    carry(12);
    expect(await meltIce(wanted('p'))).toBe(12);
    expect(waterIn('p')).toMatchObject({ has: 12, needs: 30, wants: 18 });
    carry(40);
    expect(await meltIce(wanted('p'))).toBe(18);
    expect(readPack()).toEqual(oreOf({ iron: 3, ice: 22 }));
    expect(waterIn('p')).toMatchObject({ has: 30, needs: 30, wants: 0 });
    expect(await meltIce(wanted('p'))).toBe(0);
    // At the wall computer no more goes in than there is room for.
    expect(await meltIce()).toBe(0);
    put('t', 'hot-tub');
    expect(await meltIce()).toBe(4);
    expect([readPack().ice, waterHere()]).toEqual([18, expect.objectContaining({ brought: 34, left: 0, room: 0 })]);
  });

  it('💧 goes into the water tanks, and out of them again as much as no pool needs and the pack takes', async () => {
    tank();
    carry(47);
    expect(await meltIce()).toBe(47);
    carry(47);
    expect(await meltIce()).toBe(33);
    expect([readPack().ice, waterHere()]).toEqual([14, expect.objectContaining({ brought: 80, left: 80, tanks: 80, room: 0 })]);
    put('p', 'lazy-pool');
    // (The pack holds 50, with three iron in it.)
    expect(await takeIce(owner)).toBe(33);
    expect([readPack(), waterIn('p')!.has, waterHere()]).toEqual([
      oreOf({ iron: 3, ice: 47 }), 30, expect.objectContaining({ brought: 47, left: 17, room: 63 })]);
    expect(await takeIce(owner)).toBe(0);
    carry(0);
    expect(await takeIce(owner)).toBe(17);
    carry(0);
    // What is in the pool stays there.
    expect(await takeIce(owner)).toBe(0);
    expect([readPack().ice, waterIn('p')!.has]).toEqual([0, 30]);
  });

  it('is no more than the pool still wants where two clicks came at once', async () => {
    put('p', 'lazy-pool');
    carry(45);
    expect(await Promise.all([meltIce(wanted('p')), meltIce(wanted('p'))])).toEqual([30, 0]);
    expect(readPack().ice).toBe(15);
  });

  it('is no more than that either where the other click came in another tab, whose room has not said so yet', async () => {
    put('p', 'lazy-pool');
    carry(45);
    await meltIce(wanted('p'));
    // The room as this tab still has it, with the pack they share.
    enter(new Y.Doc());
    put('p', 'lazy-pool');
    expect(waterIn('p')).toMatchObject({ has: 0, wants: 30 });
    expect(await meltIce(wanted('p'))).toBe(0);
    expect([readPack().ice, waterIn('p')!.has]).toEqual([15, 30]);
  });

  it('is no more than there is of it, and stays in a pack that cannot be saved, or while the room is coming in', async () => {
    tank();
    expect(await meltIce()).toBe(0);
    carry(5);
    setRoomStateArrivedCheck(() => false);
    expect(await meltIce()).toBe('coming');
    setRoomStateArrivedCheck(() => true);
    store.set('full', '1');
    expect(await meltIce()).toBe('unsaved');
    expect([readPack().ice, waterHere().brought]).toEqual([5, 0]);
  });

  it('is not lost with a copy of the room that never got through: the pack knows what it brought where', async () => {
    carry(9);
    await meltIce(() => 4);
    enter(new Y.Doc(), 'gym');
    settleWater();
    expect(ownWater().brought).toBe(0);
    enter(new Y.Doc());
    expect(ownWater().brought).toBe(0);
    settleWater();
    settleWater();
    expect(ownWater().brought).toBe(4);
    tank();
    await meltIce();
    expect(ownWater().brought).toBe(9);
  });

  it("goes on from the room's word where the pack has lost its own", async () => {
    carry(9);
    await meltIce(() => 4);
    const { melted: _, ...rest } = JSON.parse(store.get('ssf-ore-pack')!);
    store.set('ssf-ore-pack', JSON.stringify(rest));
    await meltIce(() => 9);
    expect(ownWater().brought).toBe(9);
    expect(readPack()).toEqual({ ...noOre(), iron: 3 });
  });
});

describe('💧 ice out of the water', () => {
  beforeEach(async () => {
    tank();
    carry(20);
    await meltIce();
  });

  it('is for those who may change the room, asked when it is their turn', async () => {
    expect(await takeIce(() => false)).toBe(0);
    let may = true;
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { may = false; return run(); } } });
    expect(await takeIce(() => may)).toBe(0);
    expect([readPack().ice, ownWater().brought]).toEqual([0, 20]);
  });

  it('stays there where the pack cannot be saved, while the room is coming in, or once the player has left', async () => {
    setRoomStateArrivedCheck(() => false);
    expect(await takeIce(owner)).toBe('coming');
    setRoomStateArrivedCheck(() => true);
    store.set('full', '1');
    expect(await takeIce(owner)).toBe('unsaved');
    store.delete('full');
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { enter(room, 'gym'); return run(); } } });
    expect(await takeIce(owner)).toBe(0);
    enter(room, '');
    vi.stubGlobal('navigator', {});
    expect(await takeIce(owner)).toBe(0);
    expect([readPack().ice, ownWater().brought]).toEqual([0, 20]);
  });

  it('is no more than there is where two clicks came at once, and in a tab whose room has not said so yet', async () => {
    const before = new Y.Doc();
    Y.applyUpdate(before, Y.encodeStateAsUpdate(room));
    expect(await Promise.all([takeIce(owner), takeIce(owner)])).toEqual([20, 0]);
    enter(before);
    expect(waterHere().left).toBe(20);
    expect(await takeIce(owner)).toBe(0);
    expect([readPack().ice, ownWater().brought]).toEqual([20, 0]);
  });

  it('is not there twice with a copy of the room that never got through: the pack knows what it took where', async () => {
    const before = new Y.Doc();
    Y.applyUpdate(before, Y.encodeStateAsUpdate(room));
    await takeIce(owner);
    enter(new Y.Doc(), 'gym');
    settleWater();
    expect(ownWater().brought).toBe(0);
    expect(ownWater()).not.toHaveProperty('owes');
    enter(before);
    settleWater();
    settleWater();
    expect(ownWater()).toMatchObject({ brought: 0 });
    expect(ownWater()).not.toHaveProperty('owes');
  });

  it('is not there twice then either, once the pack took ore out of more hoppers than it keeps count of', async () => {
    const before = new Y.Doc();
    Y.applyUpdate(before, Y.encodeStateAsUpdate(room));
    await takeIce(owner);
    const pack = JSON.parse(store.get('ssf-ore-pack')!);
    const robots = Object.fromEntries(Array.from({ length: 1023 }, (_, i) => [`robot-${i}`, oreOf({ iron: 1 })]));
    store.set('ssf-ore-pack', JSON.stringify({ ...pack, took: { ...pack.took, ...robots } }));
    for (const hopper of ['one', 'more']) stowFrom(hopper, oreOf({ iron: 1 }), noOre);
    expect([...tookAll().took.keys()].slice(-2)).toEqual(['one', 'more']);
    enter(before);
    settleWater();
    expect([ownWater().brought, await takeIce(owner), readPack().ice]).toEqual([0, 0, 20]);
  });

  it('is as much as went in, though it went in and out a million times before', async () => {
    const { id } = JSON.parse(store.get('ssf-ore-pack')!);
    // What went in and came out again until now is all by the room's word.
    store.set('ssf-ore-pack', JSON.stringify({ id, ice: 30 }));
    room.getMap('water').set(`pack:${id}`, 999_980);
    room.getMap('water').set(`took:${id}`, 999_960);
    for (let round = 0; round < 3; round++) {
      expect([await meltIce(), ownWater().brought, readPack().ice]).toEqual([round === 0 ? 30 : 50, 50, 0]);
      expect([await takeIce(owner), ownWater().brought, readPack().ice]).toEqual([50, 0, 50]);
    }
    expect(ownWater()).not.toHaveProperty('owes');
  });

  it("goes on from the room's word where the pack has lost its own", async () => {
    await takeIce(owner);
    const { drawn, ...rest } = JSON.parse(store.get('ssf-ore-pack')!);
    expect(drawn).toEqual({ spa: 20 });
    store.set('ssf-ore-pack', JSON.stringify(rest));
    await meltIce();
    expect([ownWater().brought, await takeIce(owner), ownWater().brought, readPack().ice]).toEqual([20, 20, 0, 20]);
  });

  it('is there of a pool that was taken out as well, and none of what another one waits for', async () => {
    put('p', 'lazy-pool');
    expect(await takeIce(owner)).toBe(0);
    deleteFurnitureItem('p');
    expect(await takeIce(owner)).toBe(20);
  });

  it('is none that a pool of another module needs, nor more than went in here', async () => {
    setWaterBeside([{ roomId: 'lab', water: { brought: 25, pools: [{ needs: 30, at: 1 }] } }]);
    expect([await takeIce(owner), ownWater().brought]).toEqual([15, 5]);
    setWaterBeside([{ roomId: 'lab', water: { brought: 25, pools: [] } }]);
    expect([await takeIce(owner), await takeIce(owner)]).toEqual([5, 0]);
    expect([ownWater().brought, waterHere()]).toEqual([0, expect.objectContaining({ brought: 25, left: 25, own: 0, elsewhere: ['Module'] })]);
    expect(ownWater()).not.toHaveProperty('owes');
  });
});

it('plants are sown once their rack has its water, and not while the room is coming in', async () => {
  put('p', 'lazy-pool');
  put('r', 'plant-rack');
  settleWater();
  expect([isWatered('r'), isWatered('p'), sownOn('r')]).toEqual([false, false, {}]);
  carry(5);
  expect(waterIn('r')).toMatchObject({ has: 0, wants: 1 });
  await meltIce(wanted('r'));
  expect([isWatered('r'), isWatered('p')]).toEqual([true, false]);
  setRoomStateArrivedCheck(() => false);
  settleWater();
  expect(sownOn('r')).toEqual({});
  setRoomStateArrivedCheck(() => true);
  settleWater();
  expect([Object.keys(sownOn('r')), sownOn('p')]).toEqual([['tomatoes', 'basil', 'lettuce'], {}]);
});

describe("the station's water", () => {
  const to = (targetRoomId: string, farDoor: string, ship = false): AtlasDoor => ({ targetRoomId, targetSeed: '', farDoor, ...(ship && { transient: true }) }) as AtlasDoor;
  const room = (roomId: string, water: WaterNews | null, doors: Record<string, AtlasDoor> = {}): AtlasEntry => (
    { roomId, name: roomId.toUpperCase(), doors, lastSeen: 1, ...(water && { power: { use: 1, make: 1, at: 1, water } }) });
  const atlasOf = (...rooms: AtlasEntry[]): Record<string, AtlasEntry> => Object.fromEntries(rooms.map((r) => [r.roomId, r]));

  it('is that of the modules joined for good, and not of a ship at a dock', () => {
    const atlas = atlasOf(
      room('spa', { brought: 99, pools: [] }, { n: to('lab', 's'), dock: to('ship', 'port', true) }),
      room('lab', { brought: 30, pools: [{ needs: 4, at: 7 }] }, { s: to('spa', 'n'), n: to('new', 's') }),
      room('new', null, { s: to('lab', 'n') }),
      room('ship', { brought: 50, pools: [] }, { port: to('spa', 'dock', true) }),
      room('far', { brought: 50, pools: [] }),
    );
    const beside = waterBeside(atlas, 'spa');
    expect(beside).toEqual([
      { roomId: 'lab', name: 'LAB', water: { brought: 30, pools: [{ needs: 4, at: 7 }] } }, { roomId: 'new', name: 'NEW', water: { brought: 0, pools: [] } },
    ]);
    // (Its own word is what its document says, not what the station last heard.)
    put('p', 'lazy-pool');
    setWaterBeside(beside);
    expect(waterHere()).toMatchObject({ modules: 3, brought: 30, needs: 34, lacks: 4, has: [26] });
    expect(waterIn('p')).toMatchObject({ has: 26, needs: 30 });
    setWaterBeside([]);
    expect(waterIn('p')).toMatchObject({ has: 0 });
    expect(waterBeside(atlas, 'nowhere')).toEqual([]);
  });

  it('is told of as the same thing until something changes', () => {
    setWaterBeside([{ roomId: 'lab', water: { brought: 30, pools: [] } }]);
    const before = waterHere();
    setWaterBeside([{ roomId: 'lab', water: { brought: 30, pools: [] } }]);
    expect(waterHere()).toBe(before);
  });

  it('has nothing to say of a pool that is full and always was', () => {
    expect(waterIn('p')).toBeNull();
  });
});
