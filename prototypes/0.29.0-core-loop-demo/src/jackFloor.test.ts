// jackFloor.ts tests: where a fox stands to get its pallet jack under a piece of furniture, and
// where that would stand if it were let down.

import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { isLiftable } from './arms';
import { farFrom, pieceBox } from './armsFloor';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE, FURNITURE_DEFS } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { besideFox, halfAlong, isAlong, loadFar, standAtJack, standToLift, standingJack, underJack, underLoad } from './jackFloor';
import { HANDLE, ahead, behind, wrap } from './jackTrail';
import { OBSTACLES, playerFitsAt, rebuildObstacles } from './obstacles';
import { canWalkTo, rebakeWalkableGrid, walkCanEndAt } from './pathfinding';
import { bayOf, bayPlace } from './racks';
import { rebuildSeats } from './seats';

const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });
const BIG = (Object.keys(FURNITURE_DEFS) as FurnitureKind[]).filter((kind) => isLiftable(kind) && FURNITURE_DEFS[kind].footprint);
const ROTS = [0, 1, 2, 3] as const;
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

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

describe('what is on the forks', () => {
  it('lies along them if it is longer that way, and begins right before the frame', () => {
    expect(ROTS.map((turn) => isAlong('sofa-back', turn))).toEqual([false, true, false, true]);
    expect(ROTS.map((turn) => isAlong('armchair-left', turn))).toEqual([true, true, true, true]);
    expect(halfAlong('sofa-back', 1)).toBeGreaterThan(halfAlong('sofa-back', 0));
    expect(halfAlong('rose-bouquet', 0)).toBeGreaterThan(0.1);
    for (const kind of BIG) for (const turn of ROTS) expect(loadFar(kind, turn) - halfAlong(kind, turn)).toBeCloseTo(0.36, 6);
  });
});

describe('where a fox stands to lift a piece', () => {
  it.each(BIG)('%s: before one end of it, with the forks under it, and there it would stand again', (kind) => {
    for (const rot of ROTS) {
      const it_ = piece('it', kind, 0.5, -0.5, rot);
      furnish(it_);
      const at = standToLift(it_, { x: -4.5, z: 4.5 })!;
      expect([kind, rot, at && isAlong(kind, at.turn)]).toEqual([kind, rot, true]);
      expect([playerFitsAt(at.x, at.z), walkCanEndAt(at.x, at.z)]).toEqual([true, true]);
      // By the handle, which it looks along.
      expect(apart(at.jack, ahead(at, at.faceAngle, HANDLE))).toBeCloseTo(0, 6);
      expect(at.jack.a).toBeCloseTo(at.faceAngle, 6);
      const box = pieceBox(it_);
      const [middle, down] = [{ x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2 }, underLoad(at.jack, kind, at.turn)];
      expect([apart(down, middle) < 1e-6, down.rot]).toEqual([true, rot]);
    }
  });

  const sofa = piece('sofa', 'sofa-back', 0, 0);
  /** How a stand looks at the sofa, in quarter turns. */
  const looks = (from = { x: 3, z: 0 }): number | undefined => { const at = standToLift(sofa, from); return at ? (Math.round(at.faceAngle / (Math.PI / 2)) + 4) % 4 : undefined; };

  it('is at the nearer end, or else the other, or at a side if there is no room at either', () => {
    furnish(sofa);
    expect([looks(), looks({ x: -3, z: 0.4 })]).toEqual([3, 1]);
    const [right, left] = [piece('right', 'game-table', 3, 0), piece('left', 'game-table', -3, 0)];
    furnish(sofa, right);
    expect(looks()).toBe(1);
    furnish(sofa, right, left);
    expect([looks({ x: 0, z: 3 }), looks({ x: 0, z: -3 })]).toEqual([2, 0]);
    furnish(sofa, right, left, piece('front', 'game-table', 0, 2.5), piece('back', 'game-table', 0, -2.5));
    expect(looks({ x: 5, z: 5 })).toBeUndefined();
  });

  it('is nowhere that something else stands between the fox and the piece, however wide the jack is', () => {
    furnish(sofa);
    const from = { x: 4, z: 0 };
    const at = standToLift(sofa, from)!;
    expect(at.x).toBeGreaterThan(1.5);
    // A stool where the jack goes in, a little to the side of the way: there is room for the fox
    // behind it still.
    const beside = (edge: number): boolean[] => {
      const { x0, x1, z0, z1 } = pieceBox(piece('stool', 'tiki-bar-stool', 0, 0));
      const stool = piece('stool', 'tiki-bar-stool', at.jack.x - 0.15 - (x0 + x1) / 2, at.jack.z + edge - z0);
      furnish(sofa, stool);
      expect([pieceBox(stool).z0 - at.z, z1 > z0]).toEqual([expect.closeTo(edge, 6), true]);
      return [canWalkTo(from, at), looks(from) === 3];
    };
    expect([beside(0.25), beside(0.35)]).toEqual([[true, false], [true, true]]);
    // What is right behind the fox is in nobody's way.
    furnish(sofa, piece('table', 'game-table', at.x + 0.45 + 1, at.z));
    expect([canWalkTo({ x: 0, z: 3 }, at), standToLift(sofa, { x: 3, z: 3 })?.faceAngle]).toEqual([true, at.faceAngle]);
  });

  it('is somewhere that the fox can walk to', () => {
    // A row of tables from wall to wall.
    furnish(sofa, ...[-5, -3, -1, 1, 3, 5].map((x) => piece(`t${x}`, 'game-table', x, 3)));
    expect(standToLift(sofa, { x: 0, z: 5 })).toBeNull();
    expect(standToLift(sofa, { x: 0, z: -4 })).not.toBeNull();
  });
});

