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
import type { Crate, Named, Place } from './crates';
import { crates, isOnItsWay, noteFreighted, noteToldFreight, toldFreight, whoFreighted } from './cratesDoc';
import type { Freighted } from './cratesDoc';
import { isMine } from './cratesHere';
import { roomStateHere } from './croupier';
import { readDepartureFerries } from './departuresDoc';
import { endOf, goesTo, isBrought, whoEnded } from './freight';
import type { Ended, FreightNews } from './freight';
import { getIdentityPub } from './keypair';
import { buildRoomId } from './moduleBuildDoc';
import { oreTotal } from './ore';
import { noteOver, waysOver, withPack } from './orePack';
import { isRouteRunning } from './pilotRoute';
import { liveBerthDocks, sameStationReader } from './routeKeeper';
import type { StopPlace } from './routeKeeper';
import { readShipRoute } from './shipRoute';

/** Most stops to pick from. */
const MOST_STOPS = 12;
/** So long they stay the same, and which rooms a station has, ms: a panel asks in every frame. */
const LOOK_MS = 1000;

const asStop = ({ station, room }: Place): StopPlace => ({ stationId: station, berth: { roomId: room } });

let asked = { at: -Infinity, about: '', is: false };

/** Is this room in that station? As it was a second ago at most, or, with `isNow`, as it is now. */
export function isAt(place: Place, isNow = false): boolean {
  const [now, room] = [performance.now(), buildRoomId()];
  const about = JSON.stringify([place.station, place.room, room]);
  if (isNow || asked.about !== about || now - asked.at >= LOOK_MS) asked = { at: now, about, is: sameStationReader<StopPlace>()(asStop(place), room) };
  return asked.is;
}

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
    if (!stop.berth) continue; // ⛏️ (Nobody is there who could take it.)
    const place: Place = { station: stop.stationId, room: stop.berth.roomId, name: stop.name };
    if (stops.length < MOST_STOPS && !stops.some((one) => one.station === place.station || one.room === place.room) && !same(stop, room)) stops.push(place);
  }
  looked = { at: now, room, stops };
  return stops;
}

/** The player's own crates that somebody took along from here, and that aren't known to have
 *  arrived. */
export const takenAlong = (): Array<{ id: string; place: Place; who: Named }> => crates().flatMap((crate) => {
  const [who, place] = [isMine(crate) && isOnItsWay(crate) && whoFreighted('took', crate), crate.label.to];
  return who && place ? [{ id: crate.id, place, who }] : [];
});

/** The crates in here that the player was told to take along, as the ship docked. */
let told: ReadonlySet<string> = new Set();

/** Looked at once a second (main.ts tendBuilds): what the player hears of such crates, each thing
 *  once. And the room gets to know from them what arrived. */
export function tendFreight(docked = dockReader): FreightNews[] {
  if (!roomStateHere()) return [];
  const [news, me, over]: [FreightNews[], string, ReadonlyMap<string, Ended>] = [[], getIdentityPub(), waysOver()];
  const tell = (crate: Crate, kind: Freighted, who: Named, isKnown: boolean): void => {
    const heard = toldFreight(crate);
    if (heard?.last === kind && heard.who === who.key) return;
    if (!isKnown) news.push({ kind, id: crate.id, place: crate.label.to!, who });
    noteToldFreight(crate, kind, who);
  };
  // (Nothing on it says so any more as soon as somebody has it whom it is for.)
  const arrived = crates().filter(({ label }) => label.came && mayOpen(label, me) && !whoEnded(label, over));
  if (arrived.length > 0) void withPack(() => noteOver(arrived.map(({ label }) => endOf(label, label.came!))));
  for (const crate of arrived.filter((one) => isMine(one) && isBrought(one.label))) {
    // (One that stands here with something in it is told of anyway: cratesHere.ts leftForMe.)
    if (!crate.stands || oreTotal(crate.ore) === 0) tell(crate, 'there', crate.label.came!, false);
  }
  for (const crate of crates().filter(isOnItsWay)) {
    const [came, there] = [whoEnded(crate.label, over), whoFreighted('there', crate)];
    const [end, took] = [there ?? came, whoFreighted('took', crate)!];
    // (Whoever was at it there already knows, and so does who brought it.)
    if (isMine(crate)) tell(crate, end ? 'there' : 'took', end ?? took, came !== null || end?.key === me);
    else if (came && !there) noteFreighted('there', crate, came);
  }
  const going = crates().filter(({ label, stands }) => stands && goesTo(label));
  const isDocked = going.length > 0 ? docked() : () => false;
  const here = going.filter(({ label }) => isDocked(label.to!));
  const fresh = here.filter(({ id }) => !told.has(id));
  told = new Set(here.map(({ id }) => id));
  if (fresh.length > 0) news.push({ kind: 'here', place: goesTo(fresh[0].label)!, crates: fresh });
  return news;
}
