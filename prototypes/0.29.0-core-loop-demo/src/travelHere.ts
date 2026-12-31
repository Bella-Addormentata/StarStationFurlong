/**
 * 🧭 Reads what the travel plan (travelPlan.ts) shows of a module that the player has a pass to:
 * out of its own copy, as far as that has come in, and out of what this game knows.
 *
 * Where it is comes from the station news in every module (planetSummary.ts), its gates from its
 * doors (doorPolicy.ts), and the ferries from the timetable that each writes into all of its stops
 * (departuresDoc.ts): there, where the player is, and in the other modules of the two stations that
 * this computer keeps a copy of.
 *
 * Pinned by travelHere.test.ts.
 */

import type * as Y from 'yjs';
import { beamTerms } from './cloneHere';
import type { VatAnswer } from './cloneTrip';
import { tripQuote, type TripEnd } from './crtMapsFuel';
import { isOfficialRoom } from './defaultStation';
import type { BoardDock } from './departuresBoard';
import { DEPARTURES_MAP, departureFerriesIn, departureRouteNewer, type DepartureFerry } from './departuresDoc';
import { gateAdmits } from './dockRules';
import { autoFerryGatesIn, dockGatesIfCompleteIn, dockPortsIn, gateAccessIn } from './doorPolicy';
import { readAllDoorsFrom, readDoorFrom } from './doorsDoc';
import { ferryBerthIn } from './ferryBerths';
import { ferryRide, ridesInOrder, type FerryRide } from './ferryRide';
import { listPlans, newPlanId, savePlan, type FlightPlan, type FlightPlanEnd } from './flightPlan';
import { ferryBerthingIn } from './gateKeeper';
import { getIdentityPub } from './keypair';
import type { RouteWalkCache } from './pilotRoute';
import { learnStation, stationHeard } from './planetSummary';
import { givenName } from './playerHome';
import { hasGate } from './rideWays';
import { directoryStationFor, sameStationReader } from './routeKeeper';
import { isShipIn } from './shipDoc';
import { atlasComponent, isBerthDoor, noteGatesInAtlas, readAtlas, withSharedAtlasOf, type AtlasEntry } from './stationAtlas';
import { portableStationId } from './stationDirectory';
import { listStations, planetById, stationInTransit, type StationRecord } from './stations';
import type { RideFacts, ShipWay, TravelFacts } from './travelPlan';

/** The module that the plan is about. */
export interface TravelTarget {
  roomId: string;
  name: string;
  reach: TravelFacts['reach'];
}

/** What main.ts knows of the player, and of rooms. */
export interface TravelHere {
  /** The room that they are in. */
  roomId: string;
  /** The station that they are at (stations.ts currentStation), and null while under way. */
  station: StationRecord | null;
  /** This computer's copy of a room, where it has one. */
  copyOf(roomId: string): Y.Doc | undefined;
  /** The ships docked in the room that they are in. */
  docks: ReadonlyMap<string, readonly BoardDock[]>;
  /** What they carry stays there. */
  stays: string;
  /** Who they are in a plan. */
  playerName: string;
}

/** Both ends of the trip. */
interface Ends {
  target: TravelTarget;
  here: TravelHere;
  /** The module's copy… */
  doc: Y.Doc | undefined;
  /** …this game's atlas with that one's… */
  atlas: Record<string, AtlasEntry>;
  /** …the modules that are joined to it, and itself… */
  rooms: ReadonlySet<string>;
  /** …and their station, or null where nothing says which that is. */
  there: StationRecord | null;
}

function endsOf(target: TravelTarget, here: TravelHere, now: number): Ends {
  const doc = here.copyOf(target.roomId);
  const atlas = doc ? withSharedAtlasOf(doc, readAtlas(), target.roomId) : readAtlas();
  const rooms = atlasComponent(atlas, target.roomId);
  return { target, here, doc, atlas, rooms, there: stationOf(rooms, doc, now) };
}

