/**
 * 🚏 The next trip with a passenger ferry from the player's station to another that it calls at,
 * for the travel plan that an invite opens (travelPlan.ts): where they get on and off, and when.
 *
 * Dorkmo (2026-12-26): "if there are passenger ferriers available we could show that on the plan".
 *
 * A ferry writes its whole route into the module of each stop (departuresDoc.ts), so either end of
 * the trip can tell. The times are its timetable's (pilotRoute.ts), as the departures boards have
 * them: on from the stay or the flight that it is on now, every later leg at the first launch
 * window after its wait. Only trips without a change of ferry.
 *
 * Pure. Pinned by ferryRide.test.ts.
 */

import { ferryDocksHere, type BoardDock } from './departuresBoard';
import type { DepartureFerry } from './departuresDoc';
import { arriveWith, isRouteRunning, legWindowAfter, routeCycleLength, routeFlightAt, stopAt, stopPairWindow, type LiveDockAt, type RouteWalkCache } from './pilotRoute';
import type { RouteBerth, RouteStop } from './shipRoute';

/** Which stops are at the player's station, and which at the one they go to. */
export interface RideEnds {
  isHere(stop: RouteStop): boolean;
  isThere(stop: RouteStop): boolean;
  /** Its docks in the room that the player is in, or none. */
  docks?: readonly BoardDock[];
}

/** Where one gets on or off. */
export interface RideStop {
  roomId: string;
  doorId: string;
  gate?: number;
  /** It takes any gate of that module which is free. */
  anyGate: boolean;
}

export interface FerryRide {
  shipRoomId: string;
  /** Its door at the gates. */
  shipPort: string;
  ferry: string;
  from: RideStop;
  to: RideStop;
  /** Null: nobody can tell, as it is held up. */
  leavesAt: number | null;
  arrivesAt: number | null;
  /** The player sees it docked at their end. */
  docked: boolean;
  /** …where it waits, past its time, for somebody to come aboard: the times are the ones it
   *  has if they do now. */
  waits: boolean;
  /** The stops on the way there. */
  via: number;
}

type Berthed = RouteStop & { berth: RouteBerth };
const rideStop = ({ berth }: Berthed, gate = berth.gate): RideStop =>
  ({ roomId: berth.roomId, doorId: berth.farDoor, ...(gate !== undefined ? { gate } : {}), anyGate: berth.anyGate });

/** Getting on at one stop, on the way to another. */
interface Boarded {
  stop: number;
  leavesAt: number | null;
  leg: number;
}

/**
 * The next trip on `ferry`, or null where it has none to offer: it doesn't run now, its route
 * ends, it takes no guests, or it doesn't call at both. Where it comes by here again before it
 * gets there, it is the later one, which is there at the same time.
 */
