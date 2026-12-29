/**
 * 🧭 Where a listing is, seen from where the player stands: which room, station and planet, and how
 * one gets there (marketList.ts Way). It goes by what this game knows itself: the station atlas, the
 * stations it can fly to, and the ferries that call here. What the seller wrote counts only where
 * the game doesn't know the place, as a name can be anybody's, and for a ship, which may have moved.
 *
 * Pinned by marketWay.test.ts.
 */

import type { Place } from './crates';
import { stopsHere } from './freightHere';
import type { Spot, Terms } from './market';
import { span, type Way, type Whereabouts } from './marketList';
import { DERIVED_PREFIX, LEARNED_PREFIX } from './planetSummary';
import { atlasComponents, ownValue, readAtlas } from './stationAtlas';
import { localStationId, planHop, portableStationId, withStationSnapshot } from './stationDirectory';
import { PLANETS, currentRoomId, listStations, planetForRoom, stationAmongRocks, stationForRoom, type StationRecord } from './stations';

type At = Pick<Terms, 'place' | 'region'>;

const planetName = (id: string): string => PLANETS.find((planet) => planet.id === id)?.name ?? 'ANOTHER PLANET';

function spotOf(room: string, atlas = readAtlas()): At {
  const station = stationForRoom(room, atlas);
  return {
    region: planetForRoom(room, atlas).id,
    place: { room, roomName: ownValue(atlas, room)?.name ?? '', station: station?.welcomeRoomId ?? '', stationName: station?.name ?? '' },
  };
}
/** Where the player is, as their listings say it: null in no room. */
export const spotHere = (): At | null => (currentRoomId() ? spotOf(currentRoomId()) : null);
/** …and where another room is, or null where this game doesn't know. */
export function spotIn(room: string): At | null {
  const atlas = readAtlas();
  return room && (room === currentRoomId() || ownValue(atlas, room)) ? spotOf(room, atlas) : null;
}

/** What this game knows of the stations: the rooms that the atlas has joined to each room, which is
 *  itself one of them, and all rooms that the stations say are theirs. (Worked out once: a full
 *  board has a thousand rooms to look for.) */
function chart(atlas = readAtlas()) {
  const stations = listStations(atlas);
  const joined = new Map(atlasComponents(atlas).flatMap((rooms) => [...rooms].map((room) => [room, rooms] as const)));
  const told = new Set(stations.flatMap(({ welcomeRoomId, berths = [] }) => [welcomeRoomId, ...berths.map(({ roomId }) => roomId)]));
  return { atlas, stations, joined, told };
}
type Chart = ReturnType<typeof chart>;

/** The station a place is at, if this game knows it: the one that the room is joined to, else the
 *  one that the seller's game wrote down, by its welcome room. */
function stationAt({ room, station }: Pick<Spot, 'room' | 'station'>, { atlas, stations, joined, told }: Chart): StationRecord | null {
  const known = joined.has(room) || told.has(room) ? stationForRoom(room, atlas, stations) : null;
  if (known && (!known.derived || (joined.get(room)?.size ?? 1) > 1)) return known;
  return (station && stations.find((one) => one.welcomeRoomId === station)) || known;
}

/** Where a ferry that calls here goes, and the names its station may have there (routeKeeper.ts
 *  RouteStop): each game has its own for a station, but for those by its welcome room. */
function stopAt({ station, room }: Pick<Place, 'station' | 'room'>, charted: Chart) {
  const id = localStationId(station);
  return {
    room, at: charted.stations.find((one) => one.id === id) ?? stationAt({ room, station: '' }, charted),
    isBy: (welcome: string): boolean => welcome !== '' && [LEARNED_PREFIX, DERIVED_PREFIX].some((prefix) => station === prefix + welcome),
  };
}

/** Is that the stop for this place, which is at the station `theirs`, as far as this game knows? */
const isStopFor = ({ room, at, isBy }: ReturnType<typeof stopAt>, place: Spot, theirs: StationRecord | null): boolean =>
  (theirs ? at?.id === theirs.id : room === place.room || isBy(place.station));

