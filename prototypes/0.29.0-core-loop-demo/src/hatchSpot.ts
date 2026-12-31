/**
 * 🚪 Where an AIRLOCK HATCH (hatchBuild.ts) is on the outside of its module.
 *
 * On an end of the hull it is in the middle of the docking ring there, wherever it hangs in the room, unless a door has that ring.
 * Pinned by airlockHere.test.ts.
 */

import { doorsOfRoom } from './doorLayoutDoc';
import { roomHalfExtents } from './floorPlanDoc';
import { FURNITURE, wallOfMountRot, type Box, type FurnitureItem } from './furniture';
import { DOOR_AT, OUT_THERE } from './hatchBuild';
import { WALL_ROT, type WallSide } from './hull';
import { narrowAxisFor } from './hullSection';

/** The plate in a docking ring is this much further in than the wall, and its middle this much higher than that of a hatch, m. */
const [RING_IN, RING_UP] = [0.355, 0.7];
/** On any other wall it is just out of its plates. */
const OFF_PLATES = 0.012;

export interface HatchSpot {
  side: WallSide;
  x: number;
  y: number;
  z: number;
  /** Turned about y, from a frame that has the hull at z = 0 and looks along +z. */
  rotY: number;
}

export function hatchSpot({ pos, rot }: Pick<FurnitureItem, 'pos' | 'rot'>): HatchSpot {
  const side = wallOfMountRot(rot);
  const { halfX, halfZ } = roomHalfExtents();
  const rotY = WALL_ROT[side] * (Math.PI / 2);
  const isEnd = (narrowAxisFor(halfX, halfZ) === 'x') === (side[0] === 'y');
  const inRing = isEnd && ![...doorsOfRoom().values()].some(({ wall }) => wall === side);
  const out = inRing ? -RING_IN : OFF_PLATES;
  // From outside, its left is its right: so it is set over by as much as the door is off its middle, twice, for that to be one door.
  const along = (at: number, way: number): number => (inRing ? 0 : at - way * 2 * DOOR_AT[0]);
  const y = inRing ? RING_UP : 0;
  return side === 'y+' || side === 'y-'
    ? { side, x: along(pos.x, Math.cos(rotY)), y, z: (halfZ + out) * (side === 'y+' ? 1 : -1), rotY }
    : { side, x: (halfX + out) * (side === 'x+' ? 1 : -1), y, z: along(pos.z, -Math.sin(rotY)), rotY };
}

export const hatches = (): FurnitureItem[] => FURNITURE.filter(({ kind }) => kind === 'airlock-hatch');

/** The room that they take up on the hull: the reels are far out at their left. */
export const hatchBoxes = (): Box[] => hatches().map((item) => {
  const { side, x, z } = hatchSpot(item);
  const [w, d] = side[0] === 'y' ? [OUT_THERE, 0.5] : [0.5, OUT_THERE];
  return { x0: x - w, x1: x + w, z0: z - d, z1: z + d };
});
