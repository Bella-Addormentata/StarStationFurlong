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
import type { FurnitureKind } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { readPack } from './orePack';
import type { AtlasDoor, AtlasEntry } from './stationAtlas';
import type { WaterNews } from './water';
import { bindWaterDoc, ownWater } from './waterDoc';
import { isWatered, meltIce, setWaterBeside, settleWater, waterBeside, waterHere, waterIn } from './waterHere';

const carry = (ice: number): void => { store.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(store.get('ssf-ore-pack') ?? '{}'), iron: 3, ice })); };
const enter = (doc: Y.Doc, roomId = 'spa'): Y.Doc => {
  bindModuleBuildDoc(doc, roomId);
  bindWaterDoc(doc);
  bindFurnitureDoc(doc);
  return doc;
};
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
    // At the wall computer all of it goes in, for the next pool.
    expect(await meltIce()).toBe(22);
    expect(waterHere()).toMatchObject({ brought: 52, left: 22 });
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
    await meltIce();
    expect(ownWater().brought).toBe(9);
  });

  it("goes on from the room's word where the pack has lost its own", async () => {
    carry(9);
    await meltIce(() => 4);
    const { melted: _, ...rest } = JSON.parse(store.get('ssf-ore-pack')!);
    store.set('ssf-ore-pack', JSON.stringify(rest));
    await meltIce();
    expect(ownWater().brought).toBe(9);
    expect(readPack()).toEqual({ ...noOre(), iron: 3 });
  });
});

it('plants are sown once their rack has its water, and not while the room is coming in', async () => {
  put('p', 'lazy-pool');
  put('r', 'plant-rack');
  settleWater();
  expect([isWatered('r'), isWatered('p'), ownWater().sown.size]).toEqual([false, false, 0]);
  carry(5);
  expect(waterIn('r')).toMatchObject({ has: 0, wants: 1 });
  await meltIce(wanted('r'));
  expect([isWatered('r'), isWatered('p')]).toEqual([true, false]);
  setRoomStateArrivedCheck(() => false);
  settleWater();
  expect(ownWater().sown.size).toBe(0);
  setRoomStateArrivedCheck(() => true);
  settleWater();
  expect([...ownWater().sown.keys()]).toEqual(['r']);
});

describe("the station's water", () => {
  const to = (targetRoomId: string, farDoor: string, ship = false): AtlasDoor => ({ targetRoomId, targetSeed: '', farDoor, ...(ship && { transient: true }) }) as AtlasDoor;
  const room = (roomId: string, water: WaterNews | null, doors: Record<string, AtlasDoor> = {}): AtlasEntry => (
    { roomId, name: roomId, doors, lastSeen: 1, ...(water && { power: { use: 1, make: 1, at: 1, water } }) });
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
    expect(beside).toEqual([{ roomId: 'lab', water: { brought: 30, pools: [{ needs: 4, at: 7 }] } }, { roomId: 'new', water: { brought: 0, pools: [] } }]);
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