const planetOf = ({ planetId }: Pick<StationRecord, 'planetId'>): string => planetById(planetId).id;

/** The station of these modules, as this game lists it. (One that it only made up, for a room it
 *  knows nothing of, is no place.) */
const listedOf = (rooms: ReadonlySet<string>): StationRecord | undefined =>
  listStations().find(({ derived, welcomeRoomId }) => !derived && rooms.has(welcomeRoomId));

/** …or as the module has it, where that has gone elsewhere since, or this game doesn't list it. */
function stationOf(rooms: ReadonlySet<string>, doc: Y.Doc | undefined, now: number): StationRecord | null {
  const [listed, heard] = [listedOf(rooms), stationHeard(rooms, doc, now)];
  const isStill = !heard || !listed || (planetOf(heard) === planetOf(listed) && !stationInTransit(heard, now));
  return (isStill ? listed : undefined) ?? heard ?? null;
}

// ── By ship ──────────────────────────────────────────────────────────────────

const asEnd = (record: StationRecord): TripEnd => ({ kind: 'station', id: record.id, name: record.name, record });

/** The hop between the two stations, or null where there is none to fly. */
function hopBetween(from: StationRecord, to: StationRecord, now: number): Extract<ReturnType<typeof tripQuote>, { kind: 'hop' }> | null {
  const quote = tripQuote(asEnd(from), asEnd(to), { stations: listStations(), now, modulesOf: () => 1 });
  return quote.kind === 'hop' ? quote : null;
}
const hopOf = ({ here, there }: Ends, now: number): ReturnType<typeof hopBetween> => (here.station && there ? hopBetween(here.station, there, now) : null);

/** The gate of the module that a ship of the player's would dock at: a free one first, and one
 *  that takes ships by permission last. Null where it has none that takes them; undefined where
 *  it has none at all. */
function gateFor(doc: Y.Doc, shipRoomId: string): { gate?: number; asks: boolean } | null | undefined {
  // (A door with another module on it for good is no gate any more.)
  const ports = dockPortsIn(doc).map(({ doorId, gate }) => ({ gate, access: gateAccessIn(doc, doorId, getIdentityPub() ?? undefined, shipRoomId), door: readDoorFrom(doc, doorId) }))
    .filter(({ door }) => !door?.paired || isBerthDoor(door));
  if (ports.length === 0) return undefined;
  const opens = ports.filter(({ access }) => gateAdmits(access, shipRoomId));
  const pick = opens.find(({ door }) => !door?.paired) ?? opens[0];
  const asks = pick ?? ports.find(({ access }) => access.access === 'pass');
  return asks ? { ...(asks.gate !== undefined ? { gate: asks.gate } : {}), asks: !pick } : null;
}

function shipWay(ends: Ends, now: number): ShipWay {
  const { doc, here, there } = ends;
  if (doc && isShipIn(doc)) return { kind: 'ship' };
  if (!here.station) return { kind: 'no start' };
  if (!there) return { kind: 'unknown' };
  if (stationInTransit(there, now)) return { kind: 'moving' };
  if (planetOf(there) !== planetOf(here.station)) return { kind: 'planet' };
  const gate = doc && gateFor(doc, here.roomId);
  if (!gate) return { kind: gate === null ? 'closed' : 'no gate' };
  const hop = hopOf(ends, now);
  if (!hop) return { kind: 'no window' };
  return { kind: 'hop', fuel: hop.fuel, waitMs: hop.departAt - now, flightMs: hop.arriveAt - hop.departAt, ...gate, planned: planTo(there) !== undefined };
}

// ── By ferry ─────────────────────────────────────────────────────────────────

interface Known {
  ferry: DepartureFerry;
  text: string;
  walk: RouteWalkCache;
}

/** The ferries of the last look, which are the same objects as long as nothing is new of them: so
 *  nobody walks through all of a timetable once a second (pilotRoute.ts RouteWalkCache). */