describe('🏬 where a fox stands to get a crate out of a rack, or into it', () => {
  const crateIn = (no: number, rack: FurnitureItem): FurnitureItem => {
    const { rot, ...pos } = bayPlace({ ...rack.pos, rot: rack.rot }, no);
    return { ...piece(`crate-${no}`, 'cargo-crate', 0, 0, rot), pos, bay: bayOf(rack.id, no) };
  };

  it('is before the bay, on whichever side of the rack is nearer, and further back by as much as a crate needs to come out', () => {
    for (const rot of ROTS) {
      const rack = piece('rack', 'cargo-rack', 0, 0, rot);
      furnish(rack);
      for (const no of [0, 1, 2, 3]) {
        const crate = crateIn(no, rack);
        const sides = [ahead({ x: 0, z: 0 }, (rot * Math.PI) / 2, 4), ahead({ x: 0, z: 0 }, (rot * Math.PI) / 2, -4)].map((from) => {
          const at = standToLift(crate, from)!;
          const { bay: _, ...onFloor } = crate;
          // The same place as on the floor, but for that.
          const near = ahead(at, at.faceAngle, 1);
          const down = underLoad({ ...ahead(near, at.faceAngle, HANDLE), a: at.jack.a }, 'cargo-crate', at.turn);
          expect([apart(down, onFloor.pos) < 1e-6, down.rot, apart(at.jack, ahead(at, at.faceAngle, HANDLE)) < 1e-6]).toEqual([true, rot, true]);
          expect(apart(at, from)).toBeLessThan(2.5);
          return Math.round(at.faceAngle / (Math.PI / 2)) % 4;
        });
        expect(sides).toEqual([(rot + 2) % 4, rot]);
      }
    }
  });

  it('is never at an end of the rack, and nowhere if something stands before it and behind it', () => {
    const rack = piece('rack', 'cargo-rack', 0, 0);
    furnish(rack);
    // (Right beside its end.)
    const crate = crateIn(0, rack);
    expect(Math.abs(standToLift(crate, { x: 3, z: 0 })!.x - crate.pos.x)).toBeLessThan(1e-6);
    // A fox alone would still have room before this, and a crate on the floor there could be lifted.
    const [before, after] = [-2.4, 2.4].map((z) => piece(`table${z}`, 'game-table', 0.5, z));
    furnish(rack, before);
    expect(standToLift(crate, { x: 0.5, z: -4 })!.z).toBeGreaterThan(2);
    furnish(rack, before, after);
    expect(standToLift(crate, { x: 0.5, z: -4 })).toBeNull();
    // The crate goes over the floor right before the bay: nothing stands there either.
    furnish(rack);
    expect(standToLift(crate, { x: 0.5, z: -4 })!.z).toBeLessThan(-2);
    OBSTACLES.push({ x0: 0.3, x1: 0.7, z0: -1.2, z1: -0.8 });
    expect(standToLift(crate, { x: 0.5, z: -4 })!.z).toBeGreaterThan(2);
  });
});

