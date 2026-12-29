/**
 * 🤖📦 The loader robots of a gate, as its keeper has them work (gateKeeper.ts): when a ferry's room
 * is wanted for them, and what they see of both (loaderDoc.ts).
 *
 * They work at gates with AUTO-DOCK FERRIES, wherever a ferry docks by itself: in the game of
 * anybody who is there, or in the background program of a computer that has both rooms. With
 * nothing to do they look again as something changes in the station's module, or a minute later.
 */

import type * as Y from 'yjs';
import { loadOf, stayName, unloadOf } from './cargoOrders';
import type { CargoStop } from './cargoOrders';
import { CRATE_LIMIT } from './crates';
import type { Place } from './crates';
import { cratesIn } from './cratesDoc';
import { hash53 } from './hash53';
import { LAST_HAUL_MS, haulsIn, isBusy, isFull, loadNoted, loadersIn, loaderLook } from './loaderDoc';
import type { LoaderLook } from './loaderDoc';
import { oreTotal } from './ore';
import type { RouteFlight } from './pilotRoute';
import type { RouteStop, ShipRoute } from './shipRoute';

/** With nothing to do they look into the ferry again after so long, ms. */
const REST_MS = 60_000;

/** What a keeper remembers of the robots' work on one ferry. */
export interface LoaderMemory {
  /** Something is on its way between the two rooms, or there is more to take up. */
  busy: boolean;
  /** They have nothing to do until then, as long as the station's module looks like this. */
  rest: { until: number; saw: string } | null;
  /** What this keeper would write down next, and since when (GateKeeperLater). */
  due: { what: string; since: number } | null;
  /** The ferry loads here, and has been docked since then: where it goes next. */
  loads: { since: number; next: readonly CargoStop[] } | null;
}

export const freshLoaderMemory = (): LoaderMemory => ({ busy: false, rest: null, due: null, loads: null });

type SameStation = (stop: RouteStop, roomId: string) => boolean;

/** The stay that robots work at, or null: docked by its timetable, at a stop where there is something
 *  to do for them. */
function stayOf(route: ShipRoute, f: RouteFlight | null, dockedAt: number | null): { name: string; stop: RouteStop } | null {
  const stop = f && route.stops[f.stopIndex];
  if (!stop || dockedAt === null || f.status !== 'docked' || f.paused || f.holding || f.skipped || f.ended !== null) return null;
  return unloadOf(stop) === 'none' && loadOf(stop) === 'none' ? null : { name: stayName(route, f), stop };
}

/** What there is to go by in the station's module: another text if anything changes that robots
 *  would do something about. */
function seenIn(doc: Y.Doc): string {
  // (⛏️ Where robots fill them, one that is full can go.)
  const crates = cratesIn(doc).filter(({ stands }) => stands).map(({ id, ore, label: { to, came } }) => [id, to?.at, came?.key, oreTotal(ore) >= CRATE_LIMIT]);
  return JSON.stringify([loadersIn(doc), crates, [...doc.getMap('racks').keys()].filter((key) => key.startsWith('out:'))]);
}

/** Do the robots need to look into the ferry's room now? By what the station's module has of it. */
export function loaderWants(o: {
  doc: Y.Doc | null | undefined;
  ship: string;
  route: ShipRoute | null;
  look: { f: RouteFlight | null; dockedAt: number | null; atHere: boolean } | null;
  memory: LoaderMemory;
  now: number;
}): boolean {
  const { doc, ship, route, look, memory, now } = o;
  if (!doc) return false;
  const stay = route && look?.atHere ? stayOf(route, look.f, look.dockedAt) : null;
  if (!stay || loadersIn(doc) === 0) memory.loads = null;
  if (memory.busy || haulsIn(doc).some(({ to, over }) => to === ship && !over)) return true;
  if (!stay || loadersIn(doc) === 0) return false;
  return !memory.rest || now >= memory.rest.until || memory.rest.saw !== seenIn(doc);
}

/** What they do next, with both rooms there to look into. */
export function loaderAt(o: {
  here: { room: string; doc: Y.Doc };
  ship: { room: string; doc: Y.Doc; name: string };
  route: ShipRoute | null;
  flight: RouteFlight | null;
  /** Since when a gate here has held the ferry; null: none does. */
  dockedAt: number | null;
  sameStation: SameStation;
  /** They may take something up: this copy of the ferry's room is no old one, and nothing tows it. */
  mayTake: boolean;
  memory: LoaderMemory;
  /** What the robots here have of other ferries. */
  others: ReadonlyArray<{ ship: string; memory: LoaderMemory }>;
  now: number;
}): LoaderLook {
  const { here, ship, route, flight: f, sameStation, memory, now } = o;
  const crew = loadersIn(here.doc);
  // (What one had with it as somebody gave it another job is still brought.)
  if (crew === 0 && ![[here, ship], [ship, here]].some(([from, to]) => haulsIn(from.doc).some((haul) => haul.to === to.room && !haul.over))) {
    Object.assign(memory, freshLoaderMemory());
    return { step: null, busy: false };
  }
  const stay = route ? stayOf(route, f, o.dockedAt) : null;
  const next = stay ? route!.stops.filter((stop, i) => !f!.goneStops.includes(i) && !sameStation(stop, here.room)) : [];
  const isIn = (stop: CargoStop, { station, room }: Place): boolean => {
    const at = stop as RouteStop;
    return at.berth?.roomId === room || at.stationId === station || sameStation(at, room);
  };
  memory.loads = stay && loadOf(stay.stop) !== 'none' ? { since: o.dockedAt!, next } : null;
  const before = o.others.flatMap(({ ship: other, memory: { loads } }) => {
    if (!loads || !memory.loads || loads.since > memory.loads.since || (loads.since === memory.loads.since && other > ship.room)) return [];
    const noted = loadNoted(here.doc, other);
    return noted?.full || noted?.lacks === 'aboard' ? [] : [loads.next];
  });
  const inTime = !f || f.departsAt === null || now < f.departsAt - LAST_HAUL_MS;
  const look = loaderLook({
    here, ship: { room: ship.room, doc: ship.doc, who: { key: `ship-${hash53(ship.room)}`, name: ship.name } },
    stay, next, isIn, before, robots: o.mayTake && inTime ? crew : 0, now,
  });
  memory.busy = look.busy;
  memory.rest = look.busy ? null : { until: now + REST_MS, saw: seenIn(here.doc) };
  return look;
}

/** Does the ferry wait here until it is full, and is it? (Nobody asks at any other stop.) */
export const isFullAt = (doc: Y.Doc, room: string, route: ShipRoute, f: RouteFlight): boolean => {
  const stop = route.stops[f.stopIndex];
  return stop !== undefined && loadOf(stop) === 'full' && isFull({ room, doc }, stayName(route, f));
};

/** Do the robots at this stop still have something to unload or load? */
export const isBusyAt = (doc: Y.Doc, room: string, route: ShipRoute, f: RouteFlight): boolean => isBusy({ room, doc }, stayName(route, f));