let known: ReadonlyMap<string, Known> = new Map();

/** Every ferry that one of these rooms knows of, as the latest news of it has it. */
function ferriesOf(rooms: Iterable<string>, copyOf: TravelHere['copyOf'], now: number): Known[] {
  const all = new Map<string, DepartureFerry>();
  for (const roomId of new Set(rooms)) {
    const doc = copyOf(roomId);
    for (const ferry of doc ? departureFerriesIn(doc.getMap(DEPARTURES_MAP), now) : []) {
      const was = all.get(ferry.shipRoomId);
      if (!was || departureRouteNewer(ferry, was)) all.set(ferry.shipRoomId, ferry);
    }
  }
  known = new Map([...all].map(([ship, ferry]) => {
    const [was, text] = [known.get(ship), JSON.stringify(ferry)];
    return [ship, was?.text === text ? was : { ferry, text, walk: {} }];
  }));
  return [...known.values()];
}

/** Does the ferry stop at its gate in this module with nobody aboard, as that one's own copy has it? */
function stopsAt(doc: Y.Doc, { shipRoomId, shipPort, from: { doorId, anyGate } }: FerryRide): RideFacts['stops'] {
  const gates = autoFerryGatesIn(doc);
  if (!gates) return undefined;
  const isLetIn = gates.some(({ doorId: id, policy }) => (anyGate || id === doorId)
    && gateAdmits({ access: policy.gateAccess ?? 'open', ...(policy.reservedFor ? { reservedFor: policy.reservedFor } : {}) }, shipRoomId, false));
  if (!isLetIn) return 'no';
  return ferryBerthingIn(readAllDoorsFrom(doc), shipRoomId, shipPort, ferryBerthIn(doc, shipRoomId)) ? 'yes' : 'not yet';
}

/** What is known of the gate where one gets on. */
function gateFacts(ride: FerryRide, { here, atlas }: Ends): Pick<RideFacts, 'module' | 'stops'> {
  const { roomId } = ride.from;
  const doc = here.copyOf(roomId);
  const stops = doc && stopsAt(doc, ride);
  return {
    ...(roomId === here.roomId ? {} : { module: atlas[roomId]?.name || 'another module' }),
    ...(stops ? { stops } : {}),
  };
}

function ridesTo(ends: Ends, now: number): RideFacts[] {
  const { here, target, doc, atlas, rooms } = ends;
  if (!here.station) return [];
  const mine = here.station.welcomeRoomId || here.roomId;
  const beside = atlasComponent(readAtlas(), here.roomId);
  const [isMine, isTheirs] = [sameStationReader(), sameStationReader(directoryStationFor, (roomId) => (doc ? withSharedAtlasOf(doc, atlas, roomId) : atlas))];
  return ridesInOrder(ferriesOf([here.roomId, target.roomId, ...beside, ...rooms], here.copyOf, now).map(({ ferry, walk }) => ferryRide(ferry, {
    isHere: (stop) => isMine(stop, here.roomId) || isMine(stop, mine),
    isThere: (stop) => isTheirs(stop, target.roomId),
    docks: here.docks.get(ferry.shipRoomId),
  }, now, walk))).map((ride) => ({ ...ride, ...gateFacts(ride, ends) }));
}

// ── The plan ─────────────────────────────────────────────────────────────────

/** Is the player in it, or may they walk there? */
function nearOf({ target, here, rooms, there, atlas }: Ends): TravelFacts['near'] {
  if (target.roomId === here.roomId) return 'here';
  if (rooms.has(here.roomId) || (there !== null && there.welcomeRoomId === here.station?.welcomeRoomId)) return 'joined';
  const beside = here.station ? atlasComponent(readAtlas(), here.roomId) : new Set([here.roomId]);
  const isDocked = here.docks.has(target.roomId)
    || [...beside].some((roomId) => Object.values(atlas[roomId]?.doors ?? {}).some((door) => door.targetRoomId === target.roomId && isBerthDoor(door)));
  return isDocked ? 'docked' : null;
}

