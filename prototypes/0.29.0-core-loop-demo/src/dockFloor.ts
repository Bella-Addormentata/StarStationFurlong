/**
 * 🔌 The floor that the robots at a charging dock may line up on (dockLine.ts):
 * clear of furniture, of the way through a door, and of the spots that players
 * stand on at a machine or sit down from.
 */

import { DEVICES } from './devices';
import type { LineFloor } from './dockLine';
import { currentDoorOpenings } from './editMode';
import { insideRoomWalk } from './floorPlanDoc';
import { ROBOT_RADIUS, insideObstacle, robotFits } from './pathfinding';
import { boxesOverlap, doorOpeningAabb } from './roomFit';
import { SEATS } from './seats';

/** A player's spot is kept free by this much, m. */
const SPOT_CLEAR = 0.7;

export function dockFloor(): LineFloor {
  const doors = currentDoorOpenings().map(({ wall, lateral }) => doorOpeningAabb(wall, lateral));
  const spots = [...DEVICES.filter(({ kind }) => kind !== 'robotDock'), ...SEATS].map(({ front }) => front);
  return {
    stand: (x, z) => robotFits(x, z)
      && !doors.some((door) => boxesOverlap(door, { x0: x - ROBOT_RADIUS, x1: x + ROBOT_RADIUS, z0: z - ROBOT_RADIUS, z1: z + ROBOT_RADIUS }))
      && !spots.some((spot) => Math.hypot(spot.x - x, spot.z - z) < SPOT_CLEAR),
    walk: (x, z) => insideRoomWalk(x, z) && !insideObstacle(x, z),
  };
}
