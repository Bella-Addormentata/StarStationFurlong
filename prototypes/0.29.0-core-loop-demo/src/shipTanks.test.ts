/** ⛽ What a module's fuel tanks hold, the small ones and those round its hull. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bindExteriorDoc, takeOffHull, putOnHull, readHullTanks } from './exteriorDoc';
import { FURNITURE, type FurnitureItem } from './furniture';
import type { HullTank } from './hullTank';
import { noMaterials } from './moduleBuild';
import { capacityOf, shipTanks, tanksBySize } from './shipTanks';

// devices.ts hangs debug handles on window as it loads.
vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
let devices: typeof import('./devices');
beforeAll(async () => { devices = await import('./devices'); });

let doc: Y.Doc;
let saved: FurnitureItem[] = [];
const fit = (...kinds: string[]) => FURNITURE.push(...kinds.map((kind, i): FurnitureItem =>
  ({ id: `${kind}-${i}`, kind: kind as FurnitureItem['kind'], pos: { x: 0, z: 0 }, rot: 0, movable: true })));
const mount = (tank: HullTank) => putOnHull(doc, { ...tank, took: noMaterials(), job: 'hub@1' });
const THIN: HullTank = { side: 'roof-neg', across: 3, long: 12, along: 0 };

beforeEach(() => {
  saved = FURNITURE.splice(0, FURNITURE.length);
  doc = new Y.Doc();
  bindExteriorDoc(doc);
});
afterEach(() => { FURNITURE.splice(0, FURNITURE.length, ...saved); });

describe("a module's fuel tanks", () => {
  it('are the small ones in it and the long ones round it, each for what it holds', () => {
    expect([shipTanks(), capacityOf(shipTanks()), tanksBySize(shipTanks())]).toEqual([[], 0, '']);
    fit('fuel-tank', 'sofa-back', 'fuel-tank');
    mount(THIN);
    mount({ ...THIN, side: 'ridge', across: 6 });
    mount({ ...THIN, side: 'roof-pos' });
    expect(shipTanks()).toEqual([100, 100, 2400, 9600, 2400]);
    expect(capacityOf(shipTanks())).toBe(14_600);
    expect(tanksBySize(shipTanks())).toBe('2 × 100 + 2 × 2,400 + 1 × 9,600');
  });

  it('make a ship of it with an engine and a helm, whichever kind they are', () => {
    fit('engine-block', 'helm-console');
    expect([devices.isShipReady(), devices.shipFuelCapacity()]).toEqual([false, 0]);
    mount(THIN);
    expect([devices.isShipReady(), devices.shipFuelCapacity()]).toEqual([true, 2400]);
    takeOffHull(doc, readHullTanks()[0]);
    fit('fuel-tank');
    expect([devices.isShipReady(), devices.shipFuelCapacity()]).toEqual([true, 100]);
  });
});
