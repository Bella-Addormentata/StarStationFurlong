/**
 * ✋ Where on the floor a piece is picked up and set down (arms.ts): the box that a frame is
 * drawn round, where a fox stands to pick it up, and where it goes that the fox sets down.
 *
 * Pinned by armsFloor.test.ts.
 */

import { isLight } from './arms';
import { FURNITURE, FURNITURE_DEFS, boxOf, footprintAabb } from './furniture';
import type { Box, FurnitureItem, FurnitureKind, Rot } from './furniture';
import { PLAYER_R, playerFitsAt, resolveObstacles } from './obstacles';
import { CELL_SIZE, canWalkTo, colToWorld, rowToWorld, walkCanEndAt, worldToCol, worldToRow } from './pathfinding';

export interface Spot {
  x: number;
  z: number;
}

/** Half of what a piece takes up that nobody bumps into: flowers, a lamp, a ball. */
export const SLIM = 0.35;
/** So far a fox reaches over to the edge of a piece, m, and so close it goes at least. */
const REACH = 0.95;
const CLOSE = 0.3;

export const around = ({ x, z }: Spot, half: number): Box => ({ x0: x - half, x1: x + half, z0: z - half, z1: z + half });

/** The floor under a piece that stands there, or would. */
export function boxAt(kind: FurnitureKind, at: Spot, rot: Rot): Box {
  const { covers } = FURNITURE_DEFS[kind];
  return footprintAabb(kind, at, rot) ?? (covers ? boxOf(covers, at, rot) : around(at, SLIM));
}

/** The floor under this one: right where it is seen, which isn't where foxes bump into it
 *  for a lamp table of the first room (furniture.ts footprintOverride). */
export const pieceBox = ({ kind, pos, rot }: FurnitureItem): Box => boxAt(kind, pos, rot);

const overlap = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

/** Is something small on this part of the floor: flowers, a lamp, a ball, 🎁 a sack, ✈️ a paper plane, 🤝 or a mat
 *  with something to swap on it? Most of them nobody bumps into. */
export const smallThere = (box: Box): boolean =>
  FURNITURE.some((item) => (isLight(item.kind) || item.kind === 'gift-sack' || item.kind === 'paper-plane' || item.kind === 'swap-mat') && overlap(box, pieceBox(item)));

export const inBox = ({ x, z }: Spot, { x0, x1, z0, z1 }: Box, more = 0): boolean => x > x0 - more && x < x1 + more && z > z0 - more && z < z1 + more;

/** Is this box in the way of who has to stand right there? (It takes a hand more than they are
 *  wide to get to the very spot.) */
export const standsIn = (box: Box, at: Spot): boolean => inBox(at, box, PLAYER_R + 0.06);

/** How far a spot is from the nearest edge of a box, 0 within it. */
export const farFrom = ({ x, z }: Spot, { x0, x1, z0, z1 }: Box): number => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

/** Where a fox that is at `from` stands to pick up what is in this box, and which way it
 *  looks then: right where it is if it reaches it from there and isn't sitting on something,
 *  or else the spot by it with the shortest way. Null when furniture leaves none, or none that
 *  is `good`. */
export function standBy(box: Box, from: Spot, good: (at: Spot) => boolean = () => true): (Spot & { faceAngle: number }) | null {
  const middle = { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2 };
  const facing = (at: Spot) => ({ ...at, faceAngle: Math.atan2(middle.x - at.x, middle.z - at.z) });
  if (farFrom(from, box) <= REACH && playerFitsAt(from.x, from.z) && good(from)) return facing({ x: from.x, z: from.z });
  const spots: Array<Spot & { way: number }> = [];
  const steps = Math.ceil(REACH / CELL_SIZE);
  for (let row = worldToRow(box.z0) - steps; row <= worldToRow(box.z1) + steps; row++) {
    for (let col = worldToCol(box.x0) - steps; col <= worldToCol(box.x1) + steps; col++) {
      const [x, z] = [colToWorld(col), rowToWorld(row)];
      if (!walkCanEndAt(x, z)) continue;
      // (As close to the middle of that cell as the furniture around it lets a fox stand.)
      const at = resolveObstacles(x, z);
      const far = farFrom(at, box);
      if (far < CLOSE || far > REACH || !good(at)) continue;
      spots.push({ ...at, way: Math.hypot(at.x - from.x, at.z - from.z) + far });
    }
  }
  spots.sort((a, b) => a.way - b.way);
  const best = spots.find((at) => canWalkTo(from, at));
  return best ? facing({ x: best.x, z: best.z }) : null;
}

/** The middle of a piece that is set down right before a fox: a hand between the two. */
export function spotBefore(from: Spot, facing: number, kind: FurnitureKind, rot: Rot): Spot {
  const { x0, x1, z0, z1 } = boxAt(kind, { x: 0, z: 0 }, rot);
  const [dx, dz] = [Math.sin(facing), Math.cos(facing)];
  const far = 0.5 + (Math.abs(dx) * (x1 - x0) + Math.abs(dz) * (z1 - z0)) / 2;
  return { x: from.x + dx * far, z: from.z + dz * far };
}

/** How a piece stands on the floor that is turned like this in the arms of a fox that looks
 *  this way. */
export const rotOnFloor = (facing: number, turn: Rot): Rot => ((((Math.round(facing / (Math.PI / 2)) + turn) % 4) + 4) % 4) as Rot;