export function travelFacts(target: TravelTarget, here: TravelHere, now = Date.now()): TravelFacts {
  const ends = endsOf(target, here, now);
  const { doc, there } = ends;
  // (No clone goes by what an old copy says of the vat.)
  const vat: VatAnswer = target.reach === 'answered' && doc ? beamTerms(doc, target.roomId, now) : target.reach === 'asking' ? 'asking' : 'silent';
  return {
    name: target.name,
    station: there && { name: givenName(there.welcomeRoomId, there.name), planet: planetById(there.planetId).name },
    near: nearOf(ends),
    reach: target.reach,
    isKnown: doc !== undefined,
    rides: ridesTo(ends, now),
    ship: shipWay(ends, now),
    vat,
    isOfficial: isOfficialRoom(target.roomId),
    stays: here.stays,
  };
}

/** The plan on the phone that goes to a station from wherever the ship is, or undefined. */
export function planTo(there: Pick<StationRecord, 'id'>): FlightPlan | undefined {
  const id = portableStationId(there.id);
  return listPlans().find((plan) => plan.anyStart === true && plan.to.id === id);
}

/** The station that a ship can fly to for that is on the list of this game from now on, with its gates, or
 *  undefined where there is none. */
function listThere(ends: Ends, now: number): StationRecord | undefined {
  const { target, rooms, doc } = ends;
  if (!doc || shipWay(ends, now).kind !== 'hop') return undefined;
  // A game that was there before knows it as it was then, and its ship would look for the gates of
  // that day.
  learnStation(rooms, doc, now);
  const gates = dockGatesIfCompleteIn(doc);
  if (gates) noteGatesInAtlas(target.roomId, gates);
  // (Around a planet that is full of stations it isn't listed all the same, and no helm goes there.)
  return listedOf(rooms);
}

/** 🚕 ASK FOR A RIDE: that station, by its welcome room, for RIDES in PLANS (ridesApp.ts). Null where no ship can fly
 *  there, or where this game can't list it with a gate. */
export function rideThere(target: TravelTarget, here: TravelHere, now = Date.now()): string | null {
  const there = listThere(endsOf(target, here, now), now);
  return there && hasGate(there) ? there.welcomeRoomId : null;
}

/** PLAN ROUTE: the flight there is in PLANS on the phone from now on, and the station is on the
 *  list of every helm of this game. False where there is none to fly. */
export function planRoute(target: TravelTarget, here: TravelHere, now = Date.now()): boolean {
  const ends = endsOf(target, here, now);
  const there = listThere(ends, now);
  if (!here.station || !there) return false;
  const plan = planBetween(here.station, there, here.playerName, now, [givenName(here.roomId, ends.atlas[here.roomId]?.name), target.name]);
  return plan !== null && savePlan(plan);
}

/** The plan of the flight from one of these to the other, from wherever the ship is: in place of the one that there is
 *  already. Null where there is none to fly. `rooms`: what a station without a name goes by. */
export function planBetween(from: StationRecord, to: StationRecord, by: string, now: number, rooms: readonly (string | undefined)[] = []): FlightPlan | null {
  const hop = hopBetween(from, to, now);
  const end = (station: StationRecord, room: string | undefined): FlightPlanEnd =>
    ({ kind: 'station', id: portableStationId(station.id), name: givenName(station.welcomeRoomId, station.name) || room || station.name, planetId: station.planetId });
  return hop && {
    v: 1,
    id: planTo(to)?.id ?? newPlanId(),
    made: now,
    by: by.slice(0, 48),
    from: end(from, rooms[0]),
    to: end(to, rooms[1]),
    mode: 'hop',
    fuel: hop.fuel,
    dvKmS: hop.deltaVKmS,
    flightMs: hop.arriveAt - hop.departAt,
    anyStart: true,
  };
}
