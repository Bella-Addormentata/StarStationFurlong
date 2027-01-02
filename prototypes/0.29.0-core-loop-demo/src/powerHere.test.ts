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
import { playBeforeClonesCost } from './cloneTestKit';
import { CO2_UNIT } from './co2';
import { bindCratesDoc, noteCrateCount, writeCrate } from './cratesDoc';
import { bindDoorPolicy, readDoorPolicy, readShorePorts, writeDoorPolicy, writeShorePower } from './doorPolicy';
import { bindExteriorDoc, putOnHull } from './exteriorDoc';
import { bindFloorPlan, writeRoomDims } from './floorPlanDoc';
import { addFurniture, bindFurnitureDoc } from './furnitureDoc';
import type { FurnitureItem } from './furniture';
import { AIR_W, CELL_W, LIGHTS_W, POWER_USE, cleanPower } from './power';
import { powerHere, powerNewsHere } from './powerHere';
import { COUNTS_NEEDED, countPlayers, leaveAir, setAirHere } from './airState';
import { noMaterials } from './moduleBuild';
import { oreOf } from './ore';
import { ROBOT } from './recipes';
import { bindRobotDoc, buildRobotAt, leaveDockEmpty, madeOf, mended, robotsAtDock, tendRobots } from './robotDoc';
import { bindWaterDoc, noteMelted, noteTook } from './waterDoc';

let doc: Y.Doc;
const port = (doorId: string, gate?: number) => writeDoorPolicy(doorId, { passage: 'public', construction: 'owner', adapter: true, ...(gate && { gate }) });

playBeforeClonesCost();
beforeEach(() => {
  leaveAir();
  doc = new Y.Doc();
  bindFloorPlan(doc);
  bindWaterDoc(doc);
  bindFurnitureDoc(doc);
  bindExteriorDoc(doc);
  bindDoorPolicy(doc);
  for (const id of ['north', 'east', 'west']) doc.getMap('doorLayout').set(id, { id, wall: 'x+', lateral: 0, placed: true });
});

it('goes by its size and what stands in it', () => {
  writeRoomDims(2, 3);
  expect(powerNewsHere()).toMatchObject({ use: 6 * (AIR_W + LIGHTS_W), make: 6 * CELL_W });
  addFurniture([{ id: 'w', kind: 'workshop', pos: { x: 0, z: 0 }, rot: 0, movable: true } as FurnitureItem]);
  expect(powerNewsHere().use).toBe(6 * (AIR_W + LIGHTS_W) + POWER_USE.workshop);
  expect(powerHere().uses.at(-1)).toEqual({ name: 'workshop', count: 1, watts: POWER_USE.workshop });
});

it('the station hears what its machines give of air and how many are in it, and not what a crowd takes', () => {
  addFurniture(['electrolysis-machine', 'air-scrubber'].map((kind, i) => ({ id: kind, kind, pos: { x: 2 * i, z: 0 }, rot: 0, movable: true }) as FurnitureItem));
  // Until they have been counted it is as many as it last heard, and oneself.
  expect(powerNewsHere().air).toEqual({ builtIn: 2, oxygen: 4, scrubs: 4, plants: 0, players: 1 });
  expect(powerNewsHere(3).air).toEqual({ builtIn: 2, oxygen: 4, scrubs: 4, plants: 0, players: 3 });
  for (let i = 0; i < COUNTS_NEEDED; i++) countPlayers(5);
  const { use, air } = powerNewsHere(3);
  expect(air).toEqual({ builtIn: 2, oxygen: 4, scrubs: 4, plants: 0, players: 5 });
  // Of what the crowd of a whole station takes, this room has the part that falls on it.
  setAirHere({ players: 9, here: 5, modules: 2, enoughFor: 8, builtIn: 4, plants: 0, machines: 4, lack: 1, scarcer: null, takes: 5000, takesHere: 2250 });
  expect(powerNewsHere().use).toBe(use);
  expect(powerHere().use).toBe(use + 2250);
  expect(powerHere().uses[0]).toEqual({ name: 'air for a crowd', count: 1, watts: 2250 });
  leaveAir();
  expect(powerHere().use).toBe(use);
});

