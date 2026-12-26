/**
 * 🤝 On the floor at a mat that two players swap something on (swaps.ts): where it goes between
 * them, how each stands at their own end of it, and from where they see it then.
 *
 * Pinned by swapMatFloor.test.ts.
 */

import * as THREE from 'three';
import { boxAt, farFrom, pieceBox, smallThere, standBy } from './armsFloor';
import type { Spot } from './armsFloor';
import { roomHalfExtents } from './floorPlanDoc';
import { rotXZ } from './furniture';
import type { FurnitureItem, Rot } from './furniture';
import { canWalkTo } from './pathfinding';
import { findSeatAt } from './seats';
import { findSpawnSpot, floodOrigin, padTaken } from './spawnSpot';
import type { SpawnSpot } from './spawnSpot';
import { MAT, otherSide } from './swaps';
import type { Side } from './swaps';
import type { World } from './world';

/** So far from the end of it a fox stands, m… */
const OFF = 0.55;
/** …give or take this much, as the floor allows. */
const ABOUT = 0.55;
/** Two who are no further from each other than this meet halfway. Who is further off is asked to
 *  come all the way but this. */
const NEAR = 6;
const BEFORE = 1.4;

/** Where whoever has this side of a mat stands at it. */
export function endOf({ pos, rot }: Pick<FurnitureItem, 'pos' | 'rot'>, side: Side): Spot {
  const { x, z } = rotXZ(0, (side === 'a' ? -1 : 1) * (MAT.d / 2 + OFF), rot);
  return { x: pos.x + x, z: pos.z + z };
}

/** Where the player stands at a mat and which way they look, and from where they see it then. */
export interface MatView {
  front: Spot;
  faceAngle: number;
  eye: THREE.Vector3;
  anchor: THREE.Vector3;
}

/** So close to a wall one still sees something, m. */
const OFF_WALL = 0.2;
/** From so far behind the middle of the mat, and so high; and to the left of it by that much, as
 *  the panel is there. */
const EYE = { back: 3.1, high: 2.2, left: 0.6 } as const;
/** (So that whoever stands over there is seen, too.) */
const LOOKS_AT = { high: 0.8, left: 0.55 } as const;

/** The view of whoever comes from `from` and has this side: from their own end of it, or if
 *  something stands there, from wherever else they get to it. Null: there is no way to it. */
export function matView(mat: FurnitureItem, side: Side, from: Spot): MatView | null {
  const [box, end] = [pieceBox(mat), endOf(mat, side)];
  const stand = standBy(box, from, ({ x, z }) => Math.hypot(x - end.x, z - end.z) < ABOUT) ?? standBy(box, from, (at) => farFrom(at, box) > 0);
  if (!stand) return null;
  const { faceAngle, ...front } = stand;
  const [sin, cos] = [Math.sin(faceAngle), Math.cos(faceAngle)];
  const { halfX, halfZ } = roomHalfExtents();
  const within = (v: number, half: number): number => THREE.MathUtils.clamp(v, OFF_WALL - half, half - OFF_WALL);
  const see = (back: number, high: number, left: number): THREE.Vector3 =>
    new THREE.Vector3(within(mat.pos.x - sin * back + cos * left, halfX), high, within(mat.pos.z - cos * back - sin * left, halfZ));
  return { front, faceAngle, eye: see(EYE.back, EYE.high, EYE.left), anchor: see(0, LOOKS_AT.high, LOOKS_AT.left) };
}

/** Where the mat of the player and somebody who is over `there` goes: between the two, with the
 *  end of each toward them, and where both get to it. Null if there is no such place. Players may
 *  stand on it as it is laid out: nobody bumps into it. */
export function spotForMat(world: World, item: FurnitureItem, side: Side, there?: Spot): SpawnSpot | null {
  const player = world.getPlayer();
  const [from, way] = [player.getPosition(), player.getFacing()];
  const to = there ?? { x: from.x + Math.sin(way) * 2 * BEFORE, z: from.z + Math.cos(way) * 2 * BEFORE };
  const far = Math.hypot(to.x - from.x, to.z - from.z);
  const part = far > NEAR ? BEFORE / far : 0.5;
  const near = { x: from.x + (to.x - from.x) * part, z: from.z + (to.z - from.z) * part };
  /** How much the player's own end is toward them, turned like this. */
  const toward = (rot: Rot): number => {
    const end = endOf({ pos: { x: 0, z: 0 }, rot }, side);
    return end.x * (from.x - to.x) + end.z * (from.z - to.z);
  };
  const turns = ([0, 1, 2, 3] as Rot[]).sort((a, b) => toward(b) - toward(a));
  const origin = floodOrigin(player);
  for (const within of [NEAR / 2, Infinity]) {
    for (const rot of turns) {
      const fits = (at: Spot): boolean => {
        const box = boxAt(item.kind, at, rot);
        // (Nor does it go into a wall like this: foxes keep half a metre from those.)
        return !smallThere(box) && !padTaken(box) && (['a', 'b'] as const).every((one) => canWalkTo(origin, endOf({ pos: at, rot }, one)));
      };
      const spot = findSpawnSpot(world, { ...item, rot }, [{ margin: 0, within }], { near, ok: fits });
      if (!spot) continue;
      // The player gets to both ends of whatever it finds. So if the other doesn't get to their
      // own here, from in front of the seat that they may be on, they don't anywhere.
      const start = there && (findSeatAt(there.x, there.z)?.front ?? there);
      return !start || canWalkTo(start, endOf({ pos: spot, rot }, otherSide(side))) ? { ...spot, rot } : null;
    }
  }
  return null;
}
