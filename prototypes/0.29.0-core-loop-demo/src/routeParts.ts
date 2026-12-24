/**
 * 🚏 A running ferry route's flight parts. Edit mode keeps a helm, engine block
 * and fuel tank aboard while the ship's route runs (a paused one included),
 * the same one of each in every game (routeKeptParts): without a helm nobody
 * could STOP, SKIP or RESUME it (the route keeper would fly on regardless),
 * and without an engine or a tank the module is no ship. The route's ship port
 * stays too, its door and the docking port on it, in edit mode and at the
 * keypad (routePortTaken). And while the timetable flies the ship, its tanks
 * stay as they are (tanksLockedByRoute), those round its hull too
 * (hullTanksRefusal). The DEV menu's PLACE, which replaces every piece in the
 * room, waits for the route to stop (templateSwapLockedByRoute). Pure; pinned
 * by routeParts.test.ts.
 */

import { FURNITURE_DEFS } from './furniture';
import type { FurnitureItem } from './furniture';
import { isForLife, tankKind, type HullTank } from './hullTank';

const ROUTE_PARTS: ReadonlyArray<{ fn: string; name: string }> = [
  { fn: 'helm', name: 'helm' },
  { fn: 'engine', name: 'engine block' },
  { fn: 'fuelTank', name: 'fuel tank' },
];

const isPart = (i: FurnitureItem, fn: string): boolean => FURNITURE_DEFS[i.kind]?.functions?.includes(fn) === true;

/**
 * The flight parts a running route keeps aboard: of each kind (helm, engine
 * block, fuel tank), the one with the smallest item id. Every game reads the
 * same ids, so every game keeps the same one, and removals made at once in
 * two games (each seeing the other's part still aboard) never take the last
 * of a kind: a kept part is only removed by a game that sees a smaller id
 * aboard, and none sees one smaller than the smallest there has been. Part
 * name → the kept item's id.
 */
export function routeKeptParts(items: readonly FurnitureItem[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of ROUTE_PARTS) {
    let kept: string | null = null;
    for (const i of items) if (isPart(i, part.fn) && (kept === null || i.id < kept)) kept = i.id;
    if (kept !== null) out.set(part.name, kept);
  }
  return out;
}

/** Would removing `itemId` (with `going`: it and what is mounted on it) take
 *  a part a running route keeps aboard (routeKeptParts)? Its name, and
 *  whether another of that kind would stay aboard (which may go instead);
 *  or null. */
export function keptRoutePartTaken(
  itemId: string,
  items: readonly FurnitureItem[],
  going: ReadonlySet<string>,
  routeRuns: boolean,
): { name: string; others: boolean } | null {
  if (!routeRuns || !going.has(itemId)) return null;
  const kept = routeKeptParts(items);
  for (const part of ROUTE_PARTS) {
    const id = kept.get(part.name);
    if (id === undefined || !going.has(id)) continue;
    return { name: part.name, others: items.some((i) => !going.has(i.id) && isPart(i, part.fn)) };
  }
  return null;
}

/** Why one of them can't be taken off (edit mode). 🛢️ The fuel tanks round the
 *  hull (`there`) are others of the kind too, ⚗️ those for one alone are not. */
export function keptPartRefusal({ name, others }: { name: string; others: boolean }, there: ReadonlyArray<Pick<HullTank, 'kind'>>): string {
  return others || (name === 'fuel tank' && there.some((t) => tankKind(t) === 'fuel'))
    ? `the ship's route is running and keeps this ${name} aboard. Remove another ${name}, or stop the route at the helm first`
    : `the ship's route is running and this is its last ${name}. Stop the route at the helm first`;
}

const isTank = (i: FurnitureItem) => isPart(i, 'fuelTank');

/** ⛽ Why a tank can't be fitted or taken off (edit mode and the DEV menu). */
export const TANKS_LOCK_REFUSAL = "the ship's route is flying on these tanks. Pause the route at the helm first";

