/**
 * 🚏 A robot ferry's flight, read from its own room's doc by a game that is
 * not aboard. Between two stops the flight stored there still says docked: a
 * ferry flies by its timetable (pilotRoute.routeFlightAt), which its riders
 * work out from its route, that run's checkpoints, its live docks and its
 * tanks. Read here the same way, it is one flight for the gate keeper of a
 * station it calls at (gateKeeper.ts) and for a DOCK in its room
 * (farDoorWrite.ts), which waits until it has arrived. Pure over the doc.
 */

import type * as Y from 'yjs';
import { isDockChain } from './adapter';
import { MAX_CAPACITY } from './departuresDoc';
import { MAX_PAIRINGS, readDoorFrom, type DoorRecord } from './doorsDoc';
import { tanksIn } from './exteriorDoc';
import { FURNITURE_DEFS } from './furniture';
import { isFurnitureRecord } from './furnitureDoc';
import { engineTanks } from './hullTank';
import { capacityOf } from './propellants';
import {
  isRouteRunning,
  liveDockFrom,
  routeFlightAt,
  routeRulesFlight,
  type RouteFlight,
  type RouteWalkCache,
} from './pilotRoute';
import { directoryStationFor, sameStationReader } from './routeKeeper';
import { TANK_CAPACITY, underWayIn } from './shipDoc';
import { routeIn, type RouteCheckpoint, type RouteStop, type ShipRoute } from './shipRoute';
import { readAtlas, roomIdFromSeed, withSharedAtlasOf } from './stationAtlas';

/** The ship map's name in a room doc (shipDoc.ts). */
export const SHIP_MAP = 'ship';

/** The longest door address read here. A pass is a few kilobytes (its member
 *  hints grow it), and door records are any peer's to write: a longer one
 *  names no room, rather than costing a decode every tick. */
export const MAX_DOOR_ADDRESS_LEN = 32_768;
/** How many decoded addresses are kept: each tick reads the same records
 *  again, and a decode parses a URL, base64 and JSON. */
const DECODED_ADDRESSES_KEPT = 256;

const decodedAddresses = new Map<string, string>();

/** The room a door record's address reaches ('' when it names none, or is
 *  longer than MAX_DOOR_ADDRESS_LEN), each address decoded once. */
export function roomOf(address: string | undefined): string {
  if (typeof address !== 'string' || !address || address.length > MAX_DOOR_ADDRESS_LEN) return '';
  const known = decodedAddresses.get(address);
  if (known !== undefined) return known;
  let roomId = '';
  try {
    roomId = roomIdFromSeed(address);
  } catch {
    roomId = '';
  }
  if (decodedAddresses.size >= DECODED_ADDRESSES_KEPT) {
    const oldest = decodedAddresses.keys().next();
    if (!oldest.done) decodedAddresses.delete(oldest.value);
  }
  decodedAddresses.set(address, roomId);
  return roomId;
}

/** Most furniture records countIn visits in the ferry's room: the
 *  map is peer-written, and a flood of it must not make every tick of
 *  every session a long walk. Far above any module's furniture. */
export const MAX_FURNITURE_SCANNED = 1_024;

/** How many pieces of furniture in a room's doc are good for that (furniture.ts
 *  functions): a record that fails furnitureDoc's shape check is none, and at
 *  most MAX_FURNITURE_SCANNED are looked at. */
function countIn(doc: Y.Doc, fnTag: string): number {
  let count = 0;
  let scanned = 0;
  for (const value of doc.getMap('furniture').values()) {
    if (++scanned > MAX_FURNITURE_SCANNED) break;
    if (isFurnitureRecord(value) && FURNITURE_DEFS[value.kind]?.functions?.includes(fnTag) === true) count++;
  }
  return count;
}

/** The ferry's tanks' capacity as its own room's doc has them, counted as
 *  devices.shipFuelCapacity counts the live room's: TANK_CAPACITY to each
 *  tank in that doc's furniture map (countIn), and what the ones round its
 *  hull hold; and never more than a departures entry may carry
 *  (departuresDoc.MAX_CAPACITY). What its riders' timetable clamps to,
 *  whatever a board's copy says. */
export function tankCapacityIn(doc: Y.Doc): number {
  return Math.min(countIn(doc, 'fuelTank') * TANK_CAPACITY + capacityOf(engineTanks(tanksIn(doc))), MAX_CAPACITY);
}

/** 🚀 Has the module this doc is the room of what it takes to fly, as
 *  devices.isShipReady says of the live room's? */
export const shipReadyIn = (doc: Y.Doc): boolean => countIn(doc, 'engine') > 0 && countIn(doc, 'helm') > 0 && tankCapacityIn(doc) > 0;