describe('🗄️ where a fox stands to get a machine out of its rack, or into it', () => {
  it('is before the rack, never behind it, and with the machine turned as the rack is', () => {
    for (const rot of ROTS) {
      const rack = piece('rack', 'machine-rack', 0, 0, rot);
      furnish(rack);
      for (const [kind, no] of [['fuel-cell', 2], ['scrubber-full', 0], ['scrubber-small', 3]] as const) {
        const machine: FurnitureItem = { ...piece('m', kind, 0, 0, rot), bay: bayOf('rack', no) };
        for (const side of [4, -4]) {
          const at = standToLift(machine, ahead({ x: 0, z: 0 }, (rot * Math.PI) / 2, side))!;
          expect([kind, rot, side, Math.round(at.faceAngle / (Math.PI / 2)) % 4]).toEqual([kind, rot, side, rot]);
        }
      }
    }
    // With something right before it there is no way to, however much room is behind it.
    const rack = piece('rack', 'machine-rack', 0, 0);
    furnish(rack, piece('table', 'game-table', 0, -1.6));
    expect(standToLift({ ...piece('m', 'fuel-cell', 0, 0), bay: 'rack:0' }, { x: 0, z: 4 })).toBeNull();
  });
});

describe('a jack that stands in the room', () => {
  it('is where it was let go, to the quarter turn', () => {
    for (const rot of ROTS) {
      const jack = standingJack({ pos: { x: 1.5, z: -2 }, rot });
      const down = underJack(jack);
      expect([apart(down, { x: 1.5, z: -2 }) < 1e-6, down.rot]).toEqual([true, rot]);
      expect(underJack({ ...jack, a: jack.a + 0.6 }).rot).toBe(rot);
      expect(underJack({ ...jack, a: jack.a - 0.6 }).rot).toBe(rot);
    }
  });

  it('is taken by the handle, or from where a fox gets to it', () => {
    const jack = piece('jack', 'pallet-jack', 0.5, 0.5, 1);
    furnish(jack);
    const at = standAtJack(jack, { x: -4, z: -4 })!;
    expect(at.jack).toEqual(standingJack(jack));
    expect(apart(at, ahead(at.jack, at.jack.a + Math.PI, HANDLE))).toBeCloseTo(0, 6);
    expect(at.faceAngle).toBeCloseTo(Math.PI / 2, 6);
    // Its handle against a wall of machines.
    furnish(jack, piece('table', 'game-table', -2, 0.5));
    const other = standAtJack(jack, { x: 4, z: 4 })!;
    expect(other.jack).toEqual(standingJack(jack));
    expect(farFrom(other, pieceBox(jack))).toBeLessThan(1);
    expect([playerFitsAt(other.x, other.z), apart(other, at) > 0.5]).toEqual([true, true]);
  });

  it('is out of reach where furniture leaves no way to it', () => {
    const jack = piece('jack', 'pallet-jack', 0.5, 5.2, 1);
    furnish(jack, ...[-5, -3, -1, 1, 3, 5].map((x) => piece(`t${x}`, 'game-table', x, 3)));
    expect(standAtJack(jack, { x: 0, z: -4 })).toBeNull();
  });
});

describe('a jack that a fox gets out of nowhere', () => {
  it('is behind it, or where there is room for it', () => {
    const quarter = (fox: { x: number; z: number }, facing: number): number => {
      const { a } = besideFox(fox, facing);
      return (Math.round(wrap(a - facing) / (Math.PI / 2)) + 4) % 4;
    };
    expect(besideFox({ x: 0, z: 0 }, 0.3)).toEqual(behind({ x: 0, z: 0 }, 0.3));
    // With its back to a wall; and in a corner, looking into the room.
    expect([quarter({ x: 0, z: -5 }, 0), quarter({ x: 5.4, z: -5 }, 0)].map((q) => q === 2)).toEqual([false, false]);
    // (There is room for its wheels behind it here, but none for its forks.)
    expect(quarter({ x: 0, z: -4.2 }, 0)).not.toBe(2);
    for (const fox of [{ x: 0, z: -5 }, { x: 5.4, z: -5 }, { x: -5.4, z: 5 }]) {
      const jack = besideFox(fox, fox.z < 0 ? 0 : Math.PI);
      for (const far of [0, 0.5, 1]) { const at = ahead(jack, jack.a, far); expect([fox, playerFitsAt(at.x, at.z)]).toEqual([fox, true]); }
    }
  });

  it('is behind it all the same where there is no room anywhere', () => {
    furnish(...[[-1.6, 0], [1.6, 0], [0, 1.8], [0, -1.8]].map(([x, z], i) => piece(`t${i}`, 'game-table', x, z)));
    expect(besideFox({ x: 0, z: 0 }, 0)).toEqual(behind({ x: 0, z: 0 }, 0));
  });
});
