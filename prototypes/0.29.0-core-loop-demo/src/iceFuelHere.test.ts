/**
 * 🧊⛽ Ice out of the player's pack into the tanks where they are, as fuel
 * (iceFuelHere.ts).
 */
import { afterAll, beforeEach, expect, it, vi } from 'vitest';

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
import { FURNITURE, type FurnitureItem } from './furniture';
import { bindIceFuelDoc, iceFuelMade, noteIceFuel } from './iceFuelDoc';
import { fuelFromIce, settleIceFuel, tanksHere } from './iceFuelHere';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { oreOf } from './ore';
import { meltedFor, readPack } from './orePack';
import { bindShipDoc, readFuelLevel, readyFuel, writeFuelLevel, type FuelRecord } from './shipDoc';

const KEY = 'ssf-ore-pack';
const carry = (ice: number): void => { store.set(KEY, JSON.stringify({ ...JSON.parse(store.get(KEY) ?? '{}'), iron: 3, ice })); };
const board = (doc: Y.Doc, roomId = 'ship'): Y.Doc => {
  bindModuleBuildDoc(doc, roomId);
  bindShipDoc(doc);
  bindIceFuelDoc(doc);
  return doc;
};
const tank = (i: number): FurnitureItem => ({ id: `tank-${i}`, kind: 'fuel-tank', pos: { x: 0, z: 0 }, rot: 0, movable: true });
const before = FURNITURE.splice(0);
afterAll(() => { FURNITURE.splice(0, FURNITURE.length, ...before); });

beforeEach(() => {
  store.clear();
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  FURNITURE.splice(0, FURNITURE.length, tank(1), tank(2), tank(3));
  board(new Y.Doc());
  writeFuelLevel(100, 300);
});

it('all the ice there is becomes fuel, and the rest of the pack stays', async () => {
  carry(4);
  expect(await fuelFromIce()).toBe(4);
  expect(tanksHere()).toEqual({ fuel: 180, capacity: 300, propellants: [] });
  expect(readPack()).toEqual(oreOf({ iron: 3 }));
  expect(await fuelFromIce()).toBe(0);
  // None of it melted into the module's water.
  expect(meltedFor('ship')).toBeNull();
});

it('no more goes in than the tanks have room for, also with two clicks at once', async () => {
  carry(30);
  expect(await Promise.all([fuelFromIce(), fuelFromIce()])).toEqual([10, 0]);
  expect([tanksHere().fuel, readPack().ice]).toEqual([300, 20]);
  FURNITURE.length = 0;
  expect([await fuelFromIce(), readPack().ice]).toEqual([0, 20]);
});

it('no more than that where the first click came in another tab, whose room has not said so yet', async () => {
  carry(30);
  await fuelFromIce();
  board(new Y.Doc());
  writeFuelLevel(100, 300);
  expect(tanksHere().fuel).toBe(100);
  expect([await fuelFromIce(), readPack().ice]).toEqual([0, 20]);
  expect(tanksHere().fuel).toBe(300);
});

it('the ship gets it later where its records missed it, and each ship its own', async () => {
  carry(7);
  await fuelFromIce();
  const next = board(new Y.Doc(), 'other');
  settleIceFuel();
  expect(iceFuelMade()).toBe(0);
  board(new Y.Doc());
  setRoomStateArrivedCheck(() => false);
  settleIceFuel();
  expect(iceFuelMade()).toBe(0); // it may have it all along
  setRoomStateArrivedCheck(() => true);
  settleIceFuel();
  settleIceFuel();
  expect(iceFuelMade()).toBe(140);
  board(next, 'other');
  carry(1);
  await fuelFromIce();
  expect(iceFuelMade()).toBe(20);
});

it('a move paid with it beside a DEPART is in the record soon, where an older version reads it', () => {
  const [flies, moves] = [1, 2].map((clientID) => board(Object.assign(new Y.Doc(), { clientID })));
  const sync = (): void => { for (const [a, b] of [[flies, moves], [moves, flies]]) Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); };
  writeFuelLevel(100, 300);
  noteIceFuel('pack', 200);
  sync();
  readyFuel(150, 300);
  board(flies);
  writeFuelLevel(readFuelLevel(300) - 35, 300);
  sync();
  const recorded = (): unknown => (moves.getMap('ship').get('fuel') as FuelRecord).level;
  expect([recorded(), tanksHere().fuel]).toEqual([300, 265]);
  setRoomStateArrivedCheck(() => false);
  settleIceFuel();
  expect(flies.getMap('ship').get('fuel')).toEqual(moves.getMap('ship').get('fuel'));
  setRoomStateArrivedCheck(() => true);
  settleIceFuel();
  sync();
  expect([recorded(), tanksHere().fuel]).toEqual([265, 265]);
});

it('a pack written by an older version has lost count of it, and the ship has not', async () => {
  carry(2);
  await fuelFromIce();
  const { fuel: _, ...rest } = JSON.parse(store.get(KEY)!);
  store.set(KEY, JSON.stringify(rest));
  carry(3);
  await fuelFromIce();
  expect([iceFuelMade(), tanksHere().fuel]).toEqual([100, 200]);
});

it('none goes in where the player has left before it was their tab\'s turn', async () => {
  carry(5);
  vi.stubGlobal('navigator', { locks: { request: async (_: string, turn: () => unknown) => { board(new Y.Doc(), 'other'); return turn(); } } });
  expect([await fuelFromIce(), readPack().ice, iceFuelMade()]).toEqual([0, 5, 0]);
});

it('says why it could not be done, with the ice still in the pack', async () => {
  carry(5);
  setRoomStateArrivedCheck(() => false);
  expect(await fuelFromIce()).toBe('coming');
  setRoomStateArrivedCheck(() => true);
  store.set('full', '');
  expect(await fuelFromIce()).toBe('unsaved');
  expect([tanksHere().fuel, readPack().ice]).toEqual([100, 5]);
});
