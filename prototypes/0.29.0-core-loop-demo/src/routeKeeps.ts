/**
 * 🚏 Why the route of this ship keeps a piece of its furniture aboard (routeParts.ts): asked
 * before somebody takes it out of the room, in edit mode or with a pallet jack (armsHere.ts).
 * And which one that a jack brings can't come aboard now.
 *
 * Pinned by routeKeeps.test.ts.
 */

import { readHullTanks } from './exteriorDoc';
import { FURNITURE } from './furniture';
import type { FurnitureKind } from './furniture';
import { isRouteRunning } from './pilotRoute';
import { TANKS_LOCK_REFUSAL, keptPartRefusal, keptRoutePartTaken, tanksLockedByRoute } from './routeParts';
import { readShipRoute, routeRulesFlightNow } from './shipRoute';

/** What this says, or no where it can't be told. */
function told(what: () => boolean): boolean {
  try {
    return what();
  } catch {
    return false;
  }
}

/** Why it stays aboard, with all that is mounted on it (`going`: it and that), or null. */
export function routeKeeps(itemId: string, going: ReadonlySet<string> = new Set([itemId])): string | null {
  // Every game keeps the same one of each (routeKeptParts), so two people
  // removing parts at once never take the last.
  const kept = keptRoutePartTaken(itemId, FURNITURE, going, told(() => isRouteRunning(readShipRoute())));
  if (kept) return keptPartRefusal(kept, readHullTanks());
  // ⛽ …and while the timetable flies the ship, no tank comes off at all.
  return tanksLockedByRoute(FURNITURE, FURNITURE.filter((i) => !going.has(i.id)), told(routeRulesFlightNow)) ? TANKS_LOCK_REFUSAL : null;
}

/** ⛽ Can none of these come aboard now? While the timetable flies the ship no tank is fitted,
 *  either. */
export function routeBars(kind: FurnitureKind): boolean {
  return tanksLockedByRoute([], [{ id: '', kind, pos: { x: 0, z: 0 }, rot: 0, movable: true }], told(routeRulesFlightNow));
}
