// rackFloor.ts tests: where a fox stands at a rack, before it or behind, from where it sees what
// is in it, and which of its bays a fox means that looks at it.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key' }));

import { farFrom, inBox, pieceBox } from './armsFloor';
import { bindCratesDoc } from './cratesDoc';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE, rotXZ } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { rebuildObstacles } from './obstacles';
import { canWalkTo, rebakeWalkableGrid, walkCanEndAt } from './pathfinding';
import { bayView, baysAhead, crateInBay, inRackAt, neededFor, rackView } from './rackFloor';
import { BAYS, SHELF, bayHigh, bayLeft, bayOf } from './racks';
import { rebuildSeats } from './seats';

const ROTS = [0, 1, 2, 3] as const;
const SIDES = [-1, 1] as const;
const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0, bay?: string): FurnitureItem =>
  ({ id, kind, pos: { x, z }, rot, movable: true, ...(bay !== undefined && { bay }) });
const rack = (x = 0, z = 0, rot: Rot = 0, id = 'rack'): FurnitureItem => piece(id, 'cargo-rack', x, z, rot);
const crate = (no: number, of = 'rack'): FurnitureItem => piece(`crate-${of}${no}`, 'cargo-crate', 5, 5, 0, bayOf(of, no));

/** The room with these in it, and nothing else, as the layout has them. */
function furnish(...items: FurnitureItem[]): void {
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  items.forEach(writeFurnitureItem);
  FURNITURE.splice(0, FURNITURE.length, ...[...readAllFurniture()].map(([id, { kind, x, z, rot, bay }]) => piece(id, kind, x, z, rot, bay)));
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
}
const find = (id: string): FurnitureItem => FURNITURE.find((item) => item.id === id)!;
/** A spot as the rack has it that isn't turned: +x is to the left of whoever stands at −z. */
const at = ({ pos, rot }: FurnitureItem, x: number, z: number): { x: number; z: number } => {
  const p = rotXZ(x, z, rot);
  return { x: pos.x + p.x, z: pos.z + p.z };
};
const seen = ({ pos, rot }: FurnitureItem, { x, z }: { x: number; z: number }): { x: number; z: number } => rotXZ(x - pos.x, z - pos.z, ((4 - rot) % 4) as Rot);

beforeEach(() => {
  bindFloorPlan(new Y.Doc()); // 12 × 12 m
  bindDoorLayoutDoc(new Y.Doc());
});

