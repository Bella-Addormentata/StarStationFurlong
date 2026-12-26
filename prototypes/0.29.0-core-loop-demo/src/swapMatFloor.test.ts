// swapMatFloor.ts tests: a mat goes between the two who swap something on it, and each stands at
// their own end of it and sees all of it.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

// (The drop gate comes with all of edit mode, which wants a page as it is loaded.)
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window ??= { location: { search: '' }, addEventListener() {}, removeEventListener() {} };
});
vi.mock('./deviceFocus', () => ({ isDeviceFocusActive: () => false, deviceFocus: {} }));

import { farFrom, pieceBox } from './armsFloor';
import type { Spot } from './armsFloor';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { rebuildObstacles } from './obstacles';
import { canWalkTo, rebakeWalkableGrid, walkCanEndAt } from './pathfinding';
import { SEATS, rebuildSeats } from './seats';
import { endOf, matView, spotForMat } from './swapMatFloor';
import { otherSide } from './swaps';
import type { World } from './world';

const ROTS = [0, 1, 2, 3] as const;
const SIDES = ['a', 'b'] as const;
const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });
const mat = (x = 0, z = 0, rot: Rot = 0): FurnitureItem => piece('mat-x', 'swap-mat', x, z, rot);

function furnish(...items: FurnitureItem[]): void {
  FURNITURE.splice(0, FURNITURE.length, ...items);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
}
beforeEach(() => {
  bindFloorPlan(new Y.Doc()); // 12 × 12 m
  bindDoorLayoutDoc(new Y.Doc());
  furnish();
});
const apart = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);
/** So much does a way lead to where `to` is, seen from there: 1 straight to it, −1 away. */
const looksAt = (from: Spot, angle: number, to: Spot): number => (Math.sin(angle) * (to.x - from.x) + Math.cos(angle) * (to.z - from.z)) / apart(from, to);

describe('where the two stand', () => {
  it('is at an end of the mat each, one over from the other', () => {
    expect(ROTS.map((rot) => endOf(mat(1, 2, rot), 'a')).map(({ x, z }) => [x, z].map((v) => Math.round(v * 100) / 100))).toEqual([[1, 0.6], [-0.4, 2], [1, 3.4], [2.4, 2]]);
    for (const rot of ROTS) {
      const [a, b] = SIDES.map((side) => endOf(mat(1, 2, rot), side));
      expect([(a.x + b.x) / 2, (a.z + b.z) / 2, apart(a, b)].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 2, 2.8]);
    }
  });

  it('is there wherever they come from, and they see all of it, past themselves', () => {
    for (const rot of ROTS) {
      for (const side of SIDES) {
        const it_ = mat(0.5, -0.5, rot);
        furnish(it_);
        for (const from of [{ x: 4, z: 3 }, { x: -4, z: 1 }, { x: 0.5, z: -0.5 }, endOf(it_, otherSide(side))]) {
          const told = `rot ${rot}, side ${side}, from ${JSON.stringify(from)}`;
          const { front, faceAngle, eye, anchor } = matView(it_, side, from)!;
          expect([apart(front, endOf(it_, side)) < 0.55, walkCanEndAt(front.x, front.z), canWalkTo(from, front), farFrom(front, pieceBox(it_)) > 0.29], told).toEqual([true, true, true, true]);
          expect(looksAt(front, faceAngle, it_.pos), told).toBeCloseTo(1, 6);
          // From behind their back and over their shoulder, with the mat to the right on the
          // screen, as the panel is to the left.
          expect([looksAt(eye, faceAngle, front) > 0.7, eye.y > anchor.y + 1, apart(anchor, it_.pos) < 0.6], told).toEqual([true, true, true]);
          const toLeft = (at: Spot): number => Math.cos(faceAngle) * (at.x - it_.pos.x) - Math.sin(faceAngle) * (at.z - it_.pos.z);
          expect([toLeft(eye) > 0.4, toLeft(anchor) > 0.4], told).toEqual([true, true]);
        }
      }
    }
  });

  it('is where they are, if that is at their own end already', () => {
    furnish(mat());
    const at = { x: 0.2, z: -1.3 };
    expect(matView(mat(), 'a', at)!.front).toEqual(at);
    expect(matView(mat(), 'b', at)!.front.z).toBeGreaterThan(1);
  });

  it('is beside it, where something stands at their end, and nowhere, if they can\'t get to it', () => {
    const chair = piece('chair', 'armchair-left', 0, -1.4);
    furnish(mat(), chair);
    const { front } = matView(mat(), 'a', { x: 3, z: -3 })!;
    expect([farFrom(front, pieceBox(mat())) > 0.29, farFrom(front, pieceBox(chair)) > 0.37, walkCanEndAt(front.x, front.z)]).toEqual([true, true, true]);
    // (Not on it either, though nobody bumps into it.)
    expect(farFrom(matView(mat(), 'a', { x: 0, z: 0 })!.front, pieceBox(mat()))).toBeGreaterThan(0.29);
    // (Three sofas and a chair around it.)
    furnish(mat(), chair, piece('w1', 'sofa-back', 1.6, 0, 1), piece('w2', 'sofa-back', -1.6, 0, 1), piece('w3', 'sofa-back', 0, 1.6), piece('w4', 'sofa-back', 0, -1.6));
    expect(matView(mat(), 'a', { x: 4, z: 4 })).toBeNull();
  });

  it('is seen from within the room, also right at a wall', () => {
    const [near, eyes] = [mat(-5.5, 4.5), [] as Spot[]];
    furnish(near);
    for (const side of SIDES) eyes.push(matView(near, side, { x: 0, z: 0 })!.eye);
    for (const rot of ROTS) {
      for (const side of SIDES) {
        // Their back is to the wall: that end is 1.1 m from it.
        const { x, z } = endOf(mat(0, 0, rot), side);
        const near2 = mat(Math.round(x * 2.5) || 0, Math.round(z * 2.5) || 0, rot);
        furnish(near2);
        eyes.push(matView(near2, side, { x: 0, z: 0 })!.eye);
      }
    }
    for (const { x, z } of eyes) expect([Math.abs(x) <= 5.8, Math.abs(z) <= 5.8], JSON.stringify(eyes)).toEqual([true, true]);
  });
});