/** Most keys ferryDoorsIn looks at in the ferry's doors map, junk included
 *  (as doorsDoc.readAllDoorsIfComplete bounds the bound room's): the map is
 *  peer-written, and a session reads it every tick. */
export const MAX_FERRY_DOOR_KEYS = 4 * MAX_PAIRINGS;

/** The ferry's door records, each read as doorsDoc.readDoorFrom reads one,
 *  or null when its room holds more valid records than a snapshot keeps
 *  (doorsDoc.MAX_PAIRINGS), or more keys of any kind than this looks at
 *  (MAX_FERRY_DOOR_KEYS): a dock left out could be the very one that holds
 *  the ferry. (Of any other module, too: hoseHere.ts.) */
export function ferryDoorsIn(doc: Y.Doc): Map<string, DoorRecord> | null {
  const out = new Map<string, DoorRecord>();
  let scanned = 0;
  for (const doorId of doc.getMap('doors').keys()) {
    if (++scanned > MAX_FERRY_DOOR_KEYS) return null;
    const rec = readDoorFrom(doc, doorId);
    if (!rec) continue;
    if (out.size >= MAX_PAIRINGS) return null;
    out.set(doorId, rec);
  }
  return out;
}

/** A dock, or a guest berth, on one of the ferry's doors. */
export interface FerryDock {
  doorId: string;
  roomId: string;
  dockedAt: number;
}

/** A ferry flying by its timetable. */
export interface FerryTimetable {
  route: ShipRoute & { startedAt: number };
  checkpoints: readonly RouteCheckpoint[];
  /** The timetable's live docks. */
  docks: readonly FerryDock[];
  flight: RouteFlight;
}

/**
 * The timetable a ferry flies by, as its own room has it at `now`. Null when
 * no route rules its flight there, and 'unread' when one runs but the ferry's
 * doors are more than a look reads (ferryDoorsIn): it may be under way, or
 * held by a dock among them.
 */
export function ferryTimetableIn(o: {
  doc: Y.Doc;
  now: number;
  /** Is a room part of a stop's station (routeKeeper.sameStationReader)? */
  sameStation: (stop: RouteStop, roomId: string) => boolean;
  /** Its tanks' capacity, where that is read already (tankCapacityIn). */
  capacity?: number;
  cache?: RouteWalkCache;
}): FerryTimetable | 'unread' | null {
  const { route, checkpoints } = routeIn(o.doc.getMap(SHIP_MAP), o.now);
  if (!isRouteRunning(route)) return null;
  const doors = ferryDoorsIn(o.doc);
  if (!doors) return 'unread';
  const docks: FerryDock[] = [];
  for (const [doorId, rec] of doors) {
    if (rec.paired !== true || !rec.connectedRoomAddress) continue;
    if (rec.transient !== true && !isDockChain(rec.segments)) continue;
    const roomId = roomOf(rec.connectedRoomAddress);
    if (!roomId) continue;
    const at = rec.dockedAt;
    docks.push({ doorId, roomId, dockedAt: typeof at === 'number' && Number.isFinite(at) ? at : 0 });
  }
  const live = liveDockFrom(docks, o.sameStation, { routePort: route.shipPort });
  const flight = routeFlightAt(route, checkpoints, live, o.now, o.capacity ?? tankCapacityIn(o.doc), o.cache);
  return routeRulesFlight(flight) ? { route, checkpoints, docks, flight } : null;
}

/** Is the module this doc is the room of under way? By its timetable while it
 *  flies by one, else by the flight stored there (shipDoc.underWayIn). A ferry
 *  whose timetable can't be read may well be, so it counts as under way. Its
 *  stops' stations are read with its own room's station list: this game may
 *  never have been to them. */
export function moduleUnderWayIn(
  doc: Y.Doc,
  now: number = Date.now(),
  sameStation: (stop: RouteStop, roomId: string) => boolean = sameStationAsIn(doc),
): boolean {
  const ferry = ferryTimetableIn({ doc, now, sameStation });
  if (ferry === 'unread') return true;
  return ferry ? ferry.flight.status !== 'docked' : underWayIn(doc, now);
}

const sameStationAsIn = (doc: Y.Doc): ((stop: RouteStop, roomId: string) => boolean) =>
  sameStationReader(directoryStationFor, (roomId) => withSharedAtlasOf(doc, readAtlas(), roomId));

/** 🛢️ Does a ferry's timetable rule what is in the engine's tanks of the module this doc is the room
 *  of (shipDoc.ts), as shipRoute.routeRulesFlightNow says of the live room's? It may, where that
 *  can't be read. */
export const routeRulesTanksIn = (doc: Y.Doc, now: number = Date.now()): boolean =>
  ferryTimetableIn({ doc, now, sameStation: sameStationAsIn(doc) }) !== null;
