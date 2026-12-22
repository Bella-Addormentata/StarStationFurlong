/**
 * 🛢️ What can't go where a fuel tank lies along the outside of a module, or
 * where the robots are putting one: a door, a window, a cupola, an engine or a
 * small tank; and the end of the module, as long as one reaches into it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

// editMode reads the page's address as it loads, and pulls in the controller
// of the devices, which listens to the page.
vi.hoisted(() => {
  const g = globalThis as unknown as { window?: unknown; localStorage?: unknown };
  g.window ??= { location: { search: '' }, addEventListener() {}, removeEventListener() {} };
  const store = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
  };
});
vi.mock('./deviceFocus', () => ({ isDeviceFocusActive: () => false, deviceFocus: {} }));
import { bindDoorLayoutDoc, readAllDoorLayout, writeDoorLayout } from './doorLayoutDoc';
import { setDoorRecords } from './doorLayout';
import { bindDoorsDoc } from './doorsDoc';
import { validateCupolaWall, validateDoorPlacement, validateWindowPlacement } from './editMode';
import { bindExteriorDoc, putTankIn } from './exteriorDoc';
import { bindFloorPlan, roomPlanArrived, writeRoomDims } from './floorPlanDoc';
import { FURNITURE, type FurnitureItem } from './furniture';
import { bindFurnitureDoc } from './furnitureDoc';
import { findFreeExteriorSpot, setChainBoxProvider, setTankCheck, snapExteriorPos, validateExteriorPlacement } from './hull';
import type { HullTank } from './hullTank';
import { startTanks, tanksToBe, wallHasTank } from './hullTankJob';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { lengthBlocker } from './moduleLengthDoc';
import { bindRobotDoc } from './robotDoc';
import { bindWindowLayoutDoc } from './windowLayoutDoc';

let doc: Y.Doc;
const OK = { ok: true };
const no = (reason: string) => ({ ok: false, reason });
const there = (side: HullTank['side'], across: number, long: number, along: number) =>
  putTankIn(doc, { side, across, long, along, took: noMaterials(), job: `hub@${side}` });

/** A module 12 by 24 m along z, with a door in one end. */
beforeEach(() => {
  doc = new Y.Doc();
  for (const bind of [
    bindFloorPlan, bindFurnitureDoc, bindDoorLayoutDoc, bindWindowLayoutDoc, bindRobotDoc, bindModuleBuildDoc, bindDoorsDoc, bindExteriorDoc,
  ]) bind(doc);
  roomPlanArrived(doc);
  writeRoomDims(2, 4);
  FURNITURE.length = 0;
  setChainBoxProvider(() => []);
  setTankCheck(wallHasTank);
  writeDoorLayout({ id: 'end', wall: 'y-', lateral: 0, size: 'large', placed: true });
  setDoorRecords(readAllDoorLayout());
  return () => setTankCheck(null);
});

describe('where a fuel tank is', () => {
  it('goes no door: not under it, nor in a wall it leaves no module the room at', () => {
    there('wall-pos', 4.5, 8, -4);
    expect(validateDoorPlacement('x+', -4)).toEqual(no('a fuel tank is on the outside there'));
    // Half a tube beside its end, and further on.
    expect(validateDoorPlacement('x+', 1)).toEqual(no('a fuel tank is on the outside there'));
    expect([validateDoorPlacement('x+', 2), validateDoorPlacement('x-', -4), validateDoorPlacement('y+', 0)]).toEqual([OK, OK, OK]);
    // A fat one on the slope above the other wall hangs over the whole of it.
    there('roof-neg', 6, 6, 9);
    expect(validateDoorPlacement('x-', -8)).toEqual(no('the fuel tanks outside leave no room for a module at this wall'));
    expect(validateDoorPlacement('y+', 0)).toEqual(OK);
  });

  it('goes no window, engine or small tank', () => {
    there('wall-pos', 3, 6, -9);
    there('ridge', 6, 12, 0);
    const pane = (side: HullTank['side'], along: number) => validateWindowPlacement(side, along, 2, 2, 1.4);
    expect([pane('wall-pos', -9), pane('wall-pos', -5)]).toEqual([no('a fuel tank is on the outside there'), no('a fuel tank is on the outside there')]);
    expect([pane('wall-pos', -4), pane('wall-neg', -9), pane('ridge', 8)]).toEqual([OK, OK, OK]);

    const under = snapExteriorPos('engine-block', 8, -9);
    const engine: FurnitureItem = { id: 'e', kind: 'engine-block', pos: under, rot: under.rot, movable: true };
    expect(validateExteriorPlacement(engine, under, under.rot)).toEqual(no('a long fuel tank is there'));
    const spot = findFreeExteriorSpot('engine-block', engine, under)!;
    expect(validateExteriorPlacement(engine, spot, spot.rot)).toEqual(OK);
    // On the ends of the module there is none in the way.
    expect(wallHasTank('y+', 0, 6)).toBe(false);
  });

  it('goes no cupola, as long as it reaches to that end', () => {
    there('floor', 1.5, 20, -2);
    expect(validateCupolaWall('y+')).toEqual(OK);
    there('floor', 1.5, 20, 2);
    expect(validateCupolaWall('y+')).toEqual(no('take off the fuel tank outside that reaches to the y+ end first'));
  });

  it('ends no module that would have to be longer for it', () => {
    there('ridge', 3, 18, -3);
    expect(lengthBlocker('hub', 'y+', { cols: 2, rows: 3 })).toBeNull();
    expect(lengthBlocker('hub', 'y+', { cols: 2, rows: 2 })).toBe('a fuel tank outside reaches into the part that would go: take it off first');
  });

  it('is where it is going to be, too', () => {
    expect(startTanks('hub', ['wall-pos', 'roof-neg'], { across: 6, long: 12 })).toBeNull();
    expect(tanksToBe()).toHaveLength(2);
    expect(validateDoorPlacement('x+', 0)).toEqual(no('a fuel tank is on the outside there'));
    expect(validateDoorPlacement('x-', 0)).toEqual(no('the fuel tanks outside leave no room for a module at this wall'));
    expect(validateWindowPlacement('roof-neg', 0, 1.6, 2, 1.4)).toEqual(no('a fuel tank is on the outside there'));
  });
});
