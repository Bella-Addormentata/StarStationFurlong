/**
 * 🖥️ The room's control panel and the furniture round it: where a panel can
 * hang so that a player can use it, and where one who comes in by a blocked
 * door is put. The room editor asks the first when something blocks the panel,
 * which then moves by itself (editMode.settleRoomPanels). It asks about rooms
 * as they would be, with a piece still in hand put down, so that part goes by
 * the boxes it is given and not by the walk grid.
 *
 * Pure: no DOM, no docs.
 */

import { FRONT_INSET as DOOR_FRONT_INSET } from './doorLayout';
import { insideRoomWalk, roomHalfExtents, roomWalkBounds } from './floorPlanDoc';
import { snapInteriorWall, type Box, type FurnitureKind, type Rot } from './furniture';
import { OBSTACLES, PLAYER_R, playerFitsAt } from './obstacles';
import { nearestStand, walkCanEndAt } from './pathfinding';

type Spot = { x: number; z: number };

/** How far off the floor somebody may be (a chair put down where they stand)
 *  and still be taken as standing at the edge of it. Less than out in a
 *  door's tube. */
const OFF_FLOOR = 1;

/** Lines are told apart to the millimetre. */
const LINE = 1000;

/** How far a body is held off a box here: a millimetre less than it is, so
 *  that a gap exactly as wide as the body has room for a line down it. */
const HELD_OFF = PLAYER_R - 1 / LINE;

/** The lines that cut an axis at every edge a player is held off by, and at
 *  every half metre, for a cupola's slanted corners. */
function cutLines(bound: number, edges: readonly number[]): number[] {
  const lines = [-bound, bound, ...edges];
  for (let at = -bound; at < bound; at += 0.5) lines.push(at);
  const kept = lines.filter((v) => Math.abs(v) <= bound).map((v) => Math.round(v * LINE) / LINE);
  return [...new Set(kept)].sort((a, b) => a - b);
}

/** 🧍 The floor a player can get to from where they stand, by the width of
 *  their body. */
export interface Floor {
  /** Can they go and stand right there? */
  has(spot: Spot): boolean;
  /** How much of it there is, in square metres of places to stand. A little
   *  more than that at a cupola's slanted corners. */
  area: number;
}

/**
 * 🧍 The floor a player standing at `from` can get to among `boxes`. Null when
 * `from` is not on the floor (in a door's tube, in a pool).
 *
 * The floor is cut along every line a player is held at, so furniture leaves
 * each patch all free or all taken, and no gap is missed or made up. Only a
 * cupola's slanted wall cuts through patches. A straight cut that leaves some
 * of a patch, or of the edge between two, leaves one of its corners.
 */
