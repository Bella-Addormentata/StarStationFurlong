/**
 * 🔌 A charging dock on a wall (Dorkmo 2026-12-29: "perhaps we should allow for
 * it to be free standing or mounted against the wall?"): where it snaps to, what
 * may be there with it, and which way it is drawn.
 */
import * as THREE from 'three';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.hoisted(() => {
  const g = globalThis as unknown as { window?: unknown; localStorage?: unknown };
  g.window ??= { location: { search: '' }, addEventListener() {}, removeEventListener() {} };
  g.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
});
vi.mock('./deviceFocus', () => ({ isDeviceFocusActive: () => false, deviceFocus: {} }));
import { bindDoorLayoutDoc, readAllDoorLayout, writeDoorLayout } from './doorLayoutDoc';
import { setDoorRecords } from './doorLayout';
import { bindDoorsDoc } from './doorsDoc';
import { validatePlacement } from './editMode';
import { bindFloorPlan, roomPlanArrived, writeRoomDims } from './floorPlanDoc';
import {
  DOCK_WALL_GAP, FURNITURE, buildItemGroup, deviceFrontFor, dockWallOf, showDockMount, snapDockToWall, wallMountBox, type FurnitureItem, type Rot,
} from './furniture';
import { bindFurnitureDoc } from './furnitureDoc';
import { rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid } from './pathfinding';

const ROOM = [...FURNITURE];
const dock = (x: number, z: number, rot: Rot = 0): FurnitureItem => ({ id: 'dock', kind: 'charging-dock', pos: { x, z }, rot, movable: true });
const furnish = (...items: FurnitureItem[]): void => {
  FURNITURE.splice(0, FURNITURE.length, ...items);
  rebuildObstacles();
  rebakeWalkableGrid();
};
const CTX = { playerPositions: [], floodFrom: { x: 0.25, z: 0.25 }, requiredReachable: [] };
const may = (x: number, z: number, rot: Rot) => validatePlacement(dock(0, 0), { x, z }, rot, CTX);

/** 12 by 12 m, with a door in the middle of the north wall. */
beforeEach(() => {
  const doc = new Y.Doc();
  for (const bind of [bindFloorPlan, bindFurnitureDoc, bindDoorLayoutDoc, bindDoorsDoc]) bind(doc);
  roomPlanArrived(doc);
  writeRoomDims(2, 2);
  writeDoorLayout({ id: 'north', wall: 'y-', lateral: 0, size: 'large', placed: true });
  setDoorRecords(readAllDoorLayout());
  furnish();
});
afterAll(() => furnish(...ROOM));

const NEAR = 6 - DOCK_WALL_GAP;

it('snaps to a wall that it is brought near to, its back to that, and to none further off', () => {
  expect(snapDockToWall(2.1, -5)).toEqual({ x: 2, z: -NEAR, rot: 0 });
  expect(snapDockToWall(2.1, 5.8)).toEqual({ x: 2, z: NEAR, rot: 2 });
  expect(snapDockToWall(-5, 1.3)).toEqual({ x: -NEAR, z: 1.5, rot: 1 });
  expect(snapDockToWall(5, -1.3)).toEqual({ x: NEAR, z: -1.5, rot: 3 });
  expect(snapDockToWall(4.7, -4.7)).toBeNull();
  for (const [x, z] of [[2, -5], [2, 5], [-5, 2], [5, 2]]) {
    const at = snapDockToWall(x, z)!;
    expect(dockWallOf(at, at.rot)).not.toBeNull();
    expect(dockWallOf(at, ((at.rot + 1) % 4) as Rot), 'turned from it, it stands').toBeNull();
  }
});

describe('what goes with it there', () => {
  it('it may hang on a bare wall, and stand free on the floor', () => {
    expect(may(3, -NEAR, 0)).toEqual({ ok: true });
    expect(may(2, 2, 1)).toEqual({ ok: true });
    expect(may(3, -NEAR, 1), 'near the wall it goes on that').toEqual({ ok: false, reason: 'out of bounds' });
    expect(wallMountBox('charging-dock', { x: 2, z: 2 }, 0)).toBeNull();
    expect(wallMountBox('charging-dock', { x: 3, z: -NEAR }, 0)!.z0).toBeLessThan(-6);
  });

  it('not across a door, over another panel, or behind furniture', () => {
    expect(may(1, -NEAR, 0)).toEqual({ ok: false, reason: 'a doorway needs that stretch of wall' });
    furnish({ id: 'tv', kind: 'smart-tv', pos: { x: 5.97, z: 0 }, rot: 3, movable: true });
    expect(may(NEAR, 0, 3)).toMatchObject({ ok: false });
    furnish({ id: 'trunk', kind: 'storage-trunk', pos: { x: -5.5, z: 0 }, rot: 1, movable: true });
    expect(may(-NEAR, 0, 1)).toMatchObject({ ok: false });
  });

  it('nor does a panel go over it', () => {
    furnish(dock(NEAR, 0, 3));
    const panel: FurnitureItem = { id: 'computer', kind: 'wall-computer', pos: { x: 5.97, z: 3 }, rot: 3, movable: true };
    expect(validatePlacement(panel, { x: 5.97, z: 0.5 }, 3, CTX)).toEqual({ ok: false, reason: 'dock hangs there already' });
    expect(validatePlacement(panel, { x: 5.97, z: 3 }, 3, CTX)).toEqual({ ok: true });
  });
});

it('has its screen on the other side where nobody can stand on the first', () => {
  const inRoom = (x: number, z: number): boolean => Math.abs(x) < 5.5 && Math.abs(z) < 5.5;
  expect(deviceFrontFor('charging-dock', { x: 0, z: -NEAR }, 0, null, inRoom)!.x).toBe(1);
  expect(deviceFrontFor('charging-dock', { x: 5, z: -NEAR }, 0, null, inRoom)!.x).toBe(4);
});

it('is drawn as a panel on the wall, or with a post on its pad', () => {
  const shown = (group: THREE.Object3D): boolean[] => {
    const { free, wall } = group.getObjectByName('dockMount')!.userData as Record<string, THREE.Object3D>;
    return [free.visible, wall.visible];
  };
  const group = buildItemGroup(dock(2, 2));
  expect(shown(group)).toEqual([true, false]);
  group.position.set(3, 0, -NEAR);
  showDockMount(group);
  expect(shown(group)).toEqual([false, true]);
  // Nothing of it goes through the wall.
  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  group.traverseVisible((part) => { if (part instanceof THREE.Mesh) box.expandByObject(part, true); });
  expect(box.min.z).toBeGreaterThan(-6);
  group.rotation.y = Math.PI;
  showDockMount(group);
  expect(shown(group)).toEqual([true, false]);
});
