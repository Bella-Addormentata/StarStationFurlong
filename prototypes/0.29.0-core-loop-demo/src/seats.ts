/**
 * Seats — clickable sit targets DERIVED from the furniture registry
 * (SeatTemplates on each FurnitureDef; see furniture.ts).
 *
 * Every seat defines:
 *  - clickBox   : world-space XZ box; a floor click inside it selects the seat
 *  - front      : the walkable stand-point at the front of the seat (outside
 *                 the inflated collision AABBs, so A* + collision can reach it).
 *                 Computed: the template's preferred front offset is used
 *                 exactly when its grid cell is walkable, otherwise the
 *                 nearest walkable cell around the footprint is substituted
 *                 (generalises the hand-tuned front-sofa side approaches).
 *  - sit        : where the avatar's root rests while seated (inside the
 *                 furniture footprint — reached by a scripted slide that
 *                 bypasses collision)
 *  - faceAngle  : logical facing while seated — the avatar's BACK is toward
 *                 the backrest (atan2(nx, nz) convention: +z=0, +x=π/2,
 *                 -z=π, -x=-π/2)
 *
 * SEATS keeps its array identity: rebuildSeats() refills it in place, so it
 * stays in sync after obstacle/grid rebuilds (call order: rebuildObstacles →
 * rebakeWalkableGrid → rebuildSeats).
 */

import { FURNITURE, buildSeatList, hotTubBridgeLanding, isBridgeClick, islandHotTub } from './furniture';
import { GRID_SIZE, walkable, worldToCol, worldToRow } from './pathfinding';

export interface Seat {
  id: string;
  clickBox: { x0: number; z0: number; x1: number; z1: number };
  front: { x: number; z: number };
  /** 🌉 Optional scripted walk waypoints between `front` and the seat (the
   *  hot-tub footbridge): walked with the walk pose, y snapping to each
   *  point's deck height; reversed on stand-up. */
  path?: Array<{ x: number; y: number; z: number }>;
  sit: { x: number; z: number };
  faceAngle: number;
  /** 🛏️ Avatar-root height while on the seat (bunk mattress tops); 0 = floor. */
  sitY: number;
  /** 🛏️ true ⇒ occupant lies down (rig 'sleep' pose) instead of sitting. */
  lie: boolean;
  /** 🏊 true ⇒ occupant renders the 'swim' pose (pool water seat). */
  swim: boolean;
  /** 🏊‍♂️ true ⇒ high-dive launch pad (click pool water → parabolic dive). */
  dive: boolean;
  /** Enter regular first-person after the avatar finishes sitting. */
  firstPerson: boolean;
}

export const SEATS: Seat[] = [];

/** Re-derive SEATS from the furniture registry + current walkable grid. */
export function rebuildSeats(): void {
  SEATS.length = 0;
  SEATS.push(...buildSeatList(FURNITURE, (x, z) => {
    const row = worldToRow(z);
    const col = worldToCol(x);
    return row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE && walkable[row][col];
  }));
}

rebuildSeats();

/** Find the seat whose click box contains the world-space floor point.
 *
 *  Priority (NOT plain list order): the pool's swim clickBoxes blanket the
 *  entire water surface — including the hot-tub island and its footbridge —
 *  and the pool item precedes the hot tub in FURNITURE order, so a single
 *  first-hit pass would route every tub/bridge click into a wade-in swim.
 *  1. solid seats (chairs, loungers, bunks, the hot tub, the dive board)
 *  2. 🌉 the footbridge deck → the tub spot the bridge actually arrives at
 *  3. open-water swim seats
 */
export function findSeatAt(x: number, z: number): Seat | null {
  const inBox = (seat: Seat) => {
    const b = seat.clickBox;
    return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
  };
  for (const seat of SEATS) {
    if (!seat.swim && inBox(seat)) return seat;
  }
  if (isBridgeClick(FURNITURE, x, z)) {
    // Which of the tub's four spots? The one nearest where the bridge walk
    // ends. This used to be "greatest sit.z", which picked the single south
    // seat of the old east/west/north/south cross; #187's quadrant layout
    // puts TWO seats on the south side, so the rule is now the thing it
    // always meant — and it stays right whatever the seat list becomes.
    const landing = hotTubBridgeLanding(FURNITURE);
    const tub = islandHotTub(FURNITURE);
    if (landing && tub) {
      let best: Seat | null = null;
      let bestDist = Infinity;
      for (const seat of SEATS) {
        if (!seat.id.startsWith(`${tub.id}:`)) continue;
        const d =
          (seat.sit.x - landing.x) ** 2 + (seat.sit.z - landing.z) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = seat;
        }
      }
      if (best) return best;
    }
  }
  for (const seat of SEATS) {
    if (seat.swim && inBox(seat)) return seat;
  }
  return null;
}

/** How far past its floor boxes a seat's own body reaches: a sofa's back, a
 *  tub's rim, the rails of a bunk (metres). */
const SEAT_REACH = 0.3;

/**
 * 👁️ #328: the spot to take on a piece that was clicked at `p`, a point on
 * the piece itself (first person): the nearest, its height counted, so each
 * berth of a bunk answers for itself. Null for a piece with none, and for a
 * part of it that is not for sitting: a pool's deck round its loungers is
 * floor. The water and the dive board are left to their own clicks, read off
 * the floor and the tower.
 */
export function seatNearest(itemId: string, p: { x: number; y: number; z: number }): Seat | null {
  let best: Seat | null = null;
  let bestDist = Infinity;
  let onSeats = false;
  for (const seat of SEATS) {
    if (seat.swim || seat.dive || !seat.id.startsWith(`${itemId}:`)) continue;
    const b = seat.clickBox;
    if (
      p.x >= b.x0 - SEAT_REACH && p.x <= b.x1 + SEAT_REACH &&
      p.z >= b.z0 - SEAT_REACH && p.z <= b.z1 + SEAT_REACH
    ) onSeats = true;
    const d = Math.hypot(seat.sit.x - p.x, seat.sitY - p.y, seat.sit.z - p.z);
    if (d < bestDist) {
      bestDist = d;
      best = seat;
    }
  }
  return onSeats ? best : null;
}
