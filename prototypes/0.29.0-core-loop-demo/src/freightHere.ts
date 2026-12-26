/**
 * 📮 Crates that are sent somewhere (freight.ts), in this room: which stops there are to pick
 * from, whether the room is in the station that one goes to, and what the player hears of them.
 *
 * Whoever takes one along writes that down in the room they take it from (cratesDoc.ts
 * takeAlong). That it arrived nobody can write there, as they are in another room by then. So
 * whoever comes by later and knows it does: who brought it, back for the next one, or somebody
 * who was where it is now and can open it. (Their pack has it down, whatever became of the crate
 * since. So has its owner's if they sent it somewhere else on the way.)
 *
 * Pinned by freightHere.test.ts.
 */

import { mayOpen } from './crates';
import type { Named, Place } from './crates';
import { crates, isOnItsWay, noteFreighted, noteToldFreight, toldFreight, whoFreighted } from './cratesDoc';
import { isMine } from './cratesHere';
import { roomStateHere } from './croupier';
import { readDepartureFerries } from './departuresDoc';
import { goesTo, wayOf } from './freight';
import type { FreightNews } from './freight';
import { getIdentityPub } from './keypair';
import { buildRoomId } from './moduleBuildDoc';
import { noteOver, waysOver, withPack } from './orePack';
import { isRouteRunning } from './pilotRoute';
import { liveBerthDocks, sameStationReader } from './routeKeeper';
import type { StopPlace } from './routeKeeper';
import { readShipRoute } from './shipRoute';

/** Most stops to pick from. */
const MOST_STOPS = 12;
/** So long they stay the same, ms: a panel asks in every frame. */
const LOOK_MS = 1000;

const asStop = ({ station, room }: Place): StopPlace => ({ stationId: station, berth: { roomId: room } });

/** Is this room in that station? */
export const isAt = (place: Place): boolean => sameStationReader<StopPlace>()(asStop(place), buildRoomId());

/** "Is the ship that this room is in docked there?", as things are now. */
export function dockReader(): (place: Place) => boolean {
  const [same, docks] = [sameStationReader<StopPlace>(), liveBerthDocks()];
  return (place) => docks.some(({ roomId }) => same(asStop(place), roomId));
}

let looked: { at: number; room: string; stops: readonly Place[] } = { at: -Infinity, room: '', stops: [] };

/** Where one can send a crate from here: to the stops of the ship around it, if that has a route,
 *  and of the ferries that call at this station, as long as they run; but not to this station
 *  itself. */
export function stopsHere(now = performance.now()): readonly Place[] {
  const room = buildRoomId();
  if (looked.room === room && now - looked.at < LOOK_MS) return looked.stops;
  const same = sameStationReader();
  const stops: Place[] = [];
  const ferries = readDepartureFerries().filter(({ route }) => isRouteRunning(route) && route.stops.some((stop) => same(stop, room)));
  for (const stop of [...(readShipRoute()?.stops ?? []), ...ferries.flatMap(({ route }) => route.stops)]) {
    const place: Place = { station: stop.stationId, room: stop.berth.roomId, name: stop.name };
    if (stops.length < MOST_STOPS && !stops.some((one) => one.station === place.station || one.room === place.room) && !same(stop, room)) stops.push(place);
  }
  looked = { at: now, room, stops };
  return stops;
}

/** The player's own crates that somebody took along from here, and that aren't known to have
 *  arrived. */
export const takenAlong = (): Array<{ place: Place; who: Named }> => crates().flatMap((crate) => {
  const [who, place] = [isMine(crate) && isOnItsWay(crate) && whoFreighted('took', crate), crate.label.to];
  return who && place ? [{ place, who }] : [];
});

/** The crates in here that the player was told to take along, as the ship docked. */
let told: ReadonlySet<string> = new Set();

/** Looked at once a second (main.ts tendBuilds): what the player hears of such crates, each thing
 *  once. And the room gets to know from them what arrived. */
export function tendFreight(docked = dockReader): FreightNews[] {
  if (!roomStateHere()) return [];
  const [news, me, over]: [FreightNews[], string, ReadonlyMap<string, Named>] = [[], getIdentityPub(), waysOver()];
  // (Nothing on it says so any more as soon as somebody has it whom it is for.)
  const arrived = crates().flatMap(({ label }) => (label.came && mayOpen(label, me) && !over.has(wayOf(label)) ? [[wayOf(label), label.came] as const] : []));
  if (arrived.length > 0) void withPack(() => noteOver(arrived));
  for (const crate of crates().filter(isOnItsWay)) {
    const [{ label }, there, heard] = [crate, whoFreighted('there', crate), toldFreight(crate)];
    const came = over.get(wayOf(label));
    if (!isMine(crate)) {
      if (came && !there) noteFreighted('there', crate, came);
      continue;
    }
    const [kind, who] = came || there ? ['there', came ?? there!] as const : ['took', whoFreighted('took', crate)!] as const;
    if (heard?.last === kind && heard.who === who.key) continue;
    // (Whoever was at it there already knows, and so does who brought it.)
    if (!came && who.key !== me) news.push({ kind, place: label.to!, who });
    noteToldFreight(crate, kind, who);
  }
  const going = crates().filter(({ label, stands }) => stands && goesTo(label));
  const isDocked = going.length > 0 ? docked() : () => false;
  const here = going.filter(({ label }) => isDocked(label.to!));
  const fresh = here.filter(({ id }) => !told.has(id));
  told = new Set(here.map(({ id }) => id));
  if (fresh.length > 0) news.push({ kind: 'here', place: goesTo(fresh[0].label)!, crates: fresh });
  return news;
}
