/**
 * 🧭 Where a listing is, seen from where the player stands: which room, station and planet, and how
 * one gets there (marketList.ts Way). It goes by what this game knows itself: the station atlas, the
 * stations it can fly to, and the ferries that call here. What the seller wrote counts only where
 * the game doesn't know the place, as a name can be anybody's, and for a ship, which may have moved.
 *
 * Pinned by marketWay.test.ts.
 */

import { stopsHere } from './freightHere';
import type { Spot, Terms } from './market';
import type { Way, Whereabouts } from './marketList';
import { atlasComponent, ownValue, readAtlas, type AtlasEntry } from './stationAtlas';
import { planHop } from './stationDirectory';
import { PLANETS, currentRoomId, listStations, planetForRoom, stationForRoom, type StationRecord } from './stations';

type Place = Pick<Terms, 'place' | 'region'>;
type Atlas = Record<string, AtlasEntry>;

const planetName = (id: string): string => PLANETS.find((planet) => planet.id === id)?.name ?? 'ANOTHER PLANET';

/** Where the player is, as their listings say it: null in no room. */
export function spotHere(): Place | null {
  const room = currentRoomId();
  if (!room) return null;
  const atlas = readAtlas();
  const station = stationForRoom(room, atlas);
  return {
    region: planetForRoom(room, atlas).id,
    place: { room, roomName: ownValue(atlas, room)?.name ?? '', station: station?.welcomeRoomId ?? '', stationName: station?.name ?? '' },
  };
}

/** The station a place is at, if this game knows it: the one that the room is joined to, else the
 *  one that the seller's game wrote down, by its welcome room. */
function stationAt({ room, station }: Pick<Spot, 'room' | 'station'>, atlas: Atlas, stations: StationRecord[]): StationRecord | null {
  // (Most rooms on a full board are strange ones, and it takes a while to look for a station that
  // has them.)
  const isKnown = ownValue(atlas, room) !== undefined || stations.some((one) => one.welcomeRoomId === room || one.berths?.some(({ roomId }) => roomId === room));
  const known = isKnown ? stationForRoom(room, atlas, stations) : null;
  if (known && (!known.derived || atlasComponent(atlas, room).size > 1)) return known;
  return (station && stations.find((one) => one.welcomeRoomId === station)) || known;
}

/** Where listings are, as things are now. (Make a new one for each look: it works out each place
 *  once.) */
export function wayReader(): (listing: Place) => Whereabouts {
  const [here, atlas] = [currentRoomId(), readAtlas()];
  const stations = listStations(atlas);
  const mine = stationForRoom(here, atlas, stations);
  const planet = planetForRoom(here, atlas).id;
  const joined = atlasComponent(atlas, here);
  const stops = stopsHere().map(({ station, room }) => ({ station, room, joined: atlasComponent(atlas, room), at: stationAt({ room, station }, atlas, stations) }));

  const look = ({ place, region }: Place): Whereabouts => {
    const theirs = stationAt(place, atlas, stations);
    const callsThere = (stop: (typeof stops)[number]): boolean =>
      (theirs ? stop.at?.id === theirs.id : stop.room === place.room || stop.joined.has(place.room) || (place.station !== '' && stop.station === place.station));
    const way = (): Way => {
      if (place.room === here) return 'here';
      if (theirs ? theirs.id === mine?.id : joined.has(place.room)) return 'station';
      if (stops.some(callsThere)) return 'ferry';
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
export function flightTo({ place }: Place, now = Date.now()): { fuel: number; waits: number; takes: number } | null {
  const atlas = readAtlas();
  const stations = listStations(atlas);
  const [mine, theirs] = [stationForRoom(currentRoomId(), atlas, stations), stationAt(place, atlas, stations)];
  const hop = mine && theirs && planHop(mine.id, theirs.id, now);
  return hop ? { fuel: Math.ceil(hop.fuelCost), waits: Math.max(0, hop.departAt - now), takes: hop.arriveAt - hop.departAt } : null;
}
