// armsFloor.ts tests: the floor under a piece, where a fox stands to pick it up, and where it
// goes that the fox sets down.

import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { SLIM, boxAt, farFrom, inBox, pieceBox, rotOnFloor, spotBefore, standBy } from './armsFloor';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { PLAYER_R, rebuildObstacles } from './obstacles';
import { canWalkTo, rebakeWalkableGrid, walkCanEndAt } from './pathfinding';
import { rebuildSeats } from './seats';

const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });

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

describe('the floor under a piece', () => {
  it('is what it takes up, or a little around what nobody bumps into', () => {
    expect(pieceBox(piece('a', 'armchair-left', 2, 3))).toEqual({ x0: 1.5, x1: 2.5, z0: 2.5, z1: 3.5 });
    expect(pieceBox(piece('a', 'rose-bouquet', 2, 3))).toEqual({ x0: 2 - SLIM, x1: 2 + SLIM, z0: 3 - SLIM, z1: 3 + SLIM });
    const [long, turned] = [boxAt('sofa-back', { x: 0, z: 0 }, 0), boxAt('sofa-back', { x: 0, z: 0 }, 1)];
    expect([long.x1 - long.x0, long.z1 - long.z0]).toEqual([turned.z1 - turned.z0, turned.x1 - turned.x0]);
    expect(long.x1 - long.x0).toBeGreaterThan(long.z1 - long.z0);
  });

  it('is where it is seen, also where foxes bump into it somewhere else', () => {
    const lamp = { ...piece('a', 'lamp-table', 4.5, 3.5), footprintOverride: { x0: 4, z0: 4, x1: 5, z1: 5 } };
    expect(pieceBox(lamp)).toEqual({ x0: 4, x1: 5, z0: 3, z1: 4 });
    // 🤝 A mat that something lies on to be swapped is as big as it is, though nobody bumps into it.
    expect([0, 1, 2, 3].map((rot) => pieceBox(piece('mat-a', 'swap-mat', 2, 3, rot as Rot)))).toEqual([0, 1, 2, 3].map((rot) => {
      const [w, d] = rot % 2 === 0 ? [0.5, 0.85] : [0.85, 0.5];
      return { x0: 2 - w, x1: 2 + w, z0: 3 - d, z1: 3 + d };
    }));
  });

  it('has a spot in it, or so far from its edge', () => {
    const box = { x0: 0, x1: 2, z0: 0, z1: 1 };
    expect([{ x: 1, z: 0.5 }, { x: 2.05, z: 0.5 }, { x: 1, z: -0.05 }, { x: 0, z: 0.5 }].map((at) => [inBox(at, box), inBox(at, box, 0.06)])).toEqual([[true, true], [false, true], [false, true], [false, true]]);
    expect([{ x: 1, z: 0.5 }, { x: 5, z: 0.5 }, { x: 1, z: -2 }, { x: -3, z: 5 }].map((at) => farFrom(at, box))).toEqual([0, 3, 2, 5]);
  });
});