/**
 * ⛽ Would going from `before` to `after` change the ship's tanks while the
 * timetable flies it (`timetableRules`: shipRoute.routeRulesFlightNow, a
 * route running, anchored and not paused; STOP pressed included)? The
 * timetable replays every home refill at the tanks' capacity NOW
 * (devices.shipFuelCapacity, what they all hold), so a tank fitted or
 * taken off mid-run would rewrite fuel the ferry already carried, and could
 * end the route for fuel at a stop it has long left. Paused, they may change:
 * RESUME writes the level afresh (a `fuel` entry at its stay) and the
 * timetable walks on from there. Only the number of tanks counts.
 */
export function tanksLockedByRoute(
  before: readonly FurnitureItem[],
  after: readonly FurnitureItem[],
  timetableRules: boolean,
): boolean {
  return timetableRules && before.filter(isTank).length !== after.filter(isTank).length;
}

/** One on a side of the hull, by what it is for. */
type OnHull = { side: HullTank['side']; kind?: string };

/**
 * 🛢️ Why the robots can't put up these tanks round the hull now, or take these
 * off (hullJob.ts), or null. As with the tanks in the room (`items`), none comes
 * or goes while the timetable flies the ship, 💧 but for those with water or CO₂,
 * which no engine burns: they may at its stops (between them nothing does, see
 * docking.ts moduleRefusal). And while a route runs, a paused one included, one stays
 * aboard. Where the room has none, that is the first fuel tank round the hull
 * (`there`, in the order of the sides): the same one in every game, so that two
 * jobs ended at once never take the last. ⚗️ Without any it is the first for
 * hydrogen and the first for oxygen: an engine needs both.
 */
export function hullTanksRefusal(
  items: readonly FurnitureItem[], there: ReadonlyArray<Pick<HullTank, 'side' | 'kind'>>, { up = [], off = [] }: { up?: readonly OnHull[]; off?: readonly OnHull[] },
  routeRuns: boolean, timetableRules: boolean,
): string | null {
  if ([...up, ...off].every(({ kind }) => isForLife(kind))) return null;
  if (timetableRules) return TANKS_LOCK_REFUSAL;
  if (!routeRuns || items.some(isTank)) return null;
  const kinds = there.map(tankKind);
  for (const kind of kinds.includes('fuel') ? ['fuel'] as const : ['hydrogen', 'oxygen'] as const) {
    const alike = there.filter((_, i) => kinds[i] === kind);
    if (alike.length === 0 || !off.some(({ side }) => side === alike[0].side)) continue;
    return alike.length > 1
      ? `the ship's route is running and keeps one of these tanks. Take off another one${kind === 'fuel' ? '' : ` for ${kind}`}, or stop the route at the helm first`
      : `the ship's route is running and this is its last ${kind} tank. Stop the route at the helm first`;
  }
  return null;
}

/** 🏗️ Why the DEV menu's PLACE can't put a template in the room now. */
export const TEMPLATE_SWAP_REFUSAL = "the ship's route is running, and a template replaces its helm, engine, tanks and robot captain. Stop the route at the helm first";

/**
 * 🏗️ May the DEV menu's PLACE not swap the room's furniture for a template?
 * Never while the ship's route runs, a paused one included: PLACE replaces
 * every piece in the room, so it would take the helm, engine and tank the
 * route keeps (keptRoutePartTaken) and its robot captain's dock all at once,
 * each of which edit mode refuses on its own. ADD keeps every piece, so it
 * only answers to tanksLockedByRoute. `route`: the ship's route.
 */
export function templateSwapLockedByRoute(route: { startedAt?: number } | null): boolean {
  return !!route && route.startedAt !== undefined;
}

/** 🚪 Why the route's ship port can't be removed now (edit mode's door, the
 *  keypad's PORT). */
export const ROUTE_PORT_REFUSAL = "the ship's route docks through this door. Stop the route at the helm first";

/**
 * 🚪 Would removing door `doorId`, or the docking port on it, take a running
 * route's ship port (a paused route included)? The keeper docks and casts off
 * through it at every stop, and in flight it is unpaired, so edit mode's
 * paired-door refusal (and the keypad's docked one) would let it go and leave
 * the ferry nowhere to dock. `route`: the ship's route.
 */
export function routePortTaken(doorId: string, route: { shipPort: string; startedAt?: number } | null): boolean {
  return !!route && route.startedAt !== undefined && route.shipPort === doorId;
}