describe('where a new mat goes', () => {
  let me = { x: 0, z: 0 };
  let facing = 0;
  let others: Spot[] = [];
  const world = {
    getPlayer: () => ({ getSeatedSeatId: () => null, getPosition: () => me, getFacing: () => facing }),
    getRemotePlayerPositions: () => others,
  } as unknown as World;
  /** For the player at `from`, who has this side, and somebody over there. */
  const lies = (from: Spot, there?: Spot, side: 'a' | 'b' = 'a') => {
    [me, others] = [from, there ? [there] : []];
    return spotForMat(world, mat(), side, there);
  };
  beforeEach(() => { [me, facing, others] = [{ x: 0, z: 0 }, 0, []]; });

  it('is halfway between the two, with the end of each toward them', () => {
    for (let way = 0; way < 16; way++) {
      for (const far of [1, 2.5, 5]) {
        for (const side of SIDES) {
          const angle = (way * Math.PI) / 8;
          const from = { x: -Math.sin(angle) * far / 2, z: -Math.cos(angle) * far / 2 };
          const there = { x: -from.x, z: -from.z };
          const told = `way ${way}, ${far} m, side ${side}`;
          const at = lies(from, there, side)!;
          expect(Math.hypot(at.x, at.z), told).toBeLessThan(0.75);
          const ends = [side, otherSide(side)].map((one) => endOf({ pos: at, rot: at.rot! }, one));
          expect([apart(ends[0], from) < apart(ends[1], from), apart(ends[1], there) < apart(ends[0], there)], told).toEqual([true, true]);
          for (const end of ends) expect(canWalkTo(from, end), told).toBe(true);
        }
      }
    }
  });

  it('is near the player who lays it out, if the other is far off, and before them without anybody', () => {
    expect(apart(lies({ x: -5, z: 0 }, { x: 5, z: 0 })!, { x: -3.6, z: 0 })).toBeLessThan(0.75);
    for (const way of [0, 1, 2, 3]) {
      facing = (way * Math.PI) / 2;
      expect(apart(lies({ x: 0, z: 0 })!, { x: Math.sin(facing) * 1.4, z: Math.cos(facing) * 1.4 })).toBeLessThan(0.75);
    }
  });

  it('is not on something, nor half in a wall, and has both ends free', () => {
    const [from, there] = [{ x: 0, z: -2 }, { x: 0, z: 2 }];
    for (const small of ['rose-bouquet', 'beach-ball', 'charging-dock', 'swap-mat', 'armchair-left', 'lamp-table'] as const) {
      furnish(piece('small', small, 0, 0));
      const at = lies(from, there)!;
      const [box, other] = [pieceBox(mat(at.x, at.z, at.rot)), pieceBox(FURNITURE[0])];
      expect(box.x0 >= other.x1 || box.x1 <= other.x0 || box.z0 >= other.z1 || box.z1 <= other.z0, `${small} ${JSON.stringify(at)}`).toBe(true);
    }
    furnish();
    const [atWall, along] = [lies({ x: 5.5, z: -1 }, { x: 5.5, z: 1 })!, lies({ x: -2, z: 5.6 }, { x: 0, z: 5.6 })!];
    expect([pieceBox(mat(atWall.x, atWall.z, atWall.rot)).x1 < 6, pieceBox(mat(along.x, along.z, along.rot)).z1 < 6]).toEqual([true, true]);
    for (const side of SIDES) expect([canWalkTo(from, endOf({ pos: atWall, rot: atWall.rot! }, side)), canWalkTo(from, endOf({ pos: along, rot: along.rot! }, side))]).toEqual([true, true]);
  });

  it('has both ends free, whatever stands around there', () => {
    const [from, there] = [{ x: 0, z: -3 }, { x: 0, z: 3 }];
    for (let i = 0; i < 16; i++) {
      const [x, z] = [Math.sin(i * Math.PI / 8) * 1.4, Math.cos(i * Math.PI / 8) * 1.4];
      furnish(piece('table', 'coffee-table-back', x, z));
      const at = lies(from, there)!;
      expect(SIDES.map((side) => canWalkTo(from, endOf({ pos: at, rot: at.rot! }, side))), `${i} ${JSON.stringify(at)}`).toEqual([true, true]);
      expect(apart(at, { x: 0, z: 0 })).toBeLessThan(3);
    }
  });

  it('is rather turned than far off, and rather far off than nowhere', () => {
    // Two rows of sofas leave a way between them that is just wide enough for it along that.
    const rows = (...at: number[]): FurnitureItem[] => at.flatMap((z) => [-3, -1, 1, 3].map((x) => piece(`s${x}${z}`, 'sofa-back', x, z)));
    furnish(...rows(-1.5, 1.5));
    const at = lies({ x: 0, z: -3 }, { x: 0, z: 3 })!;
    expect([Math.abs(at.z) < 0.6, at.rot! % 2]).toEqual([true, 1]);
    // With more of them a fox still gets through, but there is no floor for it anywhere near.
    const { z0, z1 } = pieceBox(FURNITURE[0]);
    const step = z1 - z0 + 0.96;
    furnish(...rows(...[-3, -2, -1, 0, 1, 2, 3].map((i) => i * step)));
    const [from, there] = [{ x: -1, z: step / 2 }, { x: 1, z: step / 2 }];
    expect(canWalkTo(from, there)).toBe(true);
    expect(apart(lies(from, there)!, { x: 0, z: step / 2 })).toBeGreaterThan(3);
  });

  it('is nowhere if there is no way for the other to where the player gets to, wherever they sit', () => {
    // A row of sofas from wall to wall, each with its front to where `z` is less, or more.
    const wall = (rot: Rot): FurnitureItem[] => [-5, -3, -1, 1, 3, 5].map((x) => piece(`s${x}`, 'sofa-back', x, 0, rot));
    for (const rot of [0, 2] as const) {
      furnish(...wall(rot));
      const seat = SEATS.find(({ id }) => id.startsWith('s-1:'))!;
      const front = Math.sign(seat.front.z);
      const from = { x: 0, z: front * 3 };
      const [near, far] = [{ x: 2, z: front * 4 }, { x: 0, z: front * -3 }];
      expect([canWalkTo(from, near), canWalkTo(from, far)]).toEqual([true, false]);
      for (const side of SIDES) {
        const told = `rot ${rot}, side ${side}`;
        expect([lies(from, near, side), lies(from, seat.sit, side), lies(from, undefined, side)].map((at) => at && Math.sign(at.z)), told).toEqual([front, front, front]);
        expect([lies(from, far, side), lies(far, seat.sit, side)], told).toEqual([null, null]);
      }
    }
  });

  it('is nowhere in a room that has no floor left for it', () => {
    furnish(...[-4.5, -1.5, 1.5, 4.5].flatMap((x) => Array.from({ length: 12 }, (_, z) => piece(`s${x}${z}`, 'sofa-back', x, z - 5.5))));
    expect(lies({ x: 5.9, z: 5.9 }, { x: 5.9, z: -5.9 })).toBeNull();
  });
});
