/**
 * 📐 What fits where in a room of a given size: doors on their walls, pieces on
 * the floor, panels and windows, and all of them beside a cupola's glass. The
 * room editor asks for the room as it is (editMode.ts), a change of the
 * module's length for the room as it would be (moduleLength.ts).
 *
 * Pure: no DOM, no docs.
 */

import {
  boxClearOfCupolaCorners, boxInCupolaTaper, cupolaCornerClearance, cupolaSideWallRun, type CupolaPlan,
} from './cupola';
import { DOOR_OPENING_WIDTH, DOOR_POST_WIDTH } from './doorLayout';
import type { DoorWall } from './doorLayoutDoc';
import { roomHalfExtents } from './floorPlanDoc';
import { isWallMounted, wallMountBox, type Box, type FurnitureKind, type Rot } from './furniture';
import { PLAYER_R } from './obstacles';
import type { WindowLayoutRecord } from './windowLayoutDoc';

type Spot = { x: number; z: number };

/** Two boxes on the floor share more than an edge. */
export const boxesOverlap = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

/** How near a box a player can stand: their radius and the last bit of a walk
 *  up to a spot. */
const STAND_REACH = PLAYER_R + 0.06;

/** Does this box keep a player from standing at `spot`? */
export function blocksStand(box: Box, spot: Spot): boolean {
  return spot.x > box.x0 - STAND_REACH && spot.x < box.x1 + STAND_REACH
    && spot.z > box.z0 - STAND_REACH && spot.z < box.z1 + STAND_REACH;
}

/**
 * The door OPENING footprint as a world-space AABB — the opening's span along
 * the wall at the wall coordinate (±half), with a band INTO the room.
 *
 * 🚪 #91: the width is now the REAL opening (DOOR_OPENING_WIDTH), not the
 * aspirational 2/1 this used to assume while the built frame was 2.4/1.4 wide —
 * geometry and collision model finally agree. Depth stays shallow: this box
 * asks "is the DOORWAY itself clear". Whether the door can be REACHED is a
 * separate, tighter question (blocksStand at its front).
 */
export function doorOpeningAabb(wall: DoorWall, lateral: number, { halfX, halfZ } = roomHalfExtents()): Box {
  const w = DOOR_OPENING_WIDTH;
  const DEPTH = 1.0; // shallow band into the room from the wall line
  switch (wall) {
    case 'y-': // wall at z = -halfZ; band runs +z into the room
      return { x0: lateral - w / 2, x1: lateral + w / 2, z0: -halfZ, z1: -halfZ + DEPTH };
    case 'y+': // wall at z = +halfZ; band runs -z into the room
      return { x0: lateral - w / 2, x1: lateral + w / 2, z0: halfZ - DEPTH, z1: halfZ };
    case 'x-': // wall at x = -halfX; band runs +x into the room
      return { x0: -halfX, x1: -halfX + DEPTH, z0: lateral - w / 2, z1: lateral + w / 2 };
    case 'x+': // wall at x = +halfX; band runs -x into the room
      return { x0: halfX - DEPTH, x1: halfX, z0: lateral - w / 2, z1: lateral + w / 2 };
  }
}

// ── 🔭 Beside a cupola (cupola.ts) ───────────────────────────────────────────

/** An EXTENT-LESS piece's origin keeps this far inside a cupola's cut
 *  corners — the same 1 m the placement box keeps it from the walls
 *  (floorPlanDoc.roomPlaceBounds). A footprint may stand flush against the
 *  glass, as it may against a wall (validatePlacement check 1). */
const CUPOLA_PLACE_CLEARANCE = 1.0;

/** Window end inset — octagonHull.WINDOW_INSET / windowLayout.WALL_INSET. */
const WINDOW_END_INSET = 0.05;

/** Doorway (opening + posts) kept this far short of where a side wall ends at
 *  the cupola — the same margin the door keeps from a window. */
const CUPOLA_DOOR_MARGIN = 0.4;

/** True when a piece stays out of the cupola. Wall panels must hang short
 *  of the taper. A footprint (`box`) may touch the cut line (flush against
 *  the glass, as against a wall) but not cross it; a generated feature's
 *  blocked area (`featureBoxes`: sea, river, pool — they meet the walls by
 *  design) only has to stay out of the cut-off corners; a piece with neither
 *  is tested at its origin. */
export function cupolaClearsItem(
  plan: CupolaPlan,
  kind: FurnitureKind,
  pos: Spot,
  rot: Rot,
  box: Box | null,
  featureBoxes: readonly Box[] = [],
): boolean {
  if (isWallMounted(kind)) {
    const mount = wallMountBox(kind, pos, rot);
    return !mount || !boxInCupolaTaper(plan, mount);
  }
  if (box) return boxClearOfCupolaCorners(plan, box, -1e-6);
  if (featureBoxes.length) return featureBoxes.every((b) => boxClearOfCupolaCorners(plan, b, 0));
  return cupolaCornerClearance(plan, pos.x, pos.z) >= CUPOLA_PLACE_CLEARANCE;
}

/** True when a door on `wall` at `lateral` leaves the cupola alone: always on
 *  the far end cap, and on a side wall only while its doorway stops short of
 *  the taper. (The cupola wall itself is refused before this.) */
export function doorClearOfCupola(plan: CupolaPlan, wall: DoorWall, lateral: number): boolean {
  const narrowAxis = plan.profile.narrowAxis;
  const sideWall = narrowAxis === 'x' ? wall === 'x-' || wall === 'x+' : wall === 'y-' || wall === 'y+';
  if (!sideWall) return true;
  const run = cupolaSideWallRun(plan);
  const half = DOOR_OPENING_WIDTH / 2 + DOOR_POST_WIDTH + CUPOLA_DOOR_MARGIN;
  return lateral - half >= run.lo - 1e-6 && lateral + half <= run.hi + 1e-6;
}

/** Does a window stay on the hull's strips, which run from `lo` to `hi`
 *  (cupolaStripRun)? With the end inset the hull and the editor keep
 *  (clampOpening, clampWindowAlong), so it is drawn where it is stored. */
export function windowInRun({ along, w }: Pick<WindowLayoutRecord, 'along' | 'w'>, [lo, hi]: readonly [number, number]): boolean {
  return along - w / 2 >= lo + WINDOW_END_INSET - 1e-6 && along + w / 2 <= hi - WINDOW_END_INSET + 1e-6;
}