export function floorFrom(boxes: readonly Box[], from: Spot): Floor | null {
  const { boundX, boundZ } = roomWalkBounds();
  const held = boxes.map((b) => ({ x0: b.x0 - HELD_OFF, x1: b.x1 + HELD_OFF, z0: b.z0 - HELD_OFF, z1: b.z1 + HELD_OFF }));
  const xs = cutLines(boundX, held.flatMap((b) => [b.x0, b.x1]));
  const zs = cutLines(boundZ, held.flatMap((b) => [b.z0, b.z1]));
  const cols = xs.length - 1;
  const rows = zs.length - 1;
  /** 0 taken, 1 free, 2 free and got to. */
  const patch = new Uint8Array(cols * rows);
  const midX = (c: number) => (xs[c] + xs[c + 1]) / 2;
  const midZ = (r: number) => (zs[r] + zs[r + 1]) / 2;
  const corner = zs.map((z) => xs.map((x) => insideRoomWalk(x, z)));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      patch[r * cols + c] = corner[r][c] || corner[r][c + 1] || corner[r + 1][c] || corner[r + 1][c + 1] ? 1 : 0;
    }
  }
  for (const b of held) {
    const cFrom = xs.findIndex((_, c) => c < cols && midX(c) > b.x0);
    const rFrom = zs.findIndex((_, r) => r < rows && midZ(r) > b.z0);
    if (cFrom < 0 || rFrom < 0) continue;
    for (let r = rFrom; r < rows && midZ(r) < b.z1; r++) {
      for (let c = cFrom; c < cols && midX(c) < b.x1; c++) patch[r * cols + c] = 0;
    }
  }

  let start = -1;
  let nearest = OFF_FLOOR;
  const off = (v: number, lo: number, hi: number) => Math.max(lo - v, 0, v - hi);
  for (let i = 0; i < patch.length; i++) {
    if (!patch[i]) continue;
    const c = i % cols;
    const r = (i - c) / cols;
    const d = Math.hypot(off(from.x, xs[c], xs[c + 1]), off(from.z, zs[r], zs[r + 1]));
    if (d < nearest) [start, nearest] = [i, d];
  }
  if (start < 0) return null;

  const open = [start];
  let area = 0;
  patch[start] = 2;
  while (open.length) {
    const i = open.pop()!;
    const c = i % cols;
    const r = (i - c) / cols;
    area += (xs[c + 1] - xs[c]) * (zs[r + 1] - zs[r]);
    const go = (next: number, edge: boolean) => {
      if (!edge || patch[next] !== 1) return;
      patch[next] = 2;
      open.push(next);
    };
    if (c > 0) go(i - 1, corner[r][c] || corner[r + 1][c]);
    if (c < cols - 1) go(i + 1, corner[r][c + 1] || corner[r + 1][c + 1]);
    go(i - cols, corner[r][c] || corner[r][c + 1]);
    go(i + cols, corner[r + 1][c] || corner[r + 1][c + 1]);
  }

  const EDGE = 1 / LINE;
  const has = (spot: Spot): boolean => {
    if (!insideRoomWalk(spot.x, spot.z) || !playerFitsAt(spot.x, spot.z, boxes)) return false;
    // On a line between patches the spot is on both sides of it.
    for (let r = 0; r < rows; r++) {
      if (off(spot.z, zs[r], zs[r + 1]) > EDGE) continue;
      for (let c = 0; c < cols; c++) {
        if (patch[r * cols + c] === 2 && off(spot.x, xs[c], xs[c + 1]) <= EDGE) return true;
      }
    }
    return false;
  };
  return { has, area };
}

/** Every place the room's walls have for a panel of this kind, on the same
 *  half-metre stops as one hung by hand. */
export function wallStops(kind: FurnitureKind): Array<{ x: number; z: number; rot: Rot }> {
  const { halfX, halfZ } = roomHalfExtents();
  const stops = new Map<string, { x: number; z: number; rot: Rot }>();
  const add = (x: number, z: number) => {
    const stop = snapInteriorWall(kind, x, z);
    if (stop) stops.set(`${stop.rot}:${stop.x}:${stop.z}`, stop);
  };
  for (let x = 0.5 - halfX; x < halfX; x += 0.5) for (const z of [-halfZ, halfZ]) add(x, z);
  for (let z = 0.5 - halfZ; z < halfZ; z += 0.5) for (const x of [-halfX, halfX]) add(x, z);
  return [...stops.values()];
}

/** Reaches across the largest room. */
const ANYWHERE = 45;

/** The spot in a doorway, half a metre inside the wall, that is kept clear of
 *  furniture (roomFit.doorOpeningAabb). */
export function doorwayOf({ front, through }: { front: Spot; through: Spot }): Spot {
  const out = { x: through.x - front.x, z: through.z - front.z };
  const step = (DOOR_FRONT_INSET - 0.5) / Math.hypot(out.x, out.z);
  return { x: front.x + out.x * step, z: front.z + out.z * step };
}

/** 🚪 Where a player who walks in by a door stops: at its front, or where
 *  furniture stands there, in the doorway. The walk in goes through whatever
 *  is in its way, so it must not end inside something. */
export function walkInEnd(door: { front: Spot; through: Spot }): Spot {
  return walkCanEndAt(door.front.x, door.front.z) ? door.front : doorwayOf(door);
}

/**
 * 🚪 Where to put a player who comes in by a door that furniture blocks: in
 * front of the room's control panel, or as near it as there is room, so that
 * the room can still be edited. In a room without one, in the middle. Null
 * where they can walk there from the door, or where it is the panel that is
 * shut in and the door that has more of the room.
 */
export function insideBlockedDoor(
  door: { front: Spot; through: Spot },
  panel: { front: Spot } | undefined,
): Spot | null {
  const { x, z } = panel?.front ?? { x: 0, z: 0 };
  const spot = nearestStand(x, z, ANYWHERE);
  if (!spot) return null;
  const fromDoor = floorFrom(OBSTACLES, doorwayOf(door));
  if (fromDoor && (fromDoor.has(spot) || fromDoor.area >= (floorFrom(OBSTACLES, spot)?.area ?? 0))) return null;
  return spot;
}