describe('where a fox stands', () => {
  it('for a crate in a bay: before that, on the side with the shorter way, and sees in between the shelves', () => {
    for (const rot of ROTS) {
      const of = rack(0.5, -0.5, rot);
      furnish(of, ...BAYS.map((no) => crate(no)));
      for (const no of BAYS) {
        for (const side of SIDES) {
          const it_ = find(`crate-rack${no}`);
          const from = at(of, 0.3, side * 3);
          const view = bayView(it_, from)!;
          const told = `rot ${rot}, bay ${no}, side ${side}`;
          expect([walkCanEndAt(view.front.x, view.front.z), canWalkTo(from, view.front), farFrom(view.front, pieceBox(it_)) < 0.96], told).toEqual([true, true, true]);
          const [fox, eye, to] = [view.front, view.eye, view.anchor].map((p) => seen(of, p));
          expect([Math.sign(fox.z), Math.sign(eye.z), Math.abs(fox.x - bayLeft(no)) < 0.7], told).toEqual([side, side, true]);
          // The fox looks at it…
          const [dx, dz] = [it_.pos.x - view.front.x, it_.pos.z - view.front.z];
          expect((Math.sin(view.faceAngle) * dx + Math.cos(view.faceAngle) * dz) / Math.hypot(dx, dz), told).toBeCloseTo(1, 6);
          // …and is seen past: what it looks at is the crate, to the right on the screen, as the
          // panel is to the left.
          expect(Math.abs(to.x - bayLeft(no)), told).toBeLessThan(0.45);
          expect(side * (eye.x - bayLeft(no)), told).toBeLessThan(-0.3);
          // Where the way of that goes past the edge of the rack is over this shelf, and under the
          // next.
          const part = (0.5 - Math.abs(to.z)) / (Math.abs(eye.z) - Math.abs(to.z));
          const high = view.anchor.y + (view.eye.y - view.anchor.y) * part;
          expect([view.eye.y > view.anchor.y, high > bayHigh(no) + 0.6, high < bayHigh(no) + SHELF.each - 0.1], told).toEqual([true, true, true]);
        }
      }
    }
  });

  it('for the rack: before it or behind it, and all of it is before the eye', () => {
    for (const rot of ROTS) {
      const of = rack(0.5, -0.5, rot);
      furnish(of);
      for (const side of SIDES) {
        const from = at(of, -0.4, side * 3.5);
        const view = rackView(of, from)!;
        const [fox, eye] = [view.front, view.eye].map((p) => seen(of, p));
        const told = `rot ${rot}, side ${side}`;
        expect([Math.sign(fox.z), Math.sign(eye.z), Math.abs(fox.x) < 1, canWalkTo(from, view.front)], told).toEqual([side, side, true, true]);
        expect(Math.abs(eye.z), told).toBeGreaterThan(2.5);
        expect(view.eye.y, told).toBeGreaterThan(bayHigh(2));
      }
    }
  });

  it('behind it where a wall is before it, and never looks from outside the room', () => {
    // Its front is to the wall.
    const of = rack(0, -5.5);
    furnish(of, crate(2));
    for (const view of [rackView(of, { x: 0, z: 3 })!, bayView(find('crate-rack2'), { x: 4, z: -5 })!]) expect([view.front.z > -5, view.eye.z > -5]).toEqual([true, true]);
    // It stands across the room's end, with a way round it, and only just.
    const other = rack(-3, 4.5, 0, 'other');
    furnish(other, crate(1, 'other'));
    const view = bayView(find('crate-other1'), { x: -3.4, z: 5.6 })!;
    expect([view.front.z > 5, view.eye.z > 5, view.eye.z < 6]).toEqual([true, true, true]);
  });

  it('at one end of it if other racks leave nothing else, or nowhere', () => {
    const [before, behind] = [rack(0, -1, 0, 'before'), rack(0, 1, 0, 'behind')];
    furnish(rack(), before, behind, crate(0), crate(1));
    const left = bayView(find('crate-rack0'), { x: 4, z: 0 })!;
    expect([left.front.x > 1, Math.abs(left.front.z) < 0.6]).toEqual([true, true]);
    // All round it is something.
    furnish(rack(), before, behind, crate(0), rack(1.5, 0, 1, 'left'), rack(-1.5, 0, 1, 'right'));
    expect([bayView(find('crate-rack0'), { x: 4, z: 0 }), rackView(find('rack'), { x: 4, z: 0 })]).toEqual([null, null]);
  });
});

describe('the bays before a fox', () => {
  /** What it reaches from there, as it looks this way: both as the rack has it. */
  const reached = (of: FurnitureItem, x: number, z: number, [dx, dz]: [number, number]): Array<string | number> => {
    const way = rotXZ(dx, dz, of.rot);
    return baysAhead(at(of, x, z), Math.atan2(way.x, way.z)).map(({ rack: id, no }) => (id === of.id ? no : bayOf(id, no)));
  };

  it('begin with the one that it looks at, and the lower of two', () => {
    for (const rot of ROTS) {
      const of = rack(0.5, -0.5, rot);
      furnish(of);
      for (const side of SIDES) {
        const ahead: [number, number] = [0, -side];
        expect(reached(of, 0.6, side * 1.4, ahead), `${rot} ${side}`).toEqual([0, 2, 1, 3]);
        expect(reached(of, -0.6, side * 1.4, ahead), `${rot} ${side}`).toEqual([1, 3, 0, 2]);
        // It stands before one half, and looks at the other.
        expect(reached(of, 0.6, side * 1.4, [-1, -side]), `${rot} ${side}`).toEqual([1, 3, 0, 2]);
      }
    }
  });

  it('are none that something is in', () => {
    const of = rack();
    furnish(of, crate(0), crate(3));
    expect(reached(of, 0.6, -1.4, [0, 1])).toEqual([2, 1]);
    furnish(of, ...BAYS.map((no) => crate(no)));
    expect(reached(of, 0.6, -1.4, [0, 1])).toEqual([]);
  });

  it('are none for a fox that is too far away, or beside the rack, or looks elsewhere', () => {
    const of = rack();
    furnish(of);
    for (const [x, z, way] of [
      [0, -2.1, [0, 1]], [0, 2.1, [0, -1]], [1.6, -1.2, [0, 1]], [2, 0, [-1, 0]], [0, -1.4, [0, -1]], [0, -1.4, [1, 0.3]], [0, 0, [0, 1]],
    ] as Array<[number, number, [number, number]]>) expect(reached(of, x, z, way), `${x} ${z} ${way}`).toEqual([]);
    expect(reached(of, 0, -1.85, [0, 1])).toHaveLength(4);
    expect(reached(of, 1.35, -1.2, [0, 1])).toHaveLength(4);
  });

  it('are those of both, between two racks', () => {
    const [of, other] = [rack(0, 0), rack(2, 0, 0, 'other')];
    furnish(other, of);
    expect(reached(of, 0.9, -1.4, [0, 1])).toEqual([0, 2, 'other:1', 'other:3', 1, 3, 'other:0', 'other:2']);
    expect(reached(of, 1.2, -1.4, [0, 1])).toEqual(['other:1', 'other:3', 0, 2, 'other:0', 'other:2', 1, 3]);
  });
});