export function ferryRide(ferry: DepartureFerry, ends: RideEnds, now: number, cache?: RouteWalkCache): FerryRide | null {
  const { route, checkpoints, capacity } = ferry;
  if (!isRouteRunning(route) || ferry.guests === false) return null;
  const { port, at, held } = ferryDocksHere(ends.docks ?? [], route.shipPort);
  const liveDock: LiveDockAt = Object.assign((stop: RouteStop) => (at !== null && ends.isHere(stop) ? at : null), { held });
  const f = routeFlightAt(route, checkpoints, liveDock, now, capacity, cache);
  if (!f || f.paused || f.stopping || f.ended !== null) return null;
  const calls = (isAt: (stop: RouteStop) => boolean) => (i: number): boolean => !f.goneStops.includes(i) && route.stops[i].berth !== undefined && isAt(route.stops[i]);
  // ⛏️ (A stop without a gate, among the rocks, is no place to get on or off.)
  const [isHere, isThere] = [calls(ends.isHere), calls(ends.isThere)];
  const ride = (on: Boarded, to: number, leg: number, arrivesAt: number | null, more: Partial<FerryRide> = {}): FerryRide => ({
    shipRoomId: ferry.shipRoomId,
    shipPort: route.shipPort,
    ferry: ferry.name,
    from: rideStop(route.stops[on.stop] as Berthed),
    to: rideStop(route.stops[to] as Berthed),
    leavesAt: arrivesAt === null ? null : on.leavesAt,
    arrivesAt,
    docked: false,
    waits: false,
    via: leg - on.leg,
    ...more,
  });
  const inFlight = f.status !== 'docked';
  const boards = !inFlight && !f.skipped && isHere(f.stopIndex);
  const docked = boards && port !== null;
  const passed = !inFlight && f.departsAt !== null && now >= f.departsAt;
  // Whoever comes aboard sets it going again, for a new stay of its full wait.
  const waits = docked && passed && f.overdue && f.pilot === 'robot';
  // Twice round at most: from anywhere on it to the stop here, and on to the other one.
  const end = f.legSeq + 2 * routeCycleLength(route.stops.length, route.shape);
  let on: Boarded | null = boards ? { stop: f.stopIndex, leavesAt: null, leg: f.legSeq } : null;
  const known = inFlight || waits || (!f.holding && f.departsAt !== null && !passed);
  if (!known) {
    for (let leg = f.legSeq; leg <= end; leg++) {
      const to = stopAt(route, leg + 1);
      if (on && isThere(to)) return ride(on, to, leg, null, { docked: docked && on.leg === f.legSeq });
      if (isHere(to)) on = { stop: to, leavesAt: null, leg: leg + 1 };
    }
    return null;
  }

  let arrivesAt = f.arrivesAt;
  let burns = 0; // (in flight that leg's fuel is gone already)
  if (!inFlight) {
    const next = stopPairWindow(route.stops, f.stopIndex, f.nextStopIndex);
    if (!next) return null;
    burns = next.fuelCost;
    let leavesAt = f.departsAt;
    if (waits) {
      const anew = legWindowAfter(route, f.legSeq, now + route.stops[f.stopIndex].waitSecs * 1000);
      if (!anew) return null;
      [leavesAt, arrivesAt] = [anew.departAt, anew.arriveAt];
    } else if (f.takeoverAt !== null) {
      arrivesAt = f.departsAt! + next.transferMs; // (that one is the robot's, should it take over)
    }
    if (on) on.leavesAt = leavesAt;
  }
  let fuel = arriveWith(route, f.fuel, burns, f.nextStopIndex, capacity);
  if (arrivesAt === null) return null;
  for (let leg = f.legSeq; leg <= end; leg++) {
    const to = stopAt(route, leg + 1);
    if (on && isThere(to)) {
      return ride(on, to, leg, arrivesAt, docked && on.leg === f.legSeq ? { docked, waits, from: rideStop(route.stops[on.stop] as Berthed, port?.gate) } : {});
    }
    const next = legWindowAfter(route, leg + 1, arrivesAt + route.stops[to].waitSecs * 1000);
    if (!next || fuel < next.fuelCost) return null;
    if (isHere(to)) on = { stop: to, leavesAt: next.departAt, leg: leg + 1 };
    fuel = arriveWith(route, fuel, next.fuelCost, next.to, capacity);
    arrivesAt = next.arriveAt;
  }
  return null;
}

/** The trips to choose from: the one that is there first at the top, and those that nobody can
 *  say the time of at the end. */
export function ridesInOrder(rides: ReadonlyArray<FerryRide | null>): FerryRide[] {
  const late = (ride: FerryRide): number => ride.arrivesAt ?? Number.POSITIVE_INFINITY;
  return rides.filter((ride): ride is FerryRide => ride !== null)
    .sort((a, b) => (late(a) === late(b) ? 0 : late(a) - late(b)) || (a.ferry < b.ferry ? -1 : a.ferry > b.ferry ? 1 : 0));
}