/** 📮 Where to send something for it to come to this place: the stop there of a ferry that calls here, or, if
 *  there is none, the place itself. */
export function sendingTo({ place }: Pick<At, 'place'>): Place {
  const charted = chart();
  const theirs = stationAt(place, charted);
  return stopsHere().find((stop) => isStopFor(stopAt(stop, charted), place, theirs)) ?? {
    station: theirs ? portableStationId(theirs.id) : DERIVED_PREFIX + (place.station || place.room), room: place.room,
    name: theirs?.name ?? (place.stationName || place.roomName),
  };
}

/** 📮 …and how a listing says where that is. */
export function spotAt(to: Place): At {
  const charted = chart();
  const { at } = stopAt(to, charted);
  return {
    region: at?.planetId ?? planetForRoom(to.room, charted.atlas).id,
    // (Of a room that this game doesn't know, it knows what the stop there is called.)
    place: { room: to.room, roomName: ownValue(charted.atlas, to.room)?.name ?? to.name, station: at?.welcomeRoomId ?? '', stationName: at?.name ?? to.name },
  };
}

/** Where listings are, as things are now. (Make a new one for each look: it works out each place
 *  once.) */
export function wayReader(): (listing: At) => Whereabouts {
  const [here, charted] = [currentRoomId(), chart()];
  const { atlas, stations } = charted;
  const mine = stationForRoom(here, atlas, stations);
  const planet = planetForRoom(here, atlas).id;
  const stops = withStationSnapshot(() => stopsHere().map((stop) => stopAt(stop, charted)));

  const look = ({ place, region }: At): Whereabouts => {
    const theirs = stationAt(place, charted);
    const way = (): Way => {
      if (place.room === here) return 'here';
      // (Not every station is listed: a planet has only so many places for them.)
      if (theirs ? theirs.id === mine?.id : charted.joined.get(here)?.has(place.room)) return 'station';
      if (stops.some((stop) => isStopFor(stop, place, theirs))) return 'ferry';
      if ((theirs?.planetId ?? region) !== planet) return 'planet';
      return theirs ? 'fly' : 'unmapped';
    };
    return {
      way: way(), room: ownValue(atlas, place.room)?.name ?? place.roomName, station: theirs?.name ?? place.stationName,
      planet: planetName(theirs?.planetId ?? region), placeId: theirs?.welcomeRoomId || place.station || place.room,
    };
  };

  const known = new Map<string, Whereabouts>();
  return (listing) => {
    const key = JSON.stringify([listing.region, listing.place]);
    if (!known.has(key)) known.set(key, look(listing));
    return known.get(key)!;
  };
}

/** What it takes to fly there from here, for a ship at this station: null where nobody can say. */
export function flightTo({ place }: At, now = Date.now()): { fuel: number; waits: number; takes: number } | null {
  const charted = chart();
  const [mine, theirs] = [stationForRoom(currentRoomId(), charted.atlas, charted.stations), stationAt(place, charted)];
  // (⛏️ An outpost is among the rocks, and not in its orbit.)
  const at = (station: StationRecord): string => stationAmongRocks(station, charted.atlas) ?? station.id;
  const hop = mine && theirs && planHop(at(mine), at(theirs), now);
  return hop ? { fuel: Math.ceil(hop.fuelCost), waits: Math.max(0, hop.departAt - now), takes: hop.arriveAt - hop.departAt } : null;
}

/** How one gets to a place that is not on this station. */
export function tripWords(at: At, way: Way): string {
  if (way === 'ferry') return 'A FERRY THAT CALLS HERE GOES THERE.';
  if (way === 'planet') return 'IT IS AROUND ANOTHER PLANET. NO SHIP FLIES THERE YET.';
  if (way === 'unmapped') return 'YOUR GAME DOES NOT KNOW THE WAY THERE. ASK THEM FOR A PASS.';
  const trip = flightTo(at);
  return `YOU NEED A SHIP.${trip ? ` THE FLIGHT TAKES ${trip.fuel} FUEL AND ${span(trip.takes)}${trip.waits >= 60_000 ? `, AND LEAVES IN ${span(trip.waits)}` : ''}.` : ''}`;
}
