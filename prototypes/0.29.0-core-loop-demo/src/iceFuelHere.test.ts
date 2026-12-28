/**
 * 🧊⛽ Ice out of the player's pack into the tanks where they are, as fuel
 * (iceFuelHere.ts).
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { electrolysisPanelHtml } from './electrolysisPanel';
import { FURNITURE, type FurnitureItem } from './furniture';
import { bindIceFuelDoc, iceFuelMade, noteIceFuel } from './iceFuelDoc';
import { fuelFromIce, fuelFromWater, settleIceFuel, tanksHere } from './iceFuelHere';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { oreOf } from './ore';
import { meltedFor, readPack } from './orePack';
import { bindShipDoc, readFuelLevel, readPropellants, readyFuel, refoldFuel, writeFuelLevel, type FuelRecord } from './shipDoc';
import { bindTapsDoc, noteTaps } from './tapsDoc';
import { bindWaterDoc, noteMelted, ownWater } from './waterDoc';
import { setWaterBeside, takeIce } from './waterHere';

const KEY = 'ssf-ore-pack';
const carry = (ice: number): void => { store.set(KEY, JSON.stringify({ ...JSON.parse(store.get(KEY) ?? '{}'), iron: 3, ice })); };
const board = (doc: Y.Doc, roomId = 'ship'): Y.Doc => {
  bindModuleBuildDoc(doc, roomId);
  bindShipDoc(doc);
  bindIceFuelDoc(doc);
  bindWaterDoc(doc);
  bindTapsDoc(doc);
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

it('🛢️ what there is no room for of the one gas is gone, as the machine says, and not there again once somebody fills a can with that', async () => {
  for (const [what, fuel] of [['ice', fuelFromIce], ['water', () => fuelFromWater(() => true)]] as const) {
    board(new Y.Doc(), `ship-${what}`);
    writeFuelLevel(300, 300);
    const took = (hydrogen: number, oxygen: number): void => { noteTaps('ann', { in: { ...oreOf({}), hydrogen, oxygen }, out: oreOf({}) }); refoldFuel(300); };
    took(200, 0);
    if (what === 'ice') carry(8);
    else noteMelted('a', 8);
    expect(electrolysisPanelHtml({ ...tanksHere(), ice: 8, last: 0 }, Date.now())).toContain('There is not that much room for oxygen: the rest of it goes out into space.');
    expect([what, await fuel(), readPropellants(300)]).toEqual([what, 8, { hydrogen: 260, oxygen: 300 }]);
    took(200, 50);
    expect([what, readPropellants(300)]).toEqual([what, { hydrogen: 260, oxygen: 250 }]);
  }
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

describe('💧 fuel of the water in the tanks', () => {
  const owner = () => true;

  it('is made of as much as there is, and as there is room for the fuel of', async () => {
    noteMelted('a', 14);
    expect(await fuelFromWater(owner)).toBe(10);
    expect([tanksHere().fuel, ownWater().brought, await fuelFromWater(owner)]).toEqual([300, 4, 0]);
    writeFuelLevel(0, 300);
    expect(await Promise.all([fuelFromWater(owner), fuelFromWater(owner)])).toEqual([4, 0]);
    expect([tanksHere().fuel, ownWater().brought]).toEqual([80, 0]);
    // The ice in the pack is no part of it.
    carry(3);
    expect([await fuelFromWater(owner), readPack().ice]).toEqual([0, 3]);
    expect(await fuelFromIce()).toBe(3);
    expect([tanksHere().fuel, iceFuelMade()]).toEqual([140, 340]);
  });

  it('is for those who may change the module, once it has come in, and while they are there', async () => {
    noteMelted('a', 14);
    expect(await fuelFromWater(() => false)).toBe(0);
    setRoomStateArrivedCheck(() => false);
    expect(await fuelFromWater(owner)).toBe('coming');
    setRoomStateArrivedCheck(() => true);
    vi.stubGlobal('navigator', { locks: { request: async (_: string, turn: () => unknown) => { bindModuleBuildDoc(new Y.Doc(), 'other'); return turn(); } } });
    expect(await fuelFromWater(owner)).toBe(0);
    expect([ownWater().brought, iceFuelMade()]).toEqual([14, 0]);
  });

  it('is of none that a pool needs, nor of what came to another module', async () => {
    noteMelted('a', 5);
    setWaterBeside([{ roomId: 'lab', water: { brought: 6, pools: [{ needs: 8, at: 1 }] } }]);
    expect([await fuelFromWater(owner), ownWater().brought, tanksHere().fuel]).toEqual([3, 2, 160]);
    setWaterBeside([{ roomId: 'lab', water: { brought: 60, pools: [] } }]);
    expect([await fuelFromWater(owner), await fuelFromWater(owner), tanksHere().fuel]).toEqual([2, 0, 200]);
    setWaterBeside([]);
  });

  /** One player's two tabs in a room with the water of 14 ice, and so much ice in
   *  the pack. Neither hears of what the other does, until they meet. */
  const twoTabs = (ice: number, fuel: number): Y.Doc[] => {
    const tabs = [7, 8].map((clientID) => Object.assign(new Y.Doc(), { clientID }));
    board(tabs[0]);
    writeFuelLevel(fuel, 300);
    noteMelted('a', 14);
    // (A pack that is not saved yet has another name each time.)
    carry(ice);
    store.set(KEY, JSON.stringify({ ...JSON.parse(store.get(KEY)!), id: 'mine' }));
    Y.applyUpdate(tabs[1], Y.encodeStateAsUpdate(tabs[0]));
    return tabs;
  };

  const meet = (tabs: readonly Y.Doc[]): void => {
    for (const [a, b] of [[0, 1], [1, 0]]) Y.applyUpdate(tabs[b], Y.encodeStateAsUpdate(tabs[a]));
  };

  it('is of none that another tab has taken out already, whose room has not said so yet', async () => {
    const tabs = twoTabs(0, 100);
    expect([await takeIce(owner), readPack().ice]).toEqual([14, 14]);
    board(tabs[1]);
    expect(ownWater().brought).toBe(14);
    expect([await fuelFromWater(owner), iceFuelMade(), ownWater()]).toEqual([0, 0, expect.objectContaining({ brought: 0 })]);
    expect(ownWater()).not.toHaveProperty('owes');
  });

  it('is no more than there is room for after what another tab has put in, whose room has not said so yet', async () => {
    const tabs = twoTabs(8, 100);
    expect([await fuelFromIce(), tanksHere().fuel]).toEqual([8, 260]);
    board(tabs[1]);
    expect(tanksHere().fuel).toBe(100);
    expect([await fuelFromWater(owner), tanksHere().fuel, ownWater().brought]).toEqual([2, 300, 12]);
  });

  it('is made of all the water once, also in two tabs that did not hear of each other', async () => {
    const tabs = twoTabs(0, 200);
    expect(await fuelFromWater(owner)).toBe(5);
    board(tabs[1]);
    writeFuelLevel(0, 300);
    expect([await fuelFromWater(owner), tanksHere().fuel]).toEqual([9, 280]);
    meet(tabs);
    for (const tab of tabs) {
      board(tab);
      expect([iceFuelMade(), ownWater().brought]).toEqual([280, 0]);
    }
  });

  it('is there once in a room that is as it was before, too, as the pack keeps count of it, and in no other room', async () => {
    const tabs = twoTabs(0, 100);
    expect(await fuelFromWater(owner)).toBe(10);
    board(tabs[1]);
    settleIceFuel();
    settleIceFuel();
    expect([tanksHere().fuel, iceFuelMade(), ownWater().brought]).toEqual([300, 200, 4]);
    board(new Y.Doc(), 'other');
    settleIceFuel();
    expect(iceFuelMade()).toBe(0);
  });

  it('goes on from what the room has down of it once an older version of the game wrote the pack, and lost its count', async () => {
    noteMelted('a', 14);
    expect(await fuelFromWater(owner)).toBe(10);
    const { split, ...older } = JSON.parse(store.get(KEY)!) as Record<string, unknown>;
    expect(split).toEqual({ ship: { ice: 10, fuel: 200 } });
    store.set(KEY, JSON.stringify(older));
    writeFuelLevel(0, 300);
    expect([await fuelFromWater(owner), tanksHere().fuel, ownWater().brought]).toEqual([4, 80, 0]);
  });

  it('stays water where the pack cannot be kept', async () => {
    noteMelted('a', 14);
    store.set('full', '1');
    expect(await fuelFromWater(owner)).toBe('unsaved');
    expect([tanksHere().fuel, ownWater().brought]).toEqual([100, 14]);
  });

  it('is not there again with the water of it, once burnt, where another tab made less', async () => {
    const tabs = twoTabs(0, 240);
    // The first flies on what it makes…
    expect(await fuelFromWater(owner)).toBe(3);
    writeFuelLevel(200, 300);
    expect(await fuelFromWater(owner)).toBe(5);
    writeFuelLevel(100, 300);
    // …of which the room of the other has not heard, whose word on it is the one that is kept.
    board(tabs[1]);
    expect([tanksHere().fuel, ownWater().brought]).toEqual([240, 14]);
    expect(await fuelFromWater(owner)).toBe(0);
    meet(tabs);
    for (const tab of tabs) {
      board(tab);
      settleIceFuel();
      expect([tanksHere().fuel, ownWater().brought]).toEqual([100, 6]);
    }
  });
});