it('🔧 a charging dock takes what one robot does for the one that it builds, and nothing for those that wait or while it has none', () => {
  bindRobotDoc(doc);
  leaveDockEmpty('d', 0);
  addFurniture([{ id: 'd', kind: 'charging-dock', pos: { x: 0, z: 0 }, rot: 0, movable: true }]);
  const robots = (): number => powerHere().uses.find(({ name }) => name === 'charging robot')?.count ?? 0;
  const counts = [robots()];
  for (let i = 0; i < 3; i++) buildRobotAt('d', { by: { key: 'ann', name: 'Ann' }, hours: ROBOT.hours, took: ROBOT.takes }, 0);
  counts.push(robots());
  for (const minute of [8, 16, 24]) {
    tendRobots(minute * 60_000);
    counts.push(robots());
  }
  expect(counts).toEqual([0, 1, 2, 3, 3]);
  // 📈 One that came out broken takes none until it is repaired, and the next one its own.
  buildRobotAt('d', { by: { key: 'ann', name: 'Ann' }, hours: ROBOT.hours, took: ROBOT.takes, broken: true }, 24 * 60_000);
  buildRobotAt('d', { by: { key: 'ann', name: 'Ann' }, hours: ROBOT.hours, took: ROBOT.takes }, 24 * 60_000);
  const then = [robots()];
  for (const minute of [32, 40]) {
    tendRobots(minute * 60_000);
    then.push(robots());
  }
  mended(robotsAtDock('d').find((id) => madeOf(id)!.broken)!);
  expect([...then, robots()]).toEqual([4, 4, 4, 5]);
});

it('plants make air once their rack has water', () => {
  addFurniture([{ id: 'r', kind: 'plant-rack', pos: { x: 0, z: 0 }, rot: 0, movable: true }]);
  expect(powerNewsHere().air).toMatchObject({ oxygen: 0, scrubs: 0, plants: 0 });
  expect(powerHere().uses).toContainEqual({ name: expect.stringContaining('rack'), count: 1, watts: POWER_USE['plant-rack'] });
  noteMelted('a', 1);
  expect(powerNewsHere().air).toMatchObject({ oxygen: 1, scrubs: 1, plants: 1 });
});

it('tells of its water where it has a pool to fill, or any ice was brought', () => {
  expect(powerNewsHere().water).toBeUndefined();
  noteMelted('a', 3);
  expect(powerNewsHere().water).toEqual({ brought: 3, pools: [] });
  addFurniture([{ id: 'p', kind: 'classic-pool', pos: { x: 0, z: 0 }, rot: 0, movable: true }]);
  expect(powerNewsHere().water).toEqual({ brought: 3, pools: [{ needs: 30, at: expect.any(Number) }] });
});

it('💧 …or a water tank for it, or some was taken out that had come to another module', () => {
  noteTook('a', 3);
  expect(powerNewsHere().water).toEqual({ brought: 0, owes: 3, pools: [] });
  noteMelted('a', 3);
  expect(powerNewsHere().water).toBeUndefined();
  putOnHull(doc, { side: 'ridge', across: 3, long: 12, along: 0, kind: 'water', took: noMaterials(), job: 'hub@1' });
  expect(powerNewsHere().water).toEqual({ brought: 0, tanks: 80, pools: [] });
});

it('🌫️ tells of the CO₂ tanks it has', () => {
  expect(powerNewsHere()).not.toHaveProperty('co2Tank');
  putOnHull(doc, { side: 'floor', across: 3, long: 12, along: 0, kind: 'water', took: noMaterials(), job: 'hub@1' });
  expect(powerNewsHere()).not.toHaveProperty('co2Tank');
  putOnHull(doc, { side: 'ridge', across: 3, long: 12, along: 0, kind: 'co2', took: noMaterials(), job: 'hub@2' });
  expect(powerNewsHere().co2Tank).toBe(48 * CO2_UNIT);
});

it('📦 tells of what is in its crates', () => {
  bindCratesDoc(doc);
  const ann = { key: 'ann', name: 'Ann' };
  writeCrate('crate-a', { by: ann, at: 1, opens: [] });
  expect(powerNewsHere()).not.toHaveProperty('crated');
  noteCrateCount('crate-a', 'p', { in: oreOf({ iron: 9, ice: 3 }), out: oreOf({ iron: 2 }) });
  expect(powerNewsHere().crated).toBe(10);
});

it('🧬 tells how many clone vats stand in it, from before their first day on', () => {
  expect(powerNewsHere()).not.toHaveProperty('vats');
  addFurniture([0, 6].map((x): FurnitureItem => ({ id: `v${x}`, kind: 'clone-vat', pos: { x, z: 0 }, rot: 0, movable: true })));
  expect(powerNewsHere()).toMatchObject({ vats: 2 });
  expect(powerNewsHere()).not.toHaveProperty('water');
  expect(powerNewsHere()).not.toHaveProperty('quads');
  addFurniture([{ id: 'q', kind: 'quad-vat', pos: { x: 0, z: 5 }, rot: 0, movable: true }]);
  expect(cleanPower(powerNewsHere())).toMatchObject({ vats: 3, quads: 1 });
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
