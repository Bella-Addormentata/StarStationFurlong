/**
 * 🖥⛽ MAPS fuel: what a trip between two places on the desk's solar map
 * costs, priced by the game's own rules so the map never quotes a number the
 * helm would not.
 *
 * - Two places round one planet: a ship's hop at its next Hohmann launch
 *   window (stationDirectory.planRecordHop, FUEL_PER_KMS a km/s), as the
 *   departures board and the helm price it.
 * - Places round different planets: ships don't fly between planets, so the
 *   trip is a station move (stationMove.ts): by its own thrusters at the next
 *   interplanetary window (quoteMove, per module pushed) or behind a tug
 *   (quoteTow, from the tug's tanks). A station the atlas can't count the
 *   modules of, or a planet's own low orbit, is priced as one module.
 * - A planet stands for its lowest orbit (slot 0, 400 km up).
 * - The sun and the Lagrange pockets have no routes yet. ⛏️ To the belt a ship
 *   flies from its helm, by no window (digSites.ts): the caller says so, and
 *   of an outpost there, which the map shows in the orbit that it left.
 *
 * Pure: the caller passes the stations, the time and how to count a
 * station's modules.
 */

import { planTransfer } from './orbits';
import { planPlanetTransfer } from './solarOrbits';
import { planRecordHop } from './stationDirectory';
import { freeSlotAround, moveFuelCost, planTow, quoteMove, quoteTow, towFuelCost } from './stationMove';
import { planetById, stationInTransit, type StationRecord } from './stations';
import { spanText } from './flightPlan';

export { spanText };

/** One end of a trip: a station, a planet (its low orbit), or a place that
 *  has no trip to price: no route reaches it yet, or else `why`. */
export type TripEnd =
  | { kind: 'station'; id: string; name: string; record: StationRecord }
  | { kind: 'planet'; id: string; name: string }
  | { kind: 'other'; id: string; name: string; why?: string };

/** A burn plan's timing, in real ms. */
export interface TripTiming {
  departAt: number;
  arriveAt: number;
  /** Real ms between launch windows, when windows repeat. */
  windowEveryMs?: number;
}

export type TripQuote =
  /** Start and end are the same place. */
  | { kind: 'same' }
  /** No trip to price, and why (in the terminal's words). */
  | { kind: 'none'; why: string }
  /** A ship's hop round one planet. */
  | ({ kind: 'hop'; fuel: number; deltaVKmS: number } & TripTiming)
  /** A station move between planets. `modules` is what was priced; `counted`
   *  is false when the atlas couldn't count them (priced as one). */
  | {
      kind: 'move';
      modules: number;
      counted: boolean;
      thrusters: ({ fuel: number; deltaVKmS: number } & TripTiming) | null;
      tug: ({ fuel: number; deltaVKmS: number } & TripTiming) | null;
    };

export interface TripContext {
  stations: StationRecord[];
  now: number;
  /** The modules a station is built of (0 when unknown). */
  modulesOf: (station: StationRecord) => number;
}

/** A planet's low orbit, as a station record the planners take. */
function lowOrbit(planetId: string): StationRecord {
  return { id: `low-orbit:${planetId}`, name: planetById(planetId).name, planetId, orbitSlot: 0, welcomeRoomId: '' };
}

