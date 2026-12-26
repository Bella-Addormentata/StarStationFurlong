/**
 * 📮 Crates that are sent somewhere (freight.ts), in this room: which stops there are to pick
 * from, whether the room is in the station that one goes to, and what the player hears of them.
 *
 * Whoever takes one along writes that down in the room they take it from (cratesDoc.ts
 * takeAlong). That it arrived nobody can write there, as they are in another room by then. So
 * whoever comes by later and was at that crate where it is now, as their pack knows, does it for
 * them: most of all who brought it, back for the next one.
 *
 * Pinned by freightHere.test.ts.
 */

import type { Named, Place } from './crates';
import { crates, isOnItsWay, noteFreighted, noteToldFreight, toldFreight, whoFreighted } from './cratesDoc';
import { isMine } from './cratesHere';
import { roomStateHere } from './croupier';
import { readDepartureFerries } from './departuresDoc';
import { goesTo, isSameTrip } from './freight';
import type { FreightNews } from './freight';
import { buildRoomId } from './moduleBuildDoc';
import { cratedAll } from './orePack';
import { liveBerthDocks, sameStationReader } from './routeKeeper';
import type { StopPlace } from './routeKeeper';
import { readShipRoute } from './shipRoute';

/** Most stops to pick from. */
const MOST_STOPS = 12;
/** So long they stay the same, and which rooms a station has, ms: a panel asks in every frame. */
const LOOK_MS = 1000;

const asStop = ({ station, room }: Place): StopPlace => ({ stationId: station, berth: { roomId: room } });

let asked = { at: -Infinity, about: '', is: false };

/** Is this room in that station? */
export function isAt(place: Place): boolean {
  const [now, room] = [performance.now(), buildRoomId()];
  const about = JSON.stringify([place.station, place.room, room]);
  if (asked.about !== about || now - asked.at >= LOOK_MS) asked = { at: now, about, is: sameStationReader<StopPlace>()(asStop(place), room) };
  return asked.is;
}

/** "Is the ship that this room is in docked there?", as things are now. */
export function dockReader(): (place: Place) => boolean {
  const [same, docks] = [sameStationReader<StopPlace>(), liveBerthDocks()];
  return (place) => docks.some(({ roomId }) => same(asStop(place), roomId));
}

let looked: { at: number; room: string; stops: readonly Place[] } = { at: -Infinity, room: '', stops: [] };

/** Where one can send a crate from here: to the stops of the ship around it, if that has a route,
 *  and of the ferries that call at this station; but not to this station itself. */
export function stopsHere(now = performance.now()): readonly Place[] {
  const room = buildRoomId();
  if (looked.room === room && now - looked.at < LOOK_MS) return looked.stops;
  const same = sameStationReader();
  const stops: Place[] = [];
  for (const stop of [...(readShipRoute()?.stops ?? []), ...readDepartureFerries().flatMap(({ route }) => route.stops)]) {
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
  const news: FreightNews[] = [];
  const away = crates().filter(isOnItsWay);
  // (What is on a crate in a pack is what was on it as its player last had to do with it.)
  const known = away.length > 0 ? [...cratedAll().crates.values()] : [];
  for (const crate of away) {
    const [{ label }, there, heard] = [crate, whoFreighted('there', crate), toldFreight(crate)];
    const came = known.find((one) => one.label.came && isSameTrip(one.label, label))?.label.came;
    if (!isMine(crate)) {
      if (came && !there) noteFreighted('there', crate, came);
      continue;
    }
    const [kind, who] = came || there ? ['there', came ?? there!] as const : ['took', whoFreighted('took', crate)!] as const;
    if (heard?.last === kind && heard.who === who.key) continue;
    // (Whoever was at it there already knows.)
    if (!came) news.push({ kind, place: label.to!, who });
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
