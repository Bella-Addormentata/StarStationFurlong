/**
 * 🧭 Where a listing is, seen from where the player stands: which room, station and planet, and how
 * one gets there (marketList.ts Way). It goes by what this game knows itself: the station atlas, the
 * stations it can fly to, and the ferries that call here. What the seller wrote counts only where
 * the game knows nothing of the place: a name can be anybody's.
 *
 * Pinned by marketWay.test.ts.
 */

import { stopsHere } from './freightHere';
import type { Spot, Terms } from './market';
import type { Way, Whereabouts } from './marketList';
import { directoryStationFor, sameStationReader, type StopPlace } from './routeKeeper';
import { ownValue, readAtlas } from './stationAtlas';
import { localStationId, planHop } from './stationDirectory';
import { PLANETS, currentRoomId, listStations, planetForRoom, stationForRoom, type StationRecord } from './stations';

type Place = Pick<Terms, 'place' | 'region'>;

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

/** The station a listing is at, if this game knows it: by its room, else by the welcome room that
 *  the seller's game wrote down. */
function stationAt({ room, station }: Spot, atlas = readAtlas(), stations = listStations(atlas)): StationRecord | null {
  const id = station && localStationId(station);
  return stationForRoom(room, atlas, stations) ?? stations.find((one) => one.id === id || (station !== '' && one.welcomeRoomId === station)) ?? null;
}

/** Where listings are, as things are now. (Make a new one for each look: it works out each place
 *  once.) */
export function wayReader(): (listing: Place) => Whereabouts {
  const [here, atlas] = [currentRoomId(), readAtlas()];
  const stations = listStations(atlas);
  const mine = stationForRoom(here, atlas, stations);
  const planet = planetForRoom(here, atlas).id;
  const [same, stops] = [sameStationReader<StopPlace>(), stopsHere()];
  const asStop = (station: string, roomId: string): StopPlace => ({ stationId: station, berth: { roomId } });

  const look = ({ place, region }: Place): Whereabouts => {
    const theirs = stationAt(place, atlas, stations);
    const way = (): Way => {
      if (place.room === here) return 'here';
      if ((theirs && theirs.id === mine?.id) || same(asStop(place.station, place.room), here)) return 'station';
      if (stops.some((stop) => same(asStop(stop.station, stop.room), place.room) || (theirs && directoryStationFor(asStop(stop.station, stop.room))?.id === theirs.id))) return 'ferry';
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
  const [mine, theirs] = [stationForRoom(currentRoomId()), stationAt(place)];
  const hop = mine && theirs && planHop(mine.id, theirs.id, now);
  return hop ? { fuel: Math.ceil(hop.fuelCost), waits: Math.max(0, hop.departAt - now), takes: hop.arriveAt - hop.departAt } : null;
}