/** What a trip from `from` to `to` costs now. */
export function tripQuote(from: TripEnd, to: TripEnd, ctx: TripContext): TripQuote {
  if (from.id === to.id) return { kind: 'same' };
  const other = from.kind === 'other' ? from : to.kind === 'other' ? to : null;
  if (other) return { kind: 'none', why: other.why ?? `NO ROUTES TO ${other.name} YET.` };
  const a = from.kind === 'station' ? from.record : lowOrbit(from.id);
  const b = to.kind === 'station' ? to.record : lowOrbit(to.id);
  const moving = [from, to].find((e) => e.kind === 'station' && stationInTransit(e.record, ctx.now));
  if (moving) return { kind: 'none', why: `${moving.name} IS ON ITS WAY BETWEEN PLANETS: NO TRIPS UNTIL IT ARRIVES.` };

  if (planetById(a.planetId).id === planetById(b.planetId).id) {
    const t = planTransfer(a, b, ctx.now);
    if (!t) return { kind: 'none', why: 'BOTH ARE IN THE SAME ORBIT: NO HOP TO PRICE.' };
    const hop = planRecordHop(a, b, ctx.now);
    if (!hop) return { kind: 'none', why: 'A STATION MOVE CUTS ACROSS THIS HOP: NO WINDOW FOR IT NOW.' };
    return {
      kind: 'hop',
      fuel: hop.fuelCost,
      deltaVKmS: t.deltaVKmS,
      departAt: hop.departAt,
      arriveAt: hop.arriveAt,
      ...(hop.windowEveryMs ? { windowEveryMs: hop.windowEveryMs } : {}),
    };
  }

  // Between planets: a station move. A station the atlas counts is priced as
  // its helm would price it (its real free slot there), and not at all when
  // the far planet has none: the helm would refuse that move. Anything else
  // is priced as one module flying to the far end's own orbit.
  const counted = from.kind === 'station' ? Math.floor(ctx.modulesOf(from.record)) : 0;
  const isCounted = from.kind === 'station' && counted >= 1;
  const modules = isCounted ? counted : 1;
  if (isCounted && freeSlotAround(b.planetId, ctx.stations, a.id, ctx.now) === null) {
    return { kind: 'none', why: `NO FREE ORBIT AROUND ${planetById(b.planetId).name} FOR A STATION NOW.` };
  }
  let thrusters: Extract<TripQuote, { kind: 'move' }>['thrusters'] = null;
  let tug: Extract<TripQuote, { kind: 'move' }>['tug'] = null;
  const mq = isCounted ? quoteMove(a, ctx.stations, b.planetId, modules, ctx.now) : null;
  const plan = isCounted
    ? mq?.plan ?? null
    : planPlanetTransfer(a, { id: `${b.id}@`, planetId: b.planetId, orbitSlot: b.orbitSlot, ...(b.orbit ? { orbit: b.orbit } : {}) }, ctx.now);
  if (plan) {
    thrusters = {
      fuel: mq ? mq.fuel : moveFuelCost(plan.deltaVKmS, modules),
      deltaVKmS: plan.deltaVKmS,
      departAt: plan.departAt,
      arriveAt: plan.arriveAt,
      windowEveryMs: plan.synodicMs,
    };
  }
  const tq = isCounted ? quoteTow(a, ctx.stations, b.planetId, modules, ctx.now) : null;
  const tow = isCounted ? tq?.plan ?? null : planTow(a.planetId, b.planetId, ctx.now);
  if (tow) {
    tug = {
      fuel: tq ? tq.fuel : towFuelCost(tow.deltaVKmS, modules),
      deltaVKmS: tow.deltaVKmS,
      departAt: tow.departAt,
      arriveAt: tow.arriveAt,
    };
  }
  if (!thrusters && !tug) return { kind: 'none', why: 'NO WAY TO PRICE THIS MOVE NOW.' };
  return { kind: 'move', modules, counted: isCounted, thrusters, tug };
}

/** The quote as the side panel's lines, and the short tag drawn on the map
 *  (null when there is nothing to draw). */
export function tripLines(q: TripQuote, now: number): { lines: string[]; tag: string | null } {
  const when = (t: TripTiming) => {
    const wait = t.departAt - now;
    const leave = wait <= 1000 ? 'WINDOW OPEN NOW' : `NEXT WINDOW IN ${spanText(wait)}`;
    return `${leave} · FLIGHT ${spanText(t.arriveAt - t.departAt)}`;
  };
  const dv = (kms: number) => `DV ${kms.toFixed(2)} KM/S`;
  switch (q.kind) {
    case 'same':
      return { lines: ['TRIPS START HERE. PICK ANOTHER PLACE TO SEE WHAT FLYING THERE COSTS.'], tag: null };
    case 'none':
      return { lines: [q.why], tag: null };
    case 'hop':
      return {
        lines: [`SHIP HOP: ${q.fuel} FUEL`, dv(q.deltaVKmS), when(q), ...(q.windowEveryMs ? [`A WINDOW EVERY ${spanText(q.windowEveryMs)}`] : [])],
        tag: `${q.fuel} FUEL`,
      };
    case 'move': {
      const lines = [
        `SHIPS DON'T FLY BETWEEN PLANETS YET. MOVING A STATION ${q.counted ? `OF ${q.modules} MODULE${q.modules === 1 ? '' : 'S'}` : 'OF 1 MODULE'}:`,
      ];
      if (q.thrusters) lines.push(`ITS THRUSTERS: ${q.thrusters.fuel} FUEL`, dv(q.thrusters.deltaVKmS), when(q.thrusters));
      if (q.tug) lines.push(`BY TUG: ${q.tug.fuel} FUEL FROM THE TUG'S TANKS`, `FLIGHT ${spanText(q.tug.arriveAt - q.tug.departAt)}, LEAVING ANY TIME`);
      const tag = q.thrusters ? `${q.thrusters.fuel} FUEL` : q.tug ? `${q.tug.fuel} FUEL BY TUG` : null;
      return { lines, tag };
    }
  }
}