describe('where a fox stands to pick something up', () => {
  const chair = piece('chair', 'armchair-left', 0, 0);

  it('is right where it is, if it reaches it from there', () => {
    furnish(chair);
    const at = { x: 1.3, z: 0.2 };
    const stand = standBy(pieceBox(chair), at)!;
    expect(stand).toEqual({ ...at, faceAngle: Math.atan2(-1.3, -0.2) });
  });

  it('is else by it, where it can walk to, on the near side, and looking at it', () => {
    furnish(chair);
    for (const from of [{ x: 4, z: 0 }, { x: -4, z: 1 }, { x: 0.3, z: 5 }, { x: -3, z: -4 }]) {
      const stand = standBy(pieceBox(chair), from)!;
      const far = farFrom(stand, pieceBox(chair));
      expect(far).toBeGreaterThan(PLAYER_R - 0.001);
      expect(far).toBeLessThan(0.96);
      expect([walkCanEndAt(stand.x, stand.z), canWalkTo(from, stand)]).toEqual([true, true]);
      // The straight way there never leads round the piece.
      expect(stand.x * from.x + stand.z * from.z).toBeGreaterThan(0);
      expect(Math.sin(stand.faceAngle) * -stand.x + Math.cos(stand.faceAngle) * -stand.z).toBeCloseTo(Math.hypot(stand.x, stand.z), 6);
    }
  });

  it('is not in the chair that the fox sits in', () => {
    const lamp = piece('lamp', 'lamp-table', 1.2, 0);
    furnish(chair, lamp);
    const stand = standBy(pieceBox(lamp), { x: 0, z: 0 })!;
    expect(farFrom(stand, pieceBox(chair))).toBeGreaterThan(PLAYER_R - 0.001);
    expect(farFrom(stand, pieceBox(lamp))).toBeLessThan(0.96);
  });

  it('is a hand away from what nobody bumps into, wherever the fox comes from', () => {
    for (let way = 0; way < 16; way++) {
      const from = { x: 4 * Math.sin((way * Math.PI) / 8), z: 4 * Math.cos((way * Math.PI) / 8) };
      const flowers = piece('flowers', 'rose-bouquet', 0.13, -0.21);
      furnish(flowers);
      const far = farFrom(standBy(pieceBox(flowers), from)!, pieceBox(flowers));
      expect(far).toBeGreaterThanOrEqual(0.3);
      expect(far).toBeLessThan(0.96);
    }
  });

  it('is where it can walk to, though a spot that it can\'t get to is nearer', () => {
    // The bit of floor between the lamp and three sofas is shut off.
    const lamp = piece('lamp', 'lamp-table', 0, 0);
    furnish(lamp, piece('w1', 'sofa-back', 2.5, 0, 1), piece('w2', 'sofa-back', 1, 1.2), piece('w3', 'sofa-back', 1, -1.2));
    const [from, within] = [{ x: 4, z: 0 }, { x: 1.1, z: 0 }];
    expect([walkCanEndAt(within.x, within.z), canWalkTo(from, within)]).toEqual([true, false]);
    expect(standBy(pieceBox(lamp), from)!.x).toBeLessThan(-0.5);
  });

  it('is on a side that furniture leaves free, or nowhere', () => {
    const walls = [piece('w1', 'sofa-back', 0, 1.1), piece('w2', 'sofa-back', 0, -1.1), piece('w3', 'sofa-back', 1.1, 0, 1), piece('w4', 'sofa-back', -1.1, 0, 1)];
    furnish(chair, ...walls.slice(0, 3));
    expect(standBy(pieceBox(chair), { x: 4, z: 0 })!.x).toBeLessThan(-0.5);
    furnish(chair, ...walls);
    expect(standBy(pieceBox(chair), { x: 4, z: 0 })).toBeNull();
  });

  it('is only where it is good for what it does there, if that says so', () => {
    furnish(chair);
    const near = { x: 1.3, z: 0.2 };
    expect(standBy(pieceBox(chair), near)).toMatchObject(near);
    const left = standBy(pieceBox(chair), near, ({ x }) => x < -0.5)!;
    expect([left.x < -0.5, canWalkTo(near, left), standBy(pieceBox(chair), near, () => false)]).toEqual([true, true, null]);
  });
});

describe('where a piece goes that is set down', () => {
  it('is right before the fox, whichever way that looks, with a little room between them', () => {
    const at = { x: 1, z: -2 };
    for (let way = 0; way < 8; way++) {
      const facing = (way * Math.PI) / 4;
      for (const kind of ['armchair-left', 'rose-bouquet', 'sofa-back'] as const) {
        for (const rot of [0, 1] as const) {
          const spot = spotBefore(at, facing, kind, rot);
          expect(Math.atan2(spot.x - at.x, spot.z - at.z)).toBeCloseTo(Math.atan2(Math.sin(facing), Math.cos(facing)), 6);
          expect(farFrom(at, boxAt(kind, spot, rot))).toBeGreaterThan(PLAYER_R);
          expect(farFrom(at, boxAt(kind, spot, rot))).toBeLessThan(1.1);
        }
      }
    }
  });

  it('stands there as it is turned in the arms', () => {
    const quarter = Math.PI / 2;
    expect([0, quarter, Math.PI, -quarter, -Math.PI].map((facing) => rotOnFloor(facing, 0))).toEqual([0, 1, 2, 3, 2]);
    expect([0, 1, 2, 3].map((turn) => rotOnFloor(quarter, turn as Rot))).toEqual([1, 2, 3, 0]);
    // Half way between two of them, it is one of the two.
    expect([0, 1]).toContain(rotOnFloor(Math.PI / 4, 0));
  });
});
