/**
 * 🧬 What the station the player is on has for clones (cloneHere.ts), and ice put in at a
 * vat (vatStock.ts).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const packs = vi.hoisted(() => {
  const kept = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { kept.set(k, v); },
    removeItem: (k: string) => { kept.delete(k); },
  };
  return kept;
});

import * as Y from 'yjs';
import { leaveAir, setAirHere } from './airState';
import { tryCloneRules } from './cloneCost';
import { cloneStoresHere } from './cloneHere';
import { setRoomStateArrivedCheck } from './croupier';
import type { FurnitureKind } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { readPack } from './orePack';
import { setGridHere } from './powerState';
import type { AirHere } from './stationAir';
import type { GridPower } from './stationPower';
import { bindWaterDoc, noteMelted } from './waterDoc';
import { setWaterBeside, waterIn } from './waterHere';
import { vatStock } from './vatStock';

const air = (held?: number): AirHere => ({
  players: 1, here: 1, modules: 1, enoughFor: 2, builtIn: 2, plants: 0, machines: 0, lack: 0, scarcer: null, takes: 0, takesHere: 0,
  ...(held !== undefined && { co2: { held, hold: 48_000, scrubs: 4, rate: 0, tanks: [{ roomId: 'spa', hold: 48_000 }] } }),
});
const grid = (held?: number): GridPower => ({
  modules: [], use: 0, make: 0, shore: [], comes: 0, short: 0,
  ...(held !== undefined && { hydrogen: { held, hold: 10_000, gives: 0, most: 0, takes: 0, rate: 0, tanks: [] } }),
});
const put = (id: string, kind: FurnitureKind): void => writeFurnitureItem({ id, kind, pos: { x: 0, z: 0 }, rot: 0, movable: true });
const enter = (free = false): void => {
  const doc = new Y.Doc();
  bindModuleBuildDoc(doc, 'spa');
  bindWaterDoc(doc, free);
  bindFurnitureDoc(doc);
};
const words = (id: string, free = false): string => vatStock(id, free)!.html().replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

beforeEach(() => {
  packs.clear();
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  setWaterBeside([]);
  enter();
  put('old', 'clone-vat');
  tryCloneRules(true);
  setAirHere(air(16_500));
  setGridHere(grid(6000));
});
afterEach(() => {
  tryCloneRules(false);
  leaveAir();
  setGridHere(null);
});

it('is added up from its vats, its water past the plants, its CO₂ and its hydrogen', () => {
  expect(cloneStoresHere()).toEqual({ vats: 1, full: 1, ice: 0, co2: 16, hydrogen: 6000 });
  put('new', 'clone-vat');
  put('r', 'plant-rack');
  noteMelted('a', 7);
  setWaterBeside([{ roomId: 'lab', water: { brought: 4, pools: [{ needs: 30, at: 1 }] } }]);
  expect(cloneStoresHere()).toEqual({ vats: 2, full: 1, ice: 10, co2: 16, hydrogen: 6000 });
});

it('is none of a gas that there is no tank for', () => {
  setAirHere(air());
  setGridHere(grid());
  expect(cloneStoresHere()).toMatchObject({ co2: 0, hydrogen: 0 });
  expect(words('old')).toContain('stands full here');
  put('new', 'clone-vat');
  expect(words('new')).not.toContain('It takes a CO₂ tank'); // (one of the two is ready)
});

it('is not known while the room is still coming in, or its air or power', () => {
  setRoomStateArrivedCheck(() => false);
  expect(cloneStoresHere()).toBeNull();
  setRoomStateArrivedCheck(() => true);
  setGridHere(null);
  expect(cloneStoresHere()).toBeNull();
  setGridHere(grid());
  leaveAir();
  expect(cloneStoresHere()).toBeNull();
});

it('there is nothing to say of it until the first day, and on the official station only that it is free', () => {
  expect(words('old', true)).toContain('Clones are free here');
  tryCloneRules(false);
  expect(vatStock('old', false)).toBeNull();
});

it('ice goes in at the vat, as much as it takes, out of the pack', async () => {
  packs.set('ssf-ore-pack', JSON.stringify({ ice: 12 }));
  put('new', 'clone-vat');
  const stock = vatStock('new', false)!;
  expect(stock.html()).toContain('PUT IN 5 ICE');
  await stock.press('ice');
  expect([readPack().ice, waterIn('new')]).toEqual([7, expect.objectContaining({ has: 5, wants: 0 })]);
  expect(stock.html()).not.toContain('PUT IN');
  // The room is not there: nothing goes in, and it says so.
  put('newer', 'clone-vat');
  const other = vatStock('newer', false)!;
  setRoomStateArrivedCheck(() => false);
  await other.press('ice');
  setRoomStateArrivedCheck(() => true);
  expect(readPack().ice).toBe(7);
  expect(other.html()).toContain('still coming in');
});
