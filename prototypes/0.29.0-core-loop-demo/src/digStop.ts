/**
 * ⛏️🚏 DIG UNTIL FULL: how long a ferry with mining robots stays at a stop among the rocks
 * (cargoOrders.ts `dig`), and what its book of them goes by (robotDigDoc.ts).
 *
 * How long is known before it gets there: a robot brings in a unit a minute until its hopper is
 * full, the ship has all it can carry, or the rocks hold no more of its ore. So whoever keeps its
 * timetable writes that down while it still flies there (pilotRoute.ts DigCheckpoint): its riders'
 * keeper (routeKeeper.ts), or with nobody aboard the keeper of the gate that it left (gateKeeper.ts).
 * There may be nobody at the rocks to do it. If that changes on the way or while it digs, as
 * somebody aboard gives a robot another job or empties a hopper, it is written again.
 *
 * Without such an entry it leaves after its minimum wait. Pure over the ferry's doc. Pinned by
 * digStop.test.ts.
 */

import type * as Y from 'yjs';
import { loadOf, longestOf } from './cargoOrders';
import { SITES } from './digSites';
import { hasCratesToFill } from './hoppers';
import { GUARD_BAND_MS, digCheckpoint, stopAt } from './pilotRoute';
import type { RouteFlight } from './pilotRoute';
import type { ShipStay } from './robotDig';
import { digsUntil } from './robotDigDoc';
import type { DigCheckpoint, RouteCheckpoint, RoutePilot, ShipRoute } from './shipRoute';

/** Once a hopper is full it has so long to be emptied into a crate and the robot to go on, ms, where
 *  there are crates to fill. */
const EMPTYING_MS = 15_000;

/** Its time among the rocks, by its timetable: while it is there, on its way there and on its way
 *  back, and since it is back. (Its keepers look into the book now and then, and not at the very
 *  moment that it leaves.) */
export function digStayOf(route: ShipRoute, f: RouteFlight): ShipStay {
  const [here, next] = [route.stops[f.stopIndex], route.stops[f.nextStopIndex]];
  if (f.status === 'docked') {
    if (here?.site) return { site: here.site, ...(f.stayStart !== null && { from: f.stayStart }) };
    const before = f.legSeq > 0 ? route.stops[stopAt(route, f.legSeq - 1)]?.site : undefined;
    return before && f.stayStart !== null ? { site: before, until: f.stayStart - SITES[before].travelMs } : null;
  }
  if (next?.site) return { site: next.site, ...(f.arrivesAt !== null && { from: f.arrivesAt }) };
  return here?.site ? { site: here.site, until: f.departedAt ?? 0 } : null;
}

/** The stop where it digs until it is full, if it is at one, or on its way there now. */
function digsAt(route: ShipRoute, f: RouteFlight): { stop: number; legSeq: number; since: number } | null {
  if (f.paused || f.stopping || f.ended !== null || f.holding) return null;
  const flies = f.status !== 'docked';
  const [stop, legSeq, since] = flies ? [f.nextStopIndex, f.legSeq + 1, f.arrivesAt] : [f.stopIndex, f.legSeq, f.stayStart];
  const { site, load } = route.stops[stop] ?? {};
  return site && loadOf({ load }) === 'dig' && since !== null && !(f.skipped && !flies) ? { stop, legSeq, since } : null;
}

const pilotIn = (e: RouteCheckpoint): RoutePilot | undefined => (e.kind === 'go' ? 'person' : 'pilot' in e ? e.pilot : undefined);

/** What its keeper has to write for that now, or null: it is written already, or it is a person who
 *  departs. */
export function digEntry(o: { doc: Y.Doc; route: ShipRoute; checkpoints: readonly RouteCheckpoint[]; flight: RouteFlight; now: number }): DigCheckpoint | null {
  const { doc, route, flight: f, now } = o;
  const at = digsAt(route, f);
  if (!at) return null;
  const { legSeq, since } = at;
  const own = o.checkpoints.filter((e) => e.legSeq === legSeq).sort((a, b) => a.at - b.at);
  const flies = f.status !== 'docked';
  const pilot = flies ? own.map(pilotIn).filter((one) => one !== undefined).at(-1) ?? f.pilot : f.pilot;
  if (pilot !== 'robot' || (!flies && (f.takeoverAt !== null || f.departsAt === null || now >= f.departsAt - GUARD_BAND_MS))) return null;
  const stop = route.stops[at.stop];
  const most = since + longestOf(stop) * 1000;
  const last = digsUntil(doc, { site: stop.site!, from: since }, most, now);
  const until = last === null ? Math.max(since, flies ? since : now + GUARD_BAND_MS) : Math.min(most, last + (last < most && hasCratesToFill(doc) ? EMPTYING_MS : 0));
  const entry = digCheckpoint(route, legSeq, { at: now, stayStart: since, until, pilot });
  if (!entry) return null;
  if (!flies) return last === null ? (entry.departAt < f.departsAt! ? entry : null) : entry.departAt !== f.departsAt ? entry : null;
  const written = own.filter((e) => e.kind === 'dig').at(-1);
  return written && written.stayStart === entry.stayStart && written.departAt === entry.departAt ? null : entry;
}

/** Does it fly to such a stop now, and nobody has written down yet how long it stays? Whoever keeps
 *  the gate it left does. */
export function awaitsDigEntry(route: ShipRoute, checkpoints: readonly RouteCheckpoint[], f: RouteFlight): boolean {
  const at = f.status !== 'docked' ? digsAt(route, f) : null;
  return at !== null && f.pilot === 'robot' && !checkpoints.some((e) => e.kind === 'dig' && e.legSeq === at.legSeq && e.stayStart === at.since);
}
