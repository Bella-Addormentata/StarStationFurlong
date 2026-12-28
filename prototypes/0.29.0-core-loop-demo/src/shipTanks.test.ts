/** ⛽ What a module's fuel tanks hold, the small ones and those round its hull. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bindExteriorDoc, takeOffHull, putOnHull, readHullTanks } from './exteriorDoc';
import { FURNITURE, type FurnitureItem } from './furniture';
import type { HullTank } from './hullTank';
import { noMaterials } from './moduleBuild';
import { capacityOf } from './propellants';
import { bindShipDoc, readFuelLevel, tankRoom, writeFuelLevel } from './shipDoc';
import { propellantGauges, shipTanks, tanksBySize } from './shipTanks';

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
  bindShipDoc(doc);
});
afterEach(() => { FURNITURE.splice(0, FURNITURE.length, ...saved); });

describe("a module's fuel tanks", () => {
  it('are the small ones in it and the long ones round it, each for what it holds', () => {
    expect([shipTanks(), capacityOf(shipTanks()), tanksBySize(shipTanks())]).toEqual([[], 0, '']);
    fit('fuel-tank', 'sofa-back', 'fuel-tank');
    mount(THIN);
    mount({ ...THIN, side: 'ridge', across: 6 });
    mount({ ...THIN, side: 'roof-pos' });
    expect(shipTanks()).toEqual([100, 100, 2400, 9600, 2400].map((holds) => ({ kind: 'fuel', holds })));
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

  it.each(['water', 'co2'] as const)('💧🌫️ are not those with %s', (kind) => {
    fit('engine-block', 'helm-console');
    mount({ ...THIN, kind });
    expect([shipTanks(), devices.isShipReady(), devices.shipFuelCapacity(), propellantGauges(shipTanks())]).toEqual([[], false, 0, []]);
    mount({ ...THIN, side: 'roof-pos' });
    expect([shipTanks(), tankRoom(2400)]).toEqual([[{ kind: 'fuel', holds: 2400 }], { both: 2400, hydrogen: 2400, oxygen: 2400 }]);
  });
});

describe('⚗️ tanks for hydrogen and for oxygen', () => {
  it('make a ship of it once there is some for either', () => {
    fit('engine-block', 'helm-console');
    mount({ ...THIN, kind: 'hydrogen' });
    expect([devices.isShipReady(), devices.shipFuelCapacity()]).toEqual([false, 0]);
    mount({ ...THIN, side: 'roof-pos', kind: 'oxygen' });
    expect([devices.isShipReady(), devices.shipFuelCapacity()]).toEqual([true, 4800]);
    expect(tanksBySize(shipTanks())).toBe('hydrogen 1 × 4,800, oxygen 1 × 9,600');
  });

  it('have a gauge each, with what the tanks for both hold of it', () => {
    fit('fuel-tank');
    mount(THIN);
    writeFuelLevel(900, 2500);
    expect(propellantGauges(shipTanks())).toEqual([]);
    mount({ ...THIN, side: 'roof-pos', kind: 'oxygen' });
    // (Nothing says yet that there is more of one.)
    expect(propellantGauges(shipTanks())).toEqual([{ one: 'hydrogen', level: 900, holds: 2500 }, { one: 'oxygen', level: 900, holds: 12_100 }]);
    mount({ ...THIN, side: 'wall-neg', kind: 'hydrogen' });
    writeFuelLevel(7000, 7300);
    expect(readFuelLevel(7300)).toBe(7000);
    expect(propellantGauges(shipTanks())).toEqual([{ one: 'hydrogen', level: 7000, holds: 7300 }, { one: 'oxygen', level: 7000, holds: 12_100 }]);
    doc.getMap('ship').set('fuel', { level: 2500, settled: { onTop: { hydrogen: 700, oxygen: 8000 } } });
    expect(propellantGauges(shipTanks())).toEqual([{ one: 'hydrogen', level: 3200, holds: 7300 }, { one: 'oxygen', level: 10_500, holds: 12_100 }]);
  });

  it('🛢️ have those on a ship whose tanks are all for both, too, once there is more of one in them', () => {
    fit('fuel-tank', 'fuel-tank');
    doc.getMap('ship').set('fuel', { level: 150 });
    expect(propellantGauges(shipTanks())).toEqual([]);
    doc.getMap('ship').set('fuel', { level: 110, settled: { onTop: { oxygen: 40 } } });
    expect(readFuelLevel(200)).toBe(110);
    expect(propellantGauges(shipTanks())).toEqual([{ one: 'hydrogen', level: 110, holds: 200 }, { one: 'oxygen', level: 150, holds: 200 }]);
  });
});
