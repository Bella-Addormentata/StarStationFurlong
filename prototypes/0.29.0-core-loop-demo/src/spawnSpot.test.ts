// spawnSpot.ts tests: the free floor nearest to a spot that somebody has in mind, with room
// around what nobody bumps into.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

// (The drop gate comes with all of edit mode, which wants a page as it is loaded.)
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window ??= { location: { search: '' }, addEventListener() {}, removeEventListener() {} };
});
vi.mock('./deviceFocus', () => ({ isDeviceFocusActive: () => false, deviceFocus: {} }));

import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid } from './pathfinding';
import { rebuildSeats } from './seats';
import { findSpawnSpot, type SpotWanted } from './spawnSpot';
import type { World } from './world';

const piece = (id: string, kind: FurnitureKind, x = 0, z = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot: 0, movable: true });
const me = { x: 0, z: 0 };
let others: Array<{ x: number; z: number }> = [];
const world = {
  getPlayer: () => ({ getSeatedSeatId: () => null, getPosition: () => me }),
  getRemotePlayerPositions: () => others,
} as unknown as World;
const FLUSH = [{ margin: 0, within: 3 }];
const spot = (kind: FurnitureKind, wanted?: SpotWanted, passes = FLUSH) => findSpawnSpot(world, piece('new', kind), passes, wanted);

beforeEach(() => {
  bindFloorPlan(new Y.Doc()); // 12 × 12 m
  bindDoorLayoutDoc(new Y.Doc());
  furnish();
  others = [];
});
function furnish(...items: FurnitureItem[]): void {
  FURNITURE.splice(0, FURNITURE.length, ...items);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
}

describe('a spot near another than the player', () => {
  // (The middle of a tile, where a piece of one by one stands.)
  const near = { x: 2.5, z: 1.5 };

  it('is that one if it is free, and else the next, but no further than it may be', () => {
    expect(spot('lamp-table', { near })).toEqual(near);
    furnish(piece('chair', 'armchair-left', 2.5, 1.5));
    const next = spot('lamp-table', { near })!;
    expect(Math.max(Math.abs(next.x - near.x), Math.abs(next.z - near.z))).toBeGreaterThanOrEqual(1);
    expect(Math.hypot(next.x - near.x, next.z - near.z)).toBeLessThan(2);
    expect(spot('lamp-table', { near }, [{ margin: 0, within: 0.9 }])).toBeNull();
  });

  it('is as far off as it has to be, either way', () => {
    const wide = [{ margin: 0, within: 9 }];
    // Sofas side by side take up all of that half of the room.
    furnish(...[0, 1, 2, 3, 4, 5].flatMap((x) => [-4.5, -1.5, 1.5, 4.5].map((z) => ({ ...piece(`s${x}${z}`, 'sofa-back', x + 0.5, z), rot: 1 as const }))));
    expect(spot('lamp-table', { near }, wide)).toMatchObject({ x: -0.5, z: 1.5 });
    furnish(...[0, 1, 2, 3, 4, 5].flatMap((z) => [-4.5, -1.5, 1.5, 4.5].map((x) => piece(`s${x}${z}`, 'sofa-back', x, z + 0.5))));
    expect(spot('lamp-table', { near }, wide)).toMatchObject({ x: 2.5, z: -0.5 });
  });

  it('is never where a player stands', () => {
    for (const kind of ['lamp-table', 'rose-bouquet'] as const) {
      others = [near];
      const at = spot(kind, { near, pad: 0.35 })!;
      expect(Math.max(Math.abs(at.x - near.x), Math.abs(at.z - near.z))).toBeGreaterThan(0.7);
      const mine = spot(kind, { near: me, pad: 0.35 })!;
      expect(Math.max(Math.abs(mine.x), Math.abs(mine.z))).toBeGreaterThan(0.7);
    }
  });

  it('is only where whoever asks agrees', () => {
    expect(spot('lamp-table', { near, ok: ({ x }) => x < 2 })).toEqual({ x: 1.5, z: 1.5 });
    expect(spot('lamp-table', { near, ok: () => false })).toBeNull();
  });
});

it('has room around it for what nobody bumps into, if that is asked for', () => {
  const near = { x: 3, z: 2 };
  furnish(piece('sofa', 'sofa-back', 3, 2));
  // Flowers would stand in the sofa.
  expect(spot('rose-bouquet', { near })).toEqual(near);
  expect(Math.abs(spot('rose-bouquet', { near, pad: 0.35 })!.z - near.z)).toBeGreaterThan(0.7);
  // A robot's dock has it by itself.
  expect(Math.abs(spot('charging-dock', { near })!.z - near.z)).toBeGreaterThan(0.7);
});
