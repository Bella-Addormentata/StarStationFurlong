/**
 * ⚡ The power of the room the player is in, read from its document
 * (powerHere.ts), and a dock's shore power switch (doorPolicy.ts).
 */
import { beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
});

import * as Y from 'yjs';
import { bindDoorPolicy, readDoorPolicy, readShorePorts, writeDoorPolicy, writeShorePower } from './doorPolicy';
import { bindExteriorDoc } from './exteriorDoc';
import { bindFloorPlan, writeRoomDims } from './floorPlanDoc';
import { addFurniture, bindFurnitureDoc } from './furnitureDoc';
import type { FurnitureItem } from './furniture';
import { AIR_W, CELL_W, LIGHTS_W, POWER_USE } from './power';
import { powerHere, powerNewsHere } from './powerHere';
import { countPlayers, leaveAir, setAirHere } from './airState';

let doc: Y.Doc;
const port = (doorId: string, gate?: number) => writeDoorPolicy(doorId, { passage: 'public', construction: 'owner', adapter: true, ...(gate && { gate }) });

beforeEach(() => {
  leaveAir();
  doc = new Y.Doc();
  bindFloorPlan(doc);
  bindFurnitureDoc(doc);
  bindExteriorDoc(doc);
  bindDoorPolicy(doc);
  for (const id of ['north', 'east', 'west']) doc.getMap('doorLayout').set(id, { id, wall: 'x+', lateral: 0, placed: true });
});

it('goes by its size and what stands in it', () => {
  writeRoomDims(2, 3);
  expect(powerNewsHere()).toEqual({ use: 6 * (AIR_W + LIGHTS_W), make: 6 * CELL_W });
  addFurniture([{ id: 'w', kind: 'workshop', pos: { x: 0, z: 0 }, rot: 0, movable: true } as FurnitureItem]);
  expect(powerNewsHere().use).toBe(6 * (AIR_W + LIGHTS_W) + POWER_USE.workshop);
  expect(powerHere().uses.at(-1)).toEqual({ name: 'workshop', count: 1, watts: POWER_USE.workshop });
});

it('the station hears what its machines give of air and that it is crowded, and not what a crowd takes', () => {
  addFurniture(['electrolysis-machine', 'air-scrubber'].map((kind, i) => ({ id: kind, kind, pos: { x: 2 * i, z: 0 }, rot: 0, movable: true }) as FurnitureItem));
  countPlayers(5);
  const { use, air } = powerNewsHere();
  expect(air).toEqual({ oxygen: 4, scrubs: 4, extra: 3 });
  setAirHere({ players: 5, enoughFor: 6, builtIn: 2, oxygen: 4, scrubs: 4, lack: 0, takes: 2250 });
  expect(powerNewsHere().use).toBe(use);
  expect(powerHere().use).toBe(use + 2250);
  expect(powerHere().uses[0]).toEqual({ name: 'air for a crowd', count: 1, watts: 2250 });
  leaveAir();
  expect(powerHere().use).toBe(use);
});

it("a dock's shore power is on until its owner switches it off, and that is told", () => {
  port('east', 2);
  port('north', 1);
  port('west');
  expect(readShorePorts()).toEqual([{ doorId: 'north', gate: 1, off: false }, { doorId: 'east', gate: 2, off: false }, { doorId: 'west', off: false }]);
  expect(powerNewsHere().shoreOff).toBeUndefined();
  writeShorePower('east', false);
  expect(readDoorPolicy('east')).toMatchObject({ gate: 2, shoreOff: true });
  expect(powerNewsHere().shoreOff).toEqual(['east']);
  writeShorePower('east', true);
  expect(readDoorPolicy('east').shoreOff).toBeUndefined();
  expect(powerNewsHere().shoreOff).toBeUndefined();
});

it('a door that is no dock has no switch, and a dock taken off takes its switch along', () => {
  writeShorePower('north', false);
  expect(readDoorPolicy('north').shoreOff).toBeUndefined();
  port('north', 1);
  writeShorePower('north', false);
  writeDoorPolicy('north', { ...readDoorPolicy('north'), adapter: false });
  port('north', 1);
  expect(readDoorPolicy('north').shoreOff).toBeUndefined();
  doc.getMap('doorPolicy').set('east', { adapter: true, shoreOff: 'yes' });
  expect(readDoorPolicy('east').shoreOff).toBeUndefined();
});
