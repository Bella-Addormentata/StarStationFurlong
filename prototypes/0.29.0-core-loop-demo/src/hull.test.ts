/** 🛰️ What hangs on the outside of the hull hangs on the walls the room has. */
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bindFloorPlan, writeRoomDims } from './floorPlanDoc';
import { FURNITURE, type FurnitureItem } from './furniture';
import { effectiveWallExtent, findFreeExteriorSpot, isExteriorItem, isExteriorPos, snapExteriorPos, validateExteriorPlacement } from './hull';

const engine = (pos: { x: number; z: number }): FurnitureItem => ({ id: 'e', kind: 'engine-block', pos, rot: 0, movable: true });

beforeEach(() => {
  bindFloorPlan(new Y.Doc());
  FURNITURE.length = 0;
});

describe('hull mounts in a room of another size', () => {
  it('stand on the walls of a 12 by 30 m module, and its floor is inside', () => {
    writeRoomDims(2, 5);
    expect(isExteriorPos({ x: 0, z: 12 })).toBe(false);
    expect(isExteriorPos({ x: 0, z: 15.5 })).toBe(true);
    expect(isExteriorPos({ x: 6.5, z: 0 })).toBe(true);
    const end = snapExteriorPos('engine-block', 3.2, 17);
    expect(end.z).toBeGreaterThan(15);
    expect(effectiveWallExtent('y+')).toBe(15);
    expect(effectiveWallExtent('x+')).toBe(6);
    expect(validateExteriorPlacement(engine(end), end, end.rot)).toEqual({ ok: true });
    // Far along a side wall that the standard room has no more of.
    const side = snapExteriorPos('engine-block', 8, 13);
    expect(side.x).toBeGreaterThan(6);
    expect(side.z).toBeCloseTo(13, 0);
    expect(validateExteriorPlacement(engine(side), side, side.rot)).toEqual({ ok: true });
  });

  it('🚀 finds a spot for a thruster on the hull itself, and not on a tank that hangs there', () => {
    const tank = snapExteriorPos('fuel-tank', 3, 9);
    FURNITURE.push({ id: 't', kind: 'fuel-tank', pos: tank, rot: tank.rot, movable: true });
    const thruster: FurnitureItem = { id: 'f', kind: 'thruster', pos: { x: 0, z: 0 }, rot: 0, movable: true };
    const [any, wall] = [false, true].map((onWall) => findFreeExteriorSpot('thruster', thruster, { x: tank.x, z: tank.z + 1 }, onWall)!);
    expect([any.mountParent, wall.mountParent]).toEqual(['t', undefined]);
    expect(validateExteriorPlacement(thruster, wall, wall.rot)).toEqual({ ok: true });
  });

  it('finds a free spot on a 30 m square one', () => {
    writeRoomDims(5, 5);
    const spot = findFreeExteriorSpot('engine-block', engine({ x: 0, z: 0 }), { x: 12, z: 14 })!;
    expect(isExteriorPos(spot)).toBe(true);
    expect(Math.hypot(spot.x - 12, spot.z - 14)).toBeLessThan(4);
    FURNITURE.push({ ...engine(spot), rot: spot.rot });
    expect(isExteriorItem(FURNITURE[0])).toBe(true);
  });
});