describe('where a fox has to be able to get to', () => {
  it('is one side of a rack or the other, and nowhere else for what is in it', () => {
    for (const rot of ROTS) {
      const of = rack(1, -1, rot);
      furnish(of, crate(0), piece('table', 'game-table', -4, 4));
      const [before, behind] = [at(of, 0, -1.05), at(of, 0, 1.05)];
      const near = (a: { x: number; z: number }) => (b: { x: number; z: number }): boolean => Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;
      const [all, first, second] = [neededFor('rack', before, () => true), neededFor('rack', before, near(before)), neededFor('rack', behind, near(behind))];
      expect([all.length, near(before)(all[0]), near(behind)(all[0].or!)], `rot ${rot}`).toEqual([1, true, true]);
      expect([first.length, near(before)(first[0]), first[0].or], `rot ${rot}`).toEqual([1, true, undefined]);
      expect([second.length, near(behind)(second[0]), second[0].or], `rot ${rot}`).toEqual([1, true, undefined]);
      expect(neededFor('rack', before, () => false)).toEqual([]);
      // Where it can stand on neither, it is where it gets to the rack now, and only there.
      expect(neededFor('rack', { x: 2.4, z: -1 }, near({ x: 2.4, z: -1 }))).toEqual([{ x: 2.4, z: -1 }]);
      expect(neededFor('crate-rack0', before, () => true)).toEqual([]);
    }
    // Everything else has the one place that it had.
    expect([neededFor('table', { x: 1, z: 2 }, () => true), neededFor('table', { x: 1, z: 2 }, () => false), neededFor('nothing', { x: 1, z: 2 }, () => true)]).toEqual([[{ x: 1, z: 2 }], [], [{ x: 1, z: 2 }]]);
  });
});

describe('a crate in a bay', () => {
  it('stands where the rack has that, as long as it is free', () => {
    const of = rack(3, 2, 1);
    furnish(of, crate(1));
    expect(crateInBay('rack:2')).toEqual(piece('rack', 'cargo-crate', 3, 1.5, 1, 'rack:2'));
    for (const bay of ['rack:1', 'rack:4', 'gone:0', 'nonsense']) expect(crateInBay(bay), bay).toBeUndefined();
  });

  it('goes where the rack goes', () => {
    furnish(rack(0, 0, 0), crate(1), crate(2), rack(4, 4, 0, 'other'), crate(0, 'other'), piece('crate-x', 'cargo-crate', 2, 2));
    const there = inRackAt('rack', { x: 1, z: -2, rot: 2 });
    expect(there.map(({ item, place }) => [item.id, place])).toEqual([['crate-rack1', { x: 1.5, z: -2, rot: 2 }], ['crate-rack2', { x: 0.5, z: -2, rot: 2 }]]);
    // (Which says nothing about where it is now.)
    expect(there[0].item.pos).toEqual({ x: -0.5, z: 0 });
    expect(inBox({ x: 1.5, z: -2 }, pieceBox(rack(1, -2, 2)))).toBe(true);
  });
});
