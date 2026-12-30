/**
 * 🚏🤖⚓ Gate keeper — a station docks a scheduled ferry with nobody aboard
 * (robot pilot routes, open choice 8, step 1; Dorkmo, 2026-09-27: "can we
 * build in auto accept logic into the docks to allow empty docking?").
 *
 * A route ferry is docked and cast off by its own keeper (routeKeeper.ts),
 * which runs in the games of the people aboard. With nobody aboard, nothing
 * docks it: the timetable flies it past every stop (the boards say NOT
 * DOCKED), and a ferry left docked stays there (DELAYED) until a rider
 * boards. A gate whose owner turned on AUTO-DOCK (doorPolicy `autoFerry`, the
 * gate line of the door panel) lets the STATION do it instead.
 *
 * Every game standing in a room with an auto-dock gate runs this keeper once a
 * second (main.ts's 1 Hz watch), and so does the background program of a
 * computer that has the room, whoever is in it (ferryNodeEntry.ts). It reads
 * the ferries that call at the room from the room's own departures map
 * (departuresDoc.ts, what the boards read), works out each one's timetable as
 * the board does, and near an arrival or a departure here opens a background
 * session to the FERRY's room (roomSession.ts). In that session it reads the
 * ferry's own route, checkpoints and doors, the ones its riders' keepers read,
 * and runs their decision on them (routeKeeper.keeperStep). It acts only on
 * this room's auto-dock gates:
 *
 *   keeperStep says       the gate keeper
 *   ───────────────       ───────────────
 *   dock                  DOCKS the ferry's route port at a free auto-dock
 *                         gate that admits it (open, or reserved for it) and
 *                         where its module would not overlap another of the
 *                         station (as a DOCK checks): the stop's own gate
 *                         first, another only when the stop allows a gate
 *                         change. GATE_DOCK_DEFER_MS after the arrival, so a
 *                         rider's keeper goes first. Nothing at a stop whose
 *                         station has left the orbit the route copied of it
 *                         (routeKeeper.stopStationMoved): riders skip it.
 *   cast off              UNDOCKS the ferry from this room's gate,
 *                         GATE_CAST_OFF_DEFER_MS after the departure (inside
 *                         the keeper's CAST_OFF_LATE_MS, so the leg stands).
 *                         A dock anywhere else is not this keeper's.
 *   write end-hold,       for a dock one of this room's auto-dock gates
 *     restart, anchor     holds: writes that checkpoint into the ferry's
 *                         ship map and, once the ferry's room acknowledges
 *                         it, publishes the ferry to every stop's board it
 *                         can reach (a restart is a ferry found docked after
 *                         its departure: its stay starts again)
 *   write dig             ⛏️ how long the ferry's robots dig at its next stop,
 *                         among the rocks, as it leaves this room's gate:
 *                         there may be no gate there, and nobody (digStop.ts)
 *   anything else         nothing: holds and skips are its riders' to write
 *
 * ⛏️ In that session it also keeps the book of the ferry's mining robots, and has
 * them empty their hoppers (robotDigDoc.ts, hoppers.ts), which the game of anybody
 * aboard does otherwise. 🔧 So it does with the robots that are being built aboard:
 * they are ready in time (robotDoc.ts finishRobotsIn).
 *
 * ─── Docking from the station side ───────────────────────────────────────────
 *
 * A dock has two records, one in each room. This keeper writes the GATE's
 * first (a claim on the berth, in the room it stands in), waits for
 * concurrent claims to settle, then the FERRY's in the session, through the
 * same far-room decision a ship's DOCK uses (farDoorWrite.applyFarDockRequest:
 * compare-and-swap on the port's record), acknowledged by the node and
 * checked again after a settle window (berthAfterSettle). Writing the gate
 * first means a rider's DOCK crossing it meets the claim at the gate and
 * JOINS it (docking.ts redockPortAnswer's `superseded` rule), so both ends
 * hold one stamp. A refused or lost ferry side takes the claim back, as does
 * a gate whose AUTO-DOCK is switched off (or that stops admitting the ferry)
 * while its claim settles, or a station move, a tow or this room's flight
 * that starts meanwhile, or this station found gone from where it orbited as
 * the dock began (by the moves the ferry's room holds, learned as a far write
 * learns them), or a DEPART begun at the ferry's helm meanwhile (its shared
 * cast-off hold, or once that has ended, the route it paused or the stay it
 * left); once the ferry's side has docked too, such a gate has the
 * dock withdrawn at both ends. The gate is read again before the
 * dock counts, or before it takes a crossing DOCK's stamp: another game may
 * have written over the claim while the ferry's side was asked, and then the
 * gate keeps what it holds and the keeper's next look settles the ferry's
 * port. A cast-off writes both ends in the same tick: the ferry's port
 * remembers the gate, and the gate remembers the ferry (unless a move the
 * ferry's room holds keeps its port docked: then the gate keeps its end too).
 * Nothing is written to the gate once the keeper has reset (the player left,
 * even if they came straight back). While a DEPART casts the ferry off under
 * the shared hold (shipDoc.ts readCastOffHold), the keeper takes no step of
 * its own, and a dock of its own under way gives way as above: that DEPART
 * has the docks until it ends.
 *
 * The gate's record needs the ferry's address and its port's pose (the far
 * wall and lateral): both come from a record in this room that names the
 * ferry through its route port (ferryBerthingIn): a dock made here before,
 * live or remembered, by a door or in the room's notes (ferryBerths.ts: a
 * door forgets the ferry as soon as another ship docks there, so the keeper
 * notes each ferry that calls). So a ferry docks automatically at a station
 * once it has docked in that room with someone aboard (a gate change to any
 * free auto-dock gate of the room included). The keeper docks and casts off
 * only while the ferry's own route names the port that the departures entry
 * here names: a newer route on another port waits until this board has heard
 * of it (the session tells it).
 *
 * ─── Keeping the two ends agreeing ───────────────────────────────────────────
 *
 * The ferry's doors are what its timetable reads, so the gate follows the
 * ferry (gateFixes), checked before every step. A dock the ferry's port holds
 * to an auto-dock gate is taken by the gate too (a far write that never landed
 * here, the walk-through mirror's job) where the keeper could dock the ferry
 * itself (the gate admits it, and its module would overlap no other there),
 * once this room is not in flight; at any other gate the keeper watches, the
 * ferry's port lets go of it once it has held it alone for GATE_STALE_MS.
 * While a station move or a tow locks the docks (one this game knows, or one
 * the ferry's room holds that this game has not heard of yet, which it then
 * learns), nothing is fixed at either end: every ship docked rides along, and
 * none leaves or joins. A dock the gate holds that the ferry has provably let
 * go (its port undocked after it, or docked elsewhere since) or has not held
 * for GATE_STALE_MS is let go at the gate; an undock made at the gate after
 * the ferry's dock reaches the ferry; and a gate that has taken another
 * pairing, or whose port was taken off since, keeps what it holds while the
 * ferry's port lets go. A claim at a gate that the keeper has not yet seen the
 * ferry's port hold, a dock its port holds alone, or a gate that let go of the
 * ferry before its port was seen to, keeps a session open until the two ends
 * agree, whatever the route does (paused, ended or finished). So does what the
 * keeper left under way at a gate whose AUTO-DOCK is switched off since: it is
 * settled there, but nothing new is docked or cast off at that gate. A fresh
 * keeper (a reload, or the player came in) reads once the doors of each ferry
 * it can name whose timetable brings no session (no gate here admits it, or
 * its route is paused, ended or finished), so a dock its port holds alone is
 * found there too. Any other door here holding a dock that names the route
 * port of a ferry calling here is watched as a gate switched off since, until
 * a session has seen both ends hold it, whether or not a gate here docks
 * automatically now: a claim a keeper left at a gate switched off as it
 * settled (it reset before it could take it back: the player left) is let
 * go once held GATE_STALE_MS, and a dock both ends hold is left to people.
 * Any other door here that let go of such a ferry by its route port (a dock
 * tombstone) has the ferry's doors read once too, by a fresh keeper, whether
 * or not a gate here docks automatically now: a cast-off or a release whose
 * keeper reset before the ferry's room acknowledged it (the gate switched off
 * since) left its port holding the dock that door let go of, and the port
 * lets go too; nothing else is done there. A
 * write to the ferry's room that is never acknowledged hangs its session up,
 * so nothing is read from a doc the room may never hold: a fresh session reads
 * what the room does hold (at once, then backing off while acknowledgments
 * keep failing), and what is missing is written again; a checkpoint never
 * acknowledged is told to every stop once a session reads what the room
 * holds, and so is any route news a session finds this board lacks (a
 * keeper that wrote it may have reset before it was acknowledged), while
 * tanks only this board has wrong are told only here. The keeper watches
 * each ferry by its route port: when
 * the entry here stops calling here by that port (a newer route leaves this
 * room out or calls by another port, or the capped departures map evicts it),
 * what it left under way is still settled, by that port and the address it
 * last dialled, before it forgets the ferry.
 *
 * ─── Limits (v1) ─────────────────────────────────────────────────────────────
 *
 * A computer must be on that has the gate's room and the ferry's. Only stops
 * whose berth room is this room. Only gates open to all or reserved for the
 * ferry: a gate for granted captains admits people, and a ferry with nobody
 * aboard has no key. A station move under way, or this room in flight, docks
 * nothing. Nor is anything done while this room's gates or doors, or the
 * ferry's doors, are more than a look reads (a peer may have flooded them): a
 * gate or a dock left out could be the one a step is about. A door address
 * longer than MAX_DOOR_ADDRESS_LEN names no room (each address is decoded
 * once), and while this room's own address is longer, no session is held.
 *
 * Pure decisions (ferryBerthingIn, berthToNote, dockableGates, stationLook,
 * gateSessionWanted, ferryLook, gateMove, gateFixes) over the departures
 * entry, this room's records and the ferry's doc; the two-ended writes
 * (stationDock, stationCastOff) over a session; and a thin loop
 * (createGateKeeper). Pinned by gateKeeper.test.ts.
 */

import * as Y from 'yjs';
import { dockChain, isDockChain } from './adapter';
import type { FarDockRequest } from './docking';
import {
  berthMemoryFrom,
  classifyDockPort,
  gateAdmits,
  stampAfter,
  type DockPortState,
  type NearEnd,
} from './dockRules';
import { ferryDocksHere, type BoardDock } from './departuresBoard';
import { MAX_CAPACITY, publishRoomOrder, type DepartureFerry, type DeparturesPublish } from './departuresDoc';
import type { DoorWall } from './doorLayoutDoc';
import { dockPortFlagIn, takesGuestsIn, type GateAccess } from './doorPolicy';
import {
  buildDoorPairing,
  buildDoorTombstone,
  readDoorFrom,
  type DoorPairing,
  type DoorRecord,
  type DoorTombstone,
} from './doorsDoc';
import { awaitsDigEntry, digEntry, digStayOf } from './digStop';
import { applyFarDockRequest, berthAfterSettle } from './farDoorWrite';
import { freshLoaderMemory, isBusyAt, isFullAt, loaderAt, loaderWants, type LoaderMemory } from './gateLoader';
import { emptyHoppers } from './hoppers';
import { MAX_DOOR_ADDRESS_LEN, SHIP_MAP, ferryTimetableIn, roomOf, tankCapacityIn } from './ferryDoc';
import {
  GUARD_BAND_MS,
  createRouteWalkCache,
  isRouteRunning,
  routeFlightAt,
  type LiveDockAt,
  type RouteFlight,
  type RouteWalkCache,
} from './pilotRoute';
import {
  KEEPER_RETRY_MAX_MS,
  KEEPER_RETRY_MS,
  awakeSince,
  directoryStationFor,
  keeperMemoryAt,
  keeperStep,
  mayBeOld,
  newestTimedStay,
  standingHold,
  stayHasDock,
  stayResumed,
  stopStationMoved,
  type KeeperDocks,
  type KeeperMemory,
  type KeeperPassDeps,
  type KeeperPort,
  type KeeperStep,
  type KeeperView,
} from './routeKeeper';
import {
  checkpointToWire,
  endedRunIn,
  routeIn,
  routeToWire,
  writeRouteCheckpointIn,
  type RouteCheckpoint,
  type RouteStop,
  type ShipRoute,
} from './shipRoute';
import { tendRobotDigIn } from './robotDigDoc';
import { finishRobotsIn } from './robotDoc';
import { ROOM_SESSION_OPEN_MS } from './roomSession';
import { castOffHoldIn } from './shipDoc';
import { rememberMovesIn, roomDocLockedByMove } from './stationMove';

// ── Constants ────────────────────────────────────────────────────────────────

/** A dock starts no sooner than this after the arrival: a rider's keeper
 *  docks at once, and its far write may take a few seconds to land here. */
export const GATE_DOCK_DEFER_MS = 8_000;
/** A cast-off at the departure waits this long for a rider's keeper (its own
 *  is at the departure), well inside routeKeeper.CAST_OFF_LATE_MS. */
export const GATE_CAST_OFF_DEFER_MS = 3_000;
/** A session to the ferry opens this long before its arrival here, so it is
 *  ready to dock it however short the stay, and before its departure from
 *  here, so it is ready to cast off on time (well before the keeper's
 *  CAST_OFF_LATE_MS after the departure would restart the stay instead): a
 *  whole open (roomSession's deadline) and a quarter minute to spare. */
export const GATE_PRE_DIAL_MS = ROOM_SESSION_OPEN_MS + 15_000;
/** A session still wanted is replaced by a fresh one after this long (one
 *  whose transport died says nothing), except around the ferry's call here
 *  (callClose), when a fresh dial could miss the dock or the cast-off. */
export const GATE_SESSION_MAX_MS = 3 * 60_000;
/** The first wait after a dial that failed (or a session that closed),
 *  doubling to GATE_REDIAL_MAX_MS. */
export const GATE_REDIAL_MS = 30_000;
export const GATE_REDIAL_MAX_MS = 5 * 60_000;
/** A dock one end has held alone for this long is let go: the gate's, or
 *  the ferry's port's at a gate that may not take it (a far session's whole
 *  deadline: any DOCK still under way has ended by then). */
export const GATE_STALE_MS = 60_000;
/** How long a dock waits for concurrent claims to arrive (farDoorWrite's). */
export const GATE_SETTLE_MS = 1_500;
/** How long the node may take to acknowledge a write. */
export const GATE_ACK_MS = 5_000;
/** ⛏️ So long after a ferry has left for the rocks its session stays open, for whoever is to write
 *  down how long it digs there. */
export const GATE_DIG_MS = 60_000;

/** How much longer than a game's keeper another one waits, in ms, before it
 *  docks, casts off and writes a checkpoint: the background program's
 *  (ferryNodeEntry.ts), so that a player who is there does it. */
export interface GateKeeperLater {
  dock: number;
  castOff: number;
  write: number;
}
const NO_LATER: GateKeeperLater = { dock: 0, castOff: 0, write: 0 };

// ── What this room knows ─────────────────────────────────────────────────────

/** dockRules.holdsDockTo's test, with the address read as roomOf reads it:
 *  both rooms' door records are peer-written, and one whose address does not
 *  parse, or is longer than the keeper reads, holds no dock here. */
function holdsDock(record: DoorRecord | undefined, near: NearEnd): boolean {
  return record?.paired === true && isDockChain(record.segments)
    && record.farDoor === near.doorId && roomOf(record.connectedRoomAddress) === near.roomId;
}

/** One of this room's auto-dock gates, as the keeper reads it. */
export interface GateView {
  doorId: string;
  /** Its gate number, when it has one. */
  gate?: number;
  /** Who it admits (doorPolicy gateAccess; absent = open). */
  access?: GateAccess;
  reservedFor?: string;
  /** Its record in this room's doors map. */
  record: DoorRecord | undefined;
  /** Its AUTO-DOCK is off since this keeper last had business there: only
   *  what it left under way is settled (gateFixes takes no new dock here). */
  retired?: true;
  /** A door that let go of the ferry (a dock tombstone naming its route
   *  port) that this keeper knows no business at: the ferry's port is only
   *  let go there when it still holds the dock this door let go of after it
   *  (a cast-off or a release of a keeper that reset before the ferry's room
   *  acknowledged it). Nothing else is done there. */
  letGo?: true;
}

/** Is `farDoor` (a record's far door, or its dock memory's) the ferry's
 *  route port? An older writer's record names none, and then reads as it, as
 *  the boards and dockRules read it. */
const namesPort = (farDoor: string | undefined, shipPort: string): boolean => !farDoor || farDoor === shipPort;

/** Does this record hold a DOCK to the ferry's route port? */
export function holdsFerry(rec: DoorRecord | undefined, shipRoomId: string, shipPort: string): rec is DoorPairing {
  return !!rec && rec.paired === true && isDockChain(rec.segments)
    && roomOf(rec.connectedRoomAddress) === shipRoomId && namesPort(rec.farDoor, shipPort);
}

/** What a gate's record needs to name the ferry: an address that reaches its
 *  room, and its route port's pose. */
export interface FerryBerthing {
  address: string;
  farWall?: DoorWall;
  farLateral?: number;
}

/** The newest of these records that names the ferry through its route port,
 *  and when it was written (ferryBerthingIn). Pure. */
function newestBerthing(
  records: Iterable<DoorRecord>,
  shipRoomId: string,
  shipPort: string,
): { at: number; b: FerryBerthing } | null {
  let best: { at: number; b: FerryBerthing } | null = null;
  const take = (at: number, address: string, farWall?: DoorWall, farLateral?: number): void => {
    if (best && best.at >= at) return;
    best = {
      at,
      b: { address, ...(farWall ? { farWall } : {}), ...(farLateral !== undefined ? { farLateral } : {}) },
    };
  };
  for (const rec of records) {
    if (rec.paired) {
      if (!holdsFerry(rec, shipRoomId, shipPort)) continue;
      take(rec.dockedAt ?? 0, rec.connectedRoomAddress, rec.farWall, rec.farLateral);
    } else if (rec.dock && namesPort(rec.dock.farDoor, shipPort) && roomOf(rec.retiredAddress) === shipRoomId) {
      take(rec.dock.undockedAt, rec.retiredAddress, rec.dock.farWall, rec.dock.farLateral);
    }
  }
  return best;
}

/**
 * The newest record of this room that names the ferry through its route
 * port (an unnamed far door included, as holdsFerry reads it): a dock to it,
 * a dock tombstone that remembers it, or the room's `note` of its last dock
 * (ferryBerths.ts: a door remembers only the ship that was there last). Null
 * when there is none (the ferry never docked in this room with someone
 * aboard): then nothing here can address it or pose its port. Pure.
 */
export function ferryBerthingIn(
  doors: ReadonlyMap<string, DoorRecord>,
  shipRoomId: string,
  shipPort: string,
  note?: DoorRecord,
): FerryBerthing | null {
  return newestBerthing(note ? [...doors.values(), note] : doors.values(), shipRoomId, shipPort)?.b ?? null;
}

/** What the room should note of the ferry's last dock: what its doors say of
 *  it now, where that is newer than the note and not the same. Null: nothing.
 *  Pure. */
export function berthToNote(
  doors: ReadonlyMap<string, DoorRecord>,
  shipRoomId: string,
  shipPort: string,
  note?: DoorRecord,
): DoorTombstone | null {
  const last = newestBerthing(doors.values(), shipRoomId, shipPort);
  const noted = newestBerthing(note ? [note] : [], shipRoomId, shipPort);
  if (!last || (noted && (noted.at >= last.at || JSON.stringify(noted.b) === JSON.stringify(last.b)))) return null;
  const { address, farWall, farLateral } = last.b;
  // (An older writer's dock has no stamp, and a memory without one is none.)
  return buildDoorTombstone(address, { farDoor: shipPort, farWall, farLateral, undockedAt: Math.max(1, last.at) });
}

/** Does the gate admit the ferry (open, or reserved for it)? A gate for
 *  granted captains admits people, and nobody is aboard. */
function admitsFerry(g: GateView, shipRoomId: string): boolean {
  return gateAdmits(
    { access: g.access ?? 'open', ...(g.reservedFor ? { reservedFor: g.reservedFor } : {}) },
    shipRoomId,
    false,
  );
}

/**
 * The auto-dock gates the ferry may dock at for this stop, in order: free
 * (no live pairing) and admitting it; the stop's own gate first, then — only
 * when the stop allows a gate change — the others by gate number. Pure.
 */
export function dockableGates(gates: readonly GateView[], stop: RouteStop, shipRoomId: string): GateView[] {
  const { berth } = stop;
  if (!berth) return [];
  const free = gates.filter((g) => g.record?.paired !== true && admitsFerry(g, shipRoomId));
  const own = free.filter((g) => g.doorId === berth.farDoor);
  if (!berth.anyGate) return own;
  const rest = free
    .filter((g) => g.doorId !== berth.farDoor)
    .sort((a, b) => (a.gate ?? Infinity) - (b.gate ?? Infinity) || (a.doorId < b.doorId ? -1 : a.doorId > b.doorId ? 1 : 0));
  return [...own, ...rest];
}

/** This room's pairings to the ferry, as the board reads them. */
export function boardDocksOf(
  doors: ReadonlyMap<string, DoorRecord>,
  shipRoomId: string,
  gates: Readonly<Record<string, number>> = {},
): BoardDock[] {
  const out: BoardDock[] = [];
  for (const [doorId, rec] of doors) {
    if (rec.paired !== true || !rec.connectedRoomAddress) continue;
    if (rec.transient !== true && !isDockChain(rec.segments)) continue;
    if (roomOf(rec.connectedRoomAddress) !== shipRoomId) continue;
    const d: BoardDock = { dockedAt: typeof rec.dockedAt === 'number' && Number.isFinite(rec.dockedAt) ? rec.dockedAt : 0 };
    if (gates[doorId] !== undefined) d.gate = gates[doorId];
    if (rec.farDoor) d.farDoor = rec.farDoor;
    out.push(d);
  }
  return out;
}

// ── The station's view: when to look closer ─────────────────────────────────

/** A ferry as this room's departures map has it, worked out like a board. */
export interface StationLook {
  /** Its timetable, with this room's docks as the live dock (null: none). */
  f: RouteFlight | null;
  /** This room's newest pairing to it, or null. */
  dockedAt: number | null;
  /** Its stay is at a stop whose berth room is this room. */
  atHere: boolean;
  /** Bound for a stop of this room next (in flight there, or due to leave
   *  the stop before it): the stay it makes here, as the timetable has it on
   *  arrival (a stop it passes, or where its route ends, shows). Else null. */
  inbound: RouteFlight | null;
  /** ⛏️ It has left here for the rocks, to dig there, and nobody has written down
   *  for how long. */
  toDig: boolean;
}

/** The ferry's timetable as this room sees it (departuresBoard.ferryRow's
 *  reading, with this room alone as "here"). `aheadCache` walks to its
 *  arrival here (its own: that walk's clock runs ahead of `cache`'s). Pure. */
export function stationLook(
  ferry: DepartureFerry,
  roomId: string,
  docks: readonly BoardDock[],
  now: number,
  cache?: RouteWalkCache,
  aheadCache?: RouteWalkCache,
): StationLook {
  const route = ferry.route;
  const isHere = (s: RouteStop | undefined): boolean => !!s && s.berth?.roomId === roomId;
  const { at, held } = ferryDocksHere(docks, route.shipPort);
  const liveDock: LiveDockAt = Object.assign(
    (s: RouteStop) => (at !== null && isHere(s) ? at : null),
    { held },
  );
  const f = isRouteRunning(route) ? routeFlightAt(route, ferry.checkpoints, liveDock, now, ferry.capacity, cache) : null;
  let inbound: RouteFlight | null = null;
  if (
    f && !f.paused && f.ended === null && f.arrivesAt !== null && isHere(route.stops[f.nextStopIndex])
    && (f.status === 'in-flight' || (!isHere(route.stops[f.stopIndex]) && !f.holding && !f.overdue))
  ) {
    const a = routeFlightAt(route, ferry.checkpoints, liveDock, f.arrivesAt, ferry.capacity, aheadCache);
    if (a && a.status === 'docked' && isHere(route.stops[a.stopIndex])) inbound = a;
  }
  return { f, dockedAt: at, atHere: !!f && f.status === 'docked' && isHere(route.stops[f.stopIndex]), inbound,
    toDig: !!f && f.status !== 'docked' && isHere(route.stops[f.stopIndex]) && awaitsDigEntry(route, ferry.checkpoints, f),
  };
}

/** The tanks' capacity a station look plans the ferry's timetable with, to
 *  decide only when a session is wanted (each action reads the ferry's own
 *  doc): what a session last read there (`read`), or the board's copy when
 *  that is more (tanks fitted since). Before any session has read it, the
 *  most a departures entry may carry: a board's copy that is stale or
 *  forged low would end the route for fuel ahead of a call here, and no
 *  session would ever open to read the tanks its room holds. Pure. */
export function lookCapacity(board: number, read: number | null): number {
  return read === null ? MAX_CAPACITY : Math.max(board, read);
}

/**
 * Is a session to the ferry wanted now? Docked here: when its stay has moved
 * on (a cast-off to make, or a dock left over), a hold is to end, or its
 * departure is GATE_PRE_DIAL_MS away. Not docked here: from GATE_PRE_DIAL_MS
 * before its arrival at a stop of this room (look.inbound), so a session is
 * ready to dock it however short the stay, until the guard band before its
 * departure (not a stay it passes, nor a route that has ended or is paused).
 * ⛏️ And for a while after it has left for the rocks (toDig). Pure.
 */
export function gateSessionWanted(look: StationLook, now: number): boolean {
  const f = look.f;
  if (!f || f.paused) return false;
  if (look.dockedAt !== null) {
    if (!look.atHere || f.holding) return true;
    if (f.ended !== null || f.departsAt === null) return false;
    return now >= f.departsAt - GATE_PRE_DIAL_MS;
  }
  if (look.toDig && f.departedAt !== undefined && now < f.departedAt + GATE_DIG_MS) return true;
  const a = look.inbound;
  if (a) return !a.skipped && a.ended === null && f.arrivesAt !== null && now >= f.arrivesAt - GATE_PRE_DIAL_MS;
  if (!look.atHere || f.skipped || f.ended !== null) return false;
  if (f.departsAt !== null && now >= f.departsAt - GUARD_BAND_MS) return false;
  return f.holding || (f.stayStart !== null && now >= f.stayStart);
}

/** Is the ferry's call here close: its arrival (in the GATE_PRE_DIAL_MS
 *  before it), or its departure (GATE_PRE_DIAL_MS either side)? A session is
 *  then never recycled: neither the dock nor the cast-off may wait on a dial.
 *  Pure. */
export function callClose(look: StationLook, now: number): boolean {
  const arrives = look.inbound ? look.f?.arrivesAt ?? null : null;
  if (arrives !== null && now >= arrives - GATE_PRE_DIAL_MS) return true;
  const at = look.f?.departsAt ?? null;
  return look.atHere && at !== null && now >= at - GATE_PRE_DIAL_MS && now <= at + GATE_PRE_DIAL_MS;
}

// ── The ferry's own view (in the session) ────────────────────────────────────

/** What the ferry's doc says, as its riders' keepers read it. */
export interface FerryLook {
  view: KeeperView;
  /** The route port's record in the ferry's doors map. */
  port: DoorRecord | undefined;
  checkpoints: readonly RouteCheckpoint[];
}

function classify(rec: DoorRecord | undefined): DockPortState {
  try {
    return classifyDockPort(rec);
  } catch {
    return { kind: 'free' };
  }
}

/**
 * Everything keeperStep needs, read from the FERRY's doc: its route and
 * checkpoints, its live berth docks (each paired door that is a dock or a
 * guest berth: the timetable's live dock) and the flight they make
 * (ferryDoc.ferryTimetableIn), its route port. Every dock on a door other
 * than the route's port is `stuck`: this keeper may release none of them.
 * Null when no route runs unpaused there, or when its doors are more than a
 * look reads: a dock left out could be the one that holds the ferry, so the
 * keeper takes no step. Pure over the doc.
 */
export function ferryLook(o: {
  doc: Y.Doc;
  /** Its tanks' capacity (tankCapacityIn over the same doc). */
  capacity: number;
  now: number;
  /** Is a room part of a stop's station (routeKeeper.sameStationReader)? */
  sameStation: (stop: RouteStop, roomId: string) => boolean;
  memory: KeeperMemory | null;
  towing?: boolean;
  /** 🕰️ May this copy be an old one (routeKeeper.mayBeOld)? */
  old?: boolean;
  /** 📦 The ferry's room, to see whether it is full where it waits for that, and whether robots are at
   *  it. */
  room?: string;
  cache?: RouteWalkCache;
}): FerryLook | null {
  const read = ferryTimetableIn(o);
  if (!read || read === 'unread') return null;
  const { route, checkpoints, docks, flight: f } = read;
  const stop = route.stops[f.stopIndex];
  const next = route.stops[f.nextStopIndex];
  const portRec = readDoorFrom(o.doc, route.shipPort);
  const isPort = dockPortFlagIn(o.doc, route.shipPort) || (portRec?.paired === true && isDockChain(portRec.segments));
  const state = isPort ? classify(portRec) : null;
  const portRoom = state?.kind === 'docked' ? state.roomId : '';
  const atStop = !!portRoom && !!stop && o.sameStation(stop, portRoom);
  const port: KeeperPort = state
    ? {
        state: state.kind,
        // A DOCK or UNDOCK the ferry's riders run is theirs to know; the
        // compare-and-swap at each end settles a crossing.
        busy: false,
        atStop,
        atOtherStop: !!portRoom && !atStop && route.stops.some((s, i) => i !== f.stopIndex && o.sameStation(s, portRoom)),
      }
    : { state: 'missing', busy: false, atStop: false, atOtherStop: false };
  const kd: KeeperDocks = { atStop: null, atNext: null, elsewhere: 0, stuck: 0 };
  for (const d of docks) {
    if (stop && o.sameStation(stop, d.roomId)) kd.atStop = Math.max(kd.atStop ?? 0, d.dockedAt);
    else if (f.status !== 'docked' && next && o.sameStation(next, d.roomId)) kd.atNext = Math.max(kd.atNext ?? 0, d.dockedAt);
    else kd.elsewhere++;
    if (d.doorId !== route.shipPort) kd.stuck = (kd.stuck ?? 0) + 1;
  }
  return {
    view: {
      now: o.now,
      route,
      flight: f,
      port,
      docks: kd,
      hold: standingHold(checkpoints, f.legSeq),
      stayDock: stayHasDock(checkpoints, f.legSeq),
      stayResume: stayResumed(checkpoints, f.legSeq),
      towing: o.towing === true,
      anchorSeq: newestTimedStay(checkpoints, f.legSeq),
      old: o.old === true,
      full: o.room !== undefined && isFullAt(o.doc, o.room, route, f),
      busy: o.room !== undefined && isBusyAt(o.doc, o.room, route, f),
      dig: () => digEntry({ doc: o.doc, route, checkpoints, flight: f, now: o.now }),
      memory: keeperMemoryAt(o.memory, route.startedAt, f.legSeq),
    },
    port: portRec,
    checkpoints,
  };
}

// ── What the gate keeper does with a step ────────────────────────────────────

export type GateMove =
  | { kind: 'none'; why: 'idle' | 'defer' | 'not-here' | 'moved' | 'claimed' | 'no-gate' | 'not-ours' | 'renew' }
  /** Every gate the ferry may dock at would put it on top of another module
   *  here: the first of them, and the module. */
  | { kind: 'none'; why: 'overlap'; gate: GateView; module: string }
  /** Dock the ferry at this gate. */
  | { kind: 'dock'; gate: GateView }
  /** Cast the ferry off this gate. */
  | { kind: 'cast-off'; gate: GateView }
  /** Write this checkpoint into the ferry's ship map. */
  | { kind: 'write'; why: 'end-hold' | 'restart' | 'anchor' | 'stay-on' | 'dig'; entry: RouteCheckpoint };

const none = (why: Exclude<Extract<GateMove, { kind: 'none' }>['why'], 'overlap'>): GateMove => ({ kind: 'none', why });

/**
 * The gate keeper's part of a keeper step (the header's table). `near` gives
 * a gate's end of a dock (this room, its address, the gate and its pose).
 * Pure.
 */
export function gateMove(o: {
  step: KeeperStep;
  look: FerryLook;
  gates: readonly GateView[];
  /** Gates whose AUTO-DOCK is off since this keeper had business there
   *  (`retired`): nothing is docked, cast off or written for them, but a
   *  claim there still holds a dock back. */
  settling?: readonly GateView[];
  roomId: string;
  shipRoomId: string;
  near: (doorId: string) => NearEnd;
  /** The module the ferry would overlap docked at this gate (as a DOCK
   *  checks), or null. Default: none. */
  overlap?: (gate: GateView) => string | null;
  /** 🚚🎚️ Has the current stop's station left the orbit the route copied of
   *  it (routeKeeper.stopStationMoved)? Default: no. */
  moved?: boolean;
  later?: GateKeeperLater;
  now: number;
}): GateMove {
  const { step, look, now, later = NO_LATER } = o;
  const f = look.view.flight;
  switch (step.kind) {
    case 'idle':
      return none('idle');
    case 'write':
      // A renewal answers a hold this keeper saw the berth refuse: it never
      // writes holds.
      if (step.why === 'renew-hold') return none('renew');
      // ⛏️ How long it digs is written by whoever has it here, or here last.
      if (step.why === 'dig' && [f.stopIndex, ...(f.status === 'docked' ? [] : [f.nextStopIndex])].some((i) => look.view.route.stops[i]?.berth?.roomId === o.roomId)) {
        return { kind: 'write', why: step.why, entry: step.entry };
      }
      // The stay's entries are written for a dock one of this room's
      // auto-dock gates holds; a dock anywhere else is its maker's.
      if (!o.gates.some((g) => holdsDock(look.port, o.near(g.doorId)))) return none('not-ours');
      return { kind: 'write', why: step.why, entry: step.entry };
    case 'cast-off': {
      const gate = o.gates.find((g) => holdsDock(look.port, o.near(g.doorId)));
      if (!gate) return none('not-ours');
      if (step.why === 'departure' && f.departsAt !== null && now < f.departsAt + GATE_CAST_OFF_DEFER_MS + later.castOff) return none('defer');
      return { kind: 'cast-off', gate };
    }
    case 'dock': {
      const stop = look.view.route.stops[f.stopIndex];
      if (stop?.berth?.roomId !== o.roomId) return none('not-here');
      // 🚚🎚️ The station has left the orbit the route copied of it: the
      // timetable brought the ferry to where it was, out of every gate's
      // reach, and riders' keepers skip the stop (routeKeeper.runKeeperPass).
      // A dock here would carry the ferry across without a transfer.
      if (o.moved === true) return none('moved');
      // A gate's claim on the ferry its port does not hold is a DOCK under
      // way (a rider's, or this keeper's own unacknowledged one): it lands,
      // or the gate lets it go (gateFixes). Never a second dock beside it.
      if ([...o.gates, ...(o.settling ?? [])].some((g) => holdsFerry(g.record, o.shipRoomId, look.view.route.shipPort))) {
        return none('claimed');
      }
      if (f.stayStart !== null && now < f.stayStart + GATE_DOCK_DEFER_MS + later.dock) return none('defer');
      // The first that fits: a gate where the ferry would overlap another
      // module of the station is passed over, as a DOCK refuses it.
      let clash: { gate: GateView; module: string } | null = null;
      for (const gate of dockableGates(o.gates, stop, o.shipRoomId)) {
        const module = o.overlap?.(gate) ?? null;
        if (module === null) return { kind: 'dock', gate };
        clash ??= { gate, module };
      }
      return clash ? { kind: 'none', why: 'overlap', ...clash } : none('no-gate');
    }
  }
}

// ── Keeping the gate and the ferry agreeing ──────────────────────────────────

export type GateFix =
  /** The ferry's port holds a dock to this gate: the gate takes it too. */
  | { kind: 'join'; gate: string; record: DoorPairing }
  /** The gate holds a dock the ferry has let go: the gate lets go too. */
  | { kind: 'release-gate'; gate: string; record: DoorTombstone }
  /** The ferry's port holds a dock to this gate that the gate does not:
   *  the gate let go after it, holds another pairing, or may not take it.
   *  The ferry lets go. */
  | { kind: 'release-ferry'; gate: string; undockedAt: number };

/**
 * Where an auto-dock gate and the ferry's route port disagree, what makes the
 * gate follow the ferry (the header's "Keeping the two ends agreeing").
 * `heldFor` says how long this keeper has watched the gate hold its current
 * pairing, and `portHeldFor` how long it has watched the ferry's port hold a
 * dock (by its stamp) to a gate that does not hold it. A gate holding another
 * pairing keeps it, and a ferry's port that holds a dock to it lets go. A dock
 * the ferry's port holds alone is taken at the gate where the keeper's own
 * dock could be made (something here names the ferry, the gate is not
 * `retired` and admits it, and its module would overlap no other there), once
 * this room `mayPair`; elsewhere the port lets go of it once it has held it
 * GATE_STALE_MS. At a door that only let go of the ferry (`letGo`), an undock
 * there after the port's dock reaches the ferry, and nothing else is done.
 * While the docks are `locked` (a station move or a tow), nothing is fixed at
 * either end. Pure.
 */
export function gateFixes(o: {
  gates: readonly GateView[];
  port: DoorRecord | undefined;
  shipRoomId: string;
  shipPort: string;
  berthing: FerryBerthing | null;
  near: (doorId: string) => NearEnd;
  heldFor: (doorId: string, rec: DoorPairing) => number;
  portHeldFor: (doorId: string, dockedAt: number | undefined) => number;
  /** Does a station move or a tow lock the docks between this room and the
   *  ferry now (no DOCK or UNDOCK either side)? Then nothing is fixed.
   *  Default: no. */
  locked?: boolean;
  /** May this room take a pairing now (its own flight)? Default: yes. */
  mayPair?: boolean;
  /** The module the ferry would overlap docked at this gate, posed as
   *  `mine` (as a DOCK checks), or null. Default: none. */
  overlap?: (gate: GateView, mine: FerryBerthing) => string | null;
  now: number;
}): GateFix[] {
  const out: GateFix[] = [];
  const port = o.port;
  const join = (doorId: string, mine: FerryBerthing, x: number | undefined): GateFix => ({
    kind: 'join',
    gate: doorId,
    record: buildDoorPairing(mine.address, {
      segments: dockChain(),
      farDoor: o.shipPort,
      farWall: mine.farWall,
      farLateral: mine.farLateral,
      transient: true,
      ...(x !== undefined ? { dockedAt: x } : {}),
    }),
  });
  // A station move or a tow: every ship docked rides along, and none leaves
  // or joins until it arrives, so neither end is written.
  if (o.locked === true) return out;
  for (const g of o.gates) {
    const rec = g.record;
    if (g.letGo) {
      // A door that let go of the ferry after its port's dock: the ferry
      // lets go too. Anything else there is not this keeper's.
      const x = port?.paired === true ? port.dockedAt : undefined;
      if (holdsDock(port, o.near(g.doorId)) && rec?.paired === false && rec.dock && x !== undefined && rec.dock.undockedAt >= x) {
        out.push({ kind: 'release-ferry', gate: g.doorId, undockedAt: rec.dock.undockedAt });
      }
      continue;
    }
    if (port?.paired === true && holdsDock(port, o.near(g.doorId))) {
      const x = port.dockedAt;
      if (rec?.paired === true) {
        // The same dock under another stamp: the gate takes the ferry's.
        if (holdsFerry(rec, o.shipRoomId, o.shipPort)) {
          if (rec.dockedAt !== x) {
            out.push(join(g.doorId, { address: rec.connectedRoomAddress, farWall: rec.farWall, farLateral: rec.farLateral }, x));
          }
          continue;
        }
        // Another ship's dock, another door of the ferry's, or a gangway:
        // no dock may take the gate from it (dockRules.farDockPatch), so the
        // gate keeps it and the ferry's port lets go.
        out.push({ kind: 'release-ferry', gate: g.doorId, undockedAt: stampAfter(x, o.now) });
        continue;
      }
      // Nor is a plain tombstone (the gate's port taken off since, or a
      // gangway's end): the keeper makes no dock over it, and the ferry's
      // port lets go.
      if (rec && !rec.dock) {
        out.push({ kind: 'release-ferry', gate: g.doorId, undockedAt: stampAfter(x, o.now) });
        continue;
      }
      // The gate let go after the ferry's dock: the ferry lets go too.
      if (rec?.dock && x !== undefined && rec.dock.undockedAt >= x) {
        out.push({ kind: 'release-ferry', gate: g.doorId, undockedAt: rec.dock.undockedAt });
        continue;
      }
      // The ferry's port holds the dock alone: a far write that never landed
      // here, or one still on its way. The gate takes it, posed from its own
      // memory of the ferry, else the room's, where the keeper's own dock
      // could be made (this room's flight only defers it)...
      const mine: FerryBerthing | null =
        rec?.dock && namesPort(rec.dock.farDoor, o.shipPort) && roomOf(rec.retiredAddress) === o.shipRoomId
          ? { address: rec.retiredAddress, farWall: rec.dock.farWall, farLateral: rec.dock.farLateral }
          : o.berthing;
      if (mine && !g.retired && admitsFerry(g, o.shipRoomId) && (o.overlap?.(g, mine) ?? null) === null) {
        if (o.mayPair !== false) out.push(join(g.doorId, mine, x));
        continue;
      }
      // ...and elsewhere (AUTO-DOCK switched off there, the gate closed to the
      // ferry, an overlap, or nothing here to name the ferry by) the port
      // lets go once any DOCK under way would have ended.
      if (o.portHeldFor(g.doorId, x) >= GATE_STALE_MS) {
        out.push({ kind: 'release-ferry', gate: g.doorId, undockedAt: stampAfter(x, o.now) });
      }
      continue;
    }
    if (!holdsFerry(rec, o.shipRoomId, o.shipPort)) continue;
    // The gate holds the ferry; the ferry's port does not hold the gate.
    const stamp = rec.dockedAt;
    const portUndock = port && !port.paired && port.dock ? port.dock.undockedAt : undefined;
    const undockedSince = portUndock !== undefined && (stamp === undefined || portUndock >= stamp);
    const dockedSince = port?.paired === true && port.dockedAt !== undefined && (stamp === undefined || port.dockedAt > stamp);
    if (!undockedSince && !dockedSince && o.heldFor(g.doorId, rec) < GATE_STALE_MS) continue;
    const undockedAt = Math.max(stampAfter(stamp, o.now), portUndock ?? Number.NEGATIVE_INFINITY);
    out.push({
      kind: 'release-gate',
      gate: g.doorId,
      record: buildDoorTombstone(rec.connectedRoomAddress, berthMemoryFrom(rec, undockedAt)),
    });
  }
  return out;
}

// ── The two-ended writes ─────────────────────────────────────────────────────

/** A session's doc and its acknowledgment (roomSession.RoomSession). */
export interface FerryDocSession {
  readonly doc: Y.Doc;
  confirm(since: Uint8Array, timeoutMs: number): Promise<boolean>;
}

/** This room's side of a dock: its gate's record, read and written now. */
export interface GateEnd {
  /** The gate's end of the dock (this room, its address, the gate, its pose). */
  near: NearEnd;
  /** The gate's record now, whatever its gate setting. */
  read: () => DoorRecord | undefined;
  /** Write the gate's record; false when this room is no longer the one
   *  bound (the player walked on, even if they came straight back). */
  write: (rec: DoorRecord) => boolean;
  /** Is it still a gate this keeper docks at: written to as above, its
   *  AUTO-DOCK still on, admitting the ferry, and may this room dock now (no
   *  station move or tow locks it, and the room is not in flight)? */
  live: () => boolean;
  /** 🚚 Where this room's station orbits now, by the moves this game knows
   *  (shipArrival.releasePlaceOf): none for a lone module, or for a station
   *  between planets. Default: none. */
  place?: () => string | undefined;
}

export type StationDockResult =
  | { ok: true; dockedAt: number; joined?: boolean }
  | {
      ok: false;
      reason:
        /** The gate holds another ship now. */
        | 'taken'
        /** The gate holds a claim on the ferry its port does not: a DOCK
         *  under way, which lands or is let go (gateFixes). */
        | 'claimed'
        /** The ferry's port is docked elsewhere. */
        | 'occupied'
        /** The ferry's route door is gone, or wears no port. */
        | 'no-port'
        /** The ferry's port refused (closed, gone, not-allowed, no-gate). */
        | 'refused'
        /** Another game's write won the gate meanwhile (a claim, another
         *  ship, a release): the keeper's next look settles the ferry's
         *  port (gateFixes). */
        | 'lost'
        /** The ferry's side was written but never acknowledged: it may still
         *  land (the gate keeps the claim, or withdraws the dock at both ends
         *  when it stopped being one this keeper docks at meanwhile;
         *  gateFixes settles what lands). */
        | 'unconfirmed'
        /** The player left the room. */
        | 'left'
        /** The gate stopped being one this keeper docks at while its claim
         *  or its dock settled (AUTO-DOCK switched off, it no longer admits
         *  the ferry, a station move, a tow or this room's flight locks it,
         *  its station was found gone from where it orbited as the dock
         *  began, a DEPART began at the ferry's helm or the ferry left the
         *  stay the dock was for, or the keeper reset):
         *  the claim is taken back, or a dock both ends held is withdrawn at
         *  both, where it may be. */
        | 'disabled';
      /** A withdrawn dock's release was written to the ferry's room but
       *  never acknowledged: its port may still hold the gate, which has let
       *  go (a fresh session reads it, and reconcile lets the port go). */
      releaseUnconfirmed?: true;
    };

/**
 * DOCK the ferry's route port at this gate, from the station side (the
 * header's "Docking from the station side"): the gate's claim first, then the
 * ferry's side through the far-room decision, each settled; a refusal or a
 * lost ferry side takes the claim back. A port already docked to this gate is
 * joined; a claim on the ferry the gate already holds is left to land. A dock
 * counts only while both ends hold its stamp, and nothing is written over a
 * gate record another game wrote meanwhile. A gate no longer live (GateEnd),
 * or whose station is found gone from where it orbited as the dock began, or
 * a ferry whose helm began a DEPART meanwhile (its shared cast-off hold), or
 * that is no longer in the stay the dock is for (`inStay`), has
 * the claim taken back, or the dock withdrawn at both ends once it has
 * landed. The request carries no requester key: nobody aboard docks it, so a
 * ferry port open only to granted captains refuses it, whoever stands in the
 * station. Never throws.
 */
export async function stationDock(o: {
  session: FerryDocSession;
  gate: GateEnd;
  shipRoomId: string;
  shipPort: string;
  berthing: FerryBerthing;
  now: () => number;
  wait: (ms: number) => Promise<void>;
  /** Is the ferry still in the stay this dock is for, by the route in its
   *  own doc? A DEPART can begin and end while the dock waits, and its hold
   *  goes with it, but not what it wrote: a hand DEPART pauses the route
   *  (helmRoute.pauseRouteFromHelm). Default: yes. */
  inStay?: () => boolean;
}): Promise<StationDockResult> {
  const { session, gate, shipRoomId, shipPort, berthing } = o;
  const doc = session.doc;
  // 🚚 Where this station orbits as the dock begins (none for a lone module).
  const berthAt = gate.place?.();
  /** Has a DEPART at the ferry's helm taken the shared cast-off hold
   *  (shipDoc.ts) since the keeper looked (act)? That DEPART has the
   *  ferry's docks until it ends: a dock landed meanwhile would see the
   *  ferry fly off from a gate still holding it. A hold that cannot be read
   *  counts as one. */
  const departing = (): boolean => {
    try {
      return castOffHoldIn(doc.getMap(SHIP_MAP), o.now()) !== null;
    } catch {
      return true;
    }
  };
  /** Is the gate still one this keeper docks at, its station still where it
   *  orbited as the dock began, no DEPART under way at the ferry's helm, and
   *  the ferry still in the stay the dock is for (a DEPART that ended)?
   *  The moves the ferry's room holds are learned first, as a far write
   *  learns its room's (farDoorWrite.writeAndSettle): a station found gone
   *  since (left for another planet, on a list here that had not heard) is
   *  out of the ferry's reach, and a dock to it would carry the ferry across
   *  without a transfer (as docking.ts redockPort rechecks
   *  shipArrival.berthStillThere). Checked after every wait. */
  const stillLive = (): boolean => {
    try {
      rememberMovesIn(doc);
    } catch (err) {
      console.warn('[gate] reading the moves in the ferry room failed:', err);
    }
    let staying = false;
    try {
      staying = o.inStay?.() ?? true;
    } catch (err) {
      console.warn("[gate] reading the ferry's stay failed:", err);
    }
    return gate.live() && gate.place?.() === berthAt && !departing() && staying;
  };
  const held = (rec: DoorRecord | undefined): rec is DoorPairing => holdsFerry(rec, shipRoomId, shipPort);
  const pairingAt = (dockedAt: number): DoorPairing =>
    buildDoorPairing(berthing.address, {
      segments: dockChain(),
      farDoor: shipPort,
      farWall: berthing.farWall,
      farLateral: berthing.farLateral,
      transient: true,
      dockedAt,
    });
  /** Make the gate agree with a dock the ferry's port holds under `stamp`. */
  const join = (stamp: number): StationDockResult =>
    (gate.write(pairingAt(stamp)) ? { ok: true, dockedAt: stamp, joined: true } : { ok: false, reason: 'left' });

  const before = gate.read();
  const port = readDoorFrom(doc, shipPort);
  if (port?.paired === true) {
    if (!holdsDock(port, gate.near) || port.dockedAt === undefined) return { ok: false, reason: 'occupied' };
    // Docked to this very gate already: the gate takes the port's stamp
    // (never over another ship's dock).
    return before?.paired === true && !held(before) ? { ok: false, reason: 'taken' } : join(port.dockedAt);
  }
  if (before?.paired === true) return { ok: false, reason: held(before) ? 'claimed' : 'taken' };
  const portExists = (() => {
    try {
      return dockPortFlagIn(doc, shipPort);
    } catch {
      return false;
    }
  })();
  if (!portExists) return { ok: false, reason: 'no-port' };

  // Causally after both ends' last undock, whatever this clock says.
  const gateUndock = before && !before.paired ? before.dock?.undockedAt : undefined;
  const portUndock = port && !port.paired ? port.dock?.undockedAt : undefined;
  const after = Math.max(gateUndock ?? Number.NEGATIVE_INFINITY, portUndock ?? Number.NEGATIVE_INFINITY);
  const dockedAt = stampAfter(Number.isFinite(after) ? after : undefined, o.now());
  /** Is the gate's record still this dock's claim? Anything else there (a
   *  claim another game made, another ship, a gangway, a release) was written
   *  over it meanwhile, and the gate keeps it. */
  const ours = (rec: DoorRecord | undefined): rec is DoorPairing => held(rec) && rec.dockedAt === dockedAt;
  /** Take the gate's claim back (only while it is still ours). */
  const takeBack = (): void => {
    const rec = gate.read();
    if (!ours(rec)) return;
    gate.write(buildDoorTombstone(berthing.address, berthMemoryFrom(rec, stampAfter(dockedAt, o.now()))));
  };
  /** The ferry's port holds a dock to this gate under `stamp` (a DOCK that
   *  crossed this one): the gate takes it over this dock's claim alone, or
   *  already holds it. Anything else at the gate now won it: the keeper's
   *  next look lets the ferry's port go where the gate keeps another pairing
   *  (gateFixes). */
  const rejoin = (stamp: number): StationDockResult => {
    const rec = gate.read();
    if (held(rec) && rec.dockedAt === stamp) return { ok: true, dockedAt: stamp, joined: true };
    return ours(rec) ? join(stamp) : { ok: false, reason: 'lost' };
  };
  /** Withdraw this dock once both ends hold it: the gate lets go of its
   *  claim (only while it is still ours), then the ferry's port of exactly
   *  this dock (stamp-scoped), each remembering the other. A room no longer
   *  bound here writes nothing: the dock both ends hold stands, and a later
   *  keeper here settles it. */
  const withdraw = async (): Promise<StationDockResult> => {
    const rec = gate.read();
    if (!ours(rec)) return { ok: false, reason: 'lost' };
    const undockedAt = stampAfter(dockedAt, o.now());
    if (!gate.write(buildDoorTombstone(berthing.address, berthMemoryFrom(rec, undockedAt)))) return { ok: false, reason: 'left' };
    const since = Y.encodeStateVector(doc);
    let wrote = false;
    try {
      wrote = applyFarDockRequest(doc, {
        kind: 'undock',
        nearRoomId: gate.near.roomId,
        farAddress: berthing.address,
        farDoor: shipPort,
        nearDoorId: gate.near.doorId,
        ...(gate.near.wall !== undefined ? { nearWall: gate.near.wall } : {}),
        ...(gate.near.lateral !== undefined ? { nearLateral: gate.near.lateral } : {}),
        undockedAt,
        onlyDockedAt: dockedAt,
      }, gate.near).wrote;
    } catch (err) {
      console.warn('[gate] ferry-side undock threw:', err);
    }
    if (wrote && !(await session.confirm(since, GATE_ACK_MS))) {
      return { ok: false, reason: 'disabled', releaseUnconfirmed: true };
    }
    return { ok: false, reason: 'disabled' };
  };

  // 1. The claim at the gate, and a moment for any other claim to arrive.
  if (!gate.write(pairingAt(dockedAt))) return { ok: false, reason: 'left' };
  await o.wait(GATE_SETTLE_MS);
  if (!ours(gate.read())) {
    // Another claim won the gate: theirs to finish (gateFixes settles it).
    return { ok: false, reason: 'lost' };
  }
  // No keeper settles a claim at a gate that is no longer auto-dock: it is
  // taken back before the ferry's side is asked.
  if (!stillLive()) {
    takeBack();
    return { ok: false, reason: 'disabled' };
  }

  // 2. The ferry's side: the far-room decision a ship's DOCK uses.
  const req: Extract<FarDockRequest, { kind: 'dock' }> & { farDoor: string } = {
    kind: 'dock',
    nearRoomId: gate.near.roomId,
    ...(gateUndock !== undefined ? { replacesUndockedAt: gateUndock } : {}),
    farAddress: berthing.address,
    farDoor: shipPort,
    nearDoorId: gate.near.doorId,
    ...(gate.near.wall !== undefined ? { nearWall: gate.near.wall } : {}),
    ...(gate.near.lateral !== undefined ? { nearLateral: gate.near.lateral } : {}),
    dockedAt,
  };
  const since = Y.encodeStateVector(doc);
  let applied: ReturnType<typeof applyFarDockRequest>;
  try {
    applied = applyFarDockRequest(doc, req, gate.near, undefined, o.now());
  } catch (err) {
    console.warn('[gate] ferry-side dock threw:', err);
    takeBack();
    return { ok: false, reason: 'refused' };
  }
  const { result, wrote } = applied;
  if (!result.ok) {
    // The ferry's port took a dock to this very gate meanwhile: join it.
    if (result.reason === 'superseded' && result.stamp !== undefined) {
      const now = readDoorFrom(doc, shipPort);
      if (holdsDock(now, gate.near)) return rejoin(result.stamp);
    }
    takeBack();
    return { ok: false, reason: result.reason === 'occupied' ? 'occupied' : 'refused' };
  }
  if (wrote && !(await session.confirm(since, GATE_ACK_MS))) {
    // It may land yet. A gate that stopped being one this keeper docks at
    // while the room was asked has the dock withdrawn now, as in step 4
    // (stamp-scoped at the ferry's side), so a dock that landed after all is
    // not left there; a live gate keeps its claim. Either way a fresh
    // session reads what the ferry's room holds (gateFixes settles it).
    if (!stillLive()) await withdraw();
    return { ok: false, reason: 'unconfirmed' };
  }
  // 3. Concurrent claims on the ferry's port get a moment; then only the claim
  // its port still holds has docked, and only while the gate holds it too:
  // another game may have written over the gate's claim while the ferry's
  // side was asked.
  await o.wait(GATE_SETTLE_MS);
  let lost: ReturnType<typeof berthAfterSettle>;
  try {
    lost = berthAfterSettle(doc, req, gate.near);
  } catch (err) {
    // The ferry's port took a record whose address does not parse: not
    // this dock.
    console.warn('[gate] ferry-side settle threw:', err);
    takeBack();
    return { ok: false, reason: 'refused' };
  }
  if (lost) {
    if (!lost.ok && lost.reason === 'superseded' && lost.stamp !== undefined) {
      // A DOCK that crossed this one holds the ferry's port: the gate takes
      // its stamp only while it is still one this keeper docks at. Else the
      // claim is taken back, and that dock is its maker's (or gateFixes').
      if (stillLive()) return rejoin(lost.stamp);
      takeBack();
      return { ok: false, reason: 'disabled' };
    }
    takeBack();
    return { ok: false, reason: !lost.ok && lost.reason === 'occupied' ? 'occupied' : 'refused' };
  }
  if (!ours(gate.read())) return { ok: false, reason: 'lost' };
  // 4. Both ends hold the dock. A gate that stopped being one this keeper
  // docks at while the ferry's side was asked and settled has it withdrawn,
  // as its claim would have been taken back before the ferry's side was
  // asked (and as a ship's DOCK takes back its far write once it departed).
  return stillLive() ? { ok: true, dockedAt } : withdraw();
}

/**
 * Cast the ferry off this gate, from the station side: the ferry's port
 * remembers the gate (farDoorWrite's UNDOCK decision), and the gate remembers
 * the ferry, written in one tick. Returns whether the ferry's doc was written
 * and the state vector to confirm it from, and whether a move the ferry's
 * room holds kept both ends docked (`moving`).
 */
export function stationCastOff(o: {
  doc: Y.Doc;
  /** The ferry room's address (the request names the room it writes). */
  address: string;
  gate: GateEnd;
  shipRoomId: string;
  shipPort: string;
  now: number;
}): { wrote: boolean; since: Uint8Array; undockedAt: number; moving: boolean } {
  const port = readDoorFrom(o.doc, o.shipPort);
  const rec = o.gate.read();
  const portStamp = port?.paired === true ? port.dockedAt : undefined;
  const gateStamp = holdsFerry(rec, o.shipRoomId, o.shipPort) ? rec.dockedAt : undefined;
  const after = Math.max(portStamp ?? Number.NEGATIVE_INFINITY, gateStamp ?? Number.NEGATIVE_INFINITY);
  const undockedAt = stampAfter(Number.isFinite(after) ? after : undefined, o.now);
  const since = Y.encodeStateVector(o.doc);
  let wrote = false;
  let moving = false;
  if (holdsDock(port, o.gate.near)) {
    try {
      const r = applyFarDockRequest(
        o.doc,
        {
          kind: 'undock',
          nearRoomId: o.gate.near.roomId,
          farAddress: o.address,
          farDoor: o.shipPort,
          nearDoorId: o.gate.near.doorId,
          ...(o.gate.near.wall !== undefined ? { nearWall: o.gate.near.wall } : {}),
          ...(o.gate.near.lateral !== undefined ? { nearLateral: o.gate.near.lateral } : {}),
          undockedAt,
        },
        o.gate.near,
      );
      wrote = r.wrote;
      moving = !r.result.ok && r.result.reason === 'moving';
    } catch (err) {
      console.warn('[gate] ferry-side undock threw:', err);
    }
  }
  // 🚚 A move the ferry's room holds (one this install has not heard of)
  // keeps its port docked: the gate keeps its end too, as a DEPART puts its
  // own end back when a far room answers so (docking.ts undockPort).
  if (!moving && holdsFerry(rec, o.shipRoomId, o.shipPort)) {
    o.gate.write(buildDoorTombstone(rec.connectedRoomAddress, berthMemoryFrom(rec, undockedAt)));
  }
  return { wrote, since, undockedAt, moving };
}

// ── The loop (effectful, thin) ───────────────────────────────────────────────

/** An open session to a ferry's room (roomSession.RoomSession). */
export interface FerrySession extends FerryDocSession {
  close(): void;
  readonly closed: boolean;
}

/** What the gate keeper reads from the game (main.ts wires it). */
export interface GateKeeperDeps {
  /** The room this game stands in ('' when none). */
  roomId: () => string;
  /** Has the room's shared state arrived? Until it has, nothing. */
  ready: () => boolean;
  /** This room's auto-dock gates (doorPolicy.readAutoFerryGates), each
   *  with its record as it is now; null when the room's layout is more than
   *  that reads (a peer may have flooded it): then nothing is done. */
  gates: () => GateView[] | null;
  /** This room's door records (doorsDoc.readAllDoorsIfComplete); null when
   *  the room holds more than a snapshot keeps: then nothing is done. */
  doors: () => ReadonlyMap<string, DoorRecord> | null;
  /** One of this room's door records, whatever its gate setting
   *  (doorsDoc.readDoor). Default: from `doors`. */
  door?: (doorId: string) => DoorRecord | undefined;
  /** The ferries this room's departures map holds. */
  ferries: () => readonly DepartureFerry[];
  /** The room's note of a ferry's last dock here (ferryBerths.ts), and a new
   *  one of it. Default: none, and the doors alone say. */
  noted?: (shipRoomId: string) => DoorRecord | undefined;
  noteBerth?: (shipRoomId: string, dock: DoorTombstone) => void;
  /** Open a session to the room `address` reaches (roomSession). */
  open: (address: string) => Promise<FerrySession | null>;
  /** An address other rooms reach this room by, as it goes into the ferry's
   *  doors (`ferry`: the address its room is dialled by). */
  ownAddress: (roomId: string, ferry: string) => Promise<string | null>;
  /** A gate's wall and along-wall centre in this room (docking.ts). */
  doorPose: (doorId: string) => { wall: DoorWall; lateral: number } | null;
  /** The module of this station the ferry would overlap, docked at this
   *  room's door `doorId` by its port posed as this room remembers it (as a
   *  DOCK checks: stationAtlas.moduleOverlapAt over the projected pose), or
   *  null. Default: none. */
  overlap?: (doorId: string, ferry: { roomId: string; farWall?: DoorWall; farLateral?: number }) => string | null;
  /** Write one of this room's door records. */
  writeDoor: (doorId: string, rec: DoorRecord) => void;
  /** Is a dock between these rooms locked by a station move? */
  dockLocked?: (roomIds: string[], now: number) => boolean;
  /** 🚚 Where the station the room `roomId` belongs to orbits
   *  (shipArrival.releasePlaceOf): none for a lone module, or for a station
   *  between planets. Default: none. */
  stationPlace?: (roomId: string, now: number) => string | undefined;
  /** May this room take a pairing now (its own flight)? Default: yes. */
  mayPair?: () => boolean;
  /** A fresh "is this room part of the stop's station?" per read
   *  (routeKeeper.sameStationReader). Default: the stop's berth room only. */
  sameStation?: () => (stop: RouteStop, roomId: string) => boolean;
  /** 🚚🎚️ The stop's station in this game's directory, as riders' keepers
   *  read it (RouteKeeperDeps.station): one that has left the orbit the
   *  route copied of it is docked nowhere (routeKeeper.stopStationMoved).
   *  Default: routeKeeper.directoryStationFor. */
  station?: (stop: RouteStop) => KeeperPassDeps['station'];
  /** Is this ship towing a station? Default: no. */
  towing?: (shipRoomId: string, now: number) => boolean;
  /** 🕰️ Do other computers keep this ship's room too, by its doc
   *  (routeKeeper.mayBeOld), and is this one without a network now
   *  (routeKeeper.awakeSince)? Default: no. */
  othersKeep?: (shipRoomId: string, doc: Y.Doc) => boolean;
  offline?: () => boolean;
  /** Publish a ferry snapshot to this room's departures map. */
  publishHere?: (pub: DeparturesPublish) => void;
  /** …and to another stop's room (best effort; needs a pass). */
  publishTo?: (roomId: string, pub: DeparturesPublish) => void;
  /** Say what happened at a gate (the door panel's dock row). */
  note?: (doorId: string, text: string, tone: 'ok' | 'warn' | 'bad') => void;
  /** 📦 This room's own doc, for the robots that load at its gates. Default: none do. */
  doc?: () => Y.Doc | null | undefined;
  /** ⛏️ At which of the places with ore this room's module is, by the location id, if it is an
   *  outpost (outpost.ts). Default: wherever a route says. */
  site?: (now: number) => string | null;
  /** ⛏️🔧 Keep the records of this room's own robots, where no game does that. Default: one does. */
  tendMiners?: (now: number) => void;
  /** Default: no longer than a game's keeper. */
  later?: () => GateKeeperLater;
  clock?: () => number;
  wait?: (ms: number) => Promise<void>;
}

export interface GateKeeper {
  /** One tick (1 Hz). */
  tick(): void;
  /** Hang up every session and forget everything (a room change). */
  reset(): void;
  /** Ferries with a session open or opening (tests, the DEV menu). */
  sessions(): string[];
}

/** Per ferry and route port, between ticks. */
interface Watch {
  ship: string;
  /** The ferry's route port it works by: a newer route on another port is
   *  another watch, and this one settles what it left under way by its own
   *  (tend). */
  port: string;
  session: FerrySession | null;
  dialing: boolean;
  openedAt: number;
  nextDialAt: number;
  dialBackoffMs: number;
  /** How long the re-dial after the next unacknowledged write waits: nothing
   *  at first, then GATE_REDIAL_MS doubling to GATE_REDIAL_MAX_MS while
   *  acknowledgments keep failing. An acknowledged write starts it over. */
  ackBackoffMs: number;
  /** The address the ferry's room was last dialled by ('' before the
   *  first dial). */
  address: string;
  /** This room's address as the ferry reaches it (resolved per dial). */
  ownAddress: string;
  /** A dock or cast-off is being written. */
  busy: boolean;
  memory: KeeperMemory | null;
  stationCache: RouteWalkCache;
  /** stationLook's walk to the ferry's arrival here. */
  aheadCache: RouteWalkCache;
  ferryCache: RouteWalkCache;
  /** Each gate pairing to this ferry this keeper has watched, by
   *  pairKey: when it was first seen. */
  pairSeen: Map<string, number>;
  /** Each dock the ferry's port holds to a gate that does not hold the
   *  ferry, by stampKey (the gate and the port's stamp): when it was first
   *  seen. */
  portSeen: Map<string, number>;
  /** The gate pairings to this ferry (pairKey) this keeper has seen its port
   *  hold too. Any other is a claim the two ends may not agree on: a DOCK
   *  under way, or one never acknowledged (this keeper's own included), so a
   *  session stays open until they do, whatever the route does. */
  settled: Set<string>;
  /** The checkpoint this keeper would write, and since when (GateKeeperLater). */
  due: { what: string; since: number } | null;
  /** 📦 What this gate's loader robots do with it (gateLoader.ts). */
  loader: LoaderMemory;
  /** ⛏️ The part of its trip that its robots' book is kept for now, and since when (GateKeeperLater). */
  mines: { what: string; since: number } | null;
  /** The stay of a checkpoint this keeper wrote that was never acknowledged:
   *  it was published nowhere, and the next session tells every stop what
   *  the ferry's room really holds. */
  unpublished: number | null;
  /** A write of this keeper's to the ferry's side of a dock (a cast-off, a
   *  release) was never acknowledged: a session stays open, or opens again,
   *  until the ferry's port agrees with the gate (reconcile). */
  repair: boolean;
  /** The gates this keeper has business at for this ferry (doorIds): each
   *  auto-dock gate it has seen hold the ferry, or the ferry's port hold
   *  alone, or has written to for it, until it knows the two ends agree. One
   *  whose AUTO-DOCK is switched off meanwhile stays here, settled but never
   *  used again (`retired`); one that lets go of the ferry, or takes another
   *  pairing, has a session read whether the ferry's port let go too. */
  managed: Set<string>;
  /** The departures entry was refreshed from this session already. */
  refreshed: boolean;
  /** The ferry's tanks' capacity as a session last read its doc (null
   *  before the first): what the station look plans with (lookCapacity). */
  capacityRead: number | null;
  /** A session of this watch has read the ferry's doors. Until one has, its
   *  port may hold a dock alone to one of this room's gates that nothing
   *  here shows (a far write that never landed here, and the keeper that
   *  made it gone: a reload, or the player came in), so tend reads them once
   *  even where its timetable would bring no session. */
  probed: boolean;
}

/** A gate pairing's key: its gate and its stamp, as a tuple (a door id may
 *  hold any character). */
const stampKey = (doorId: string, dockedAt: number | undefined): string => JSON.stringify([doorId, dockedAt ?? null]);
const pairKey = (doorId: string, rec: DoorPairing): string => stampKey(doorId, rec.dockedAt);

/** Do two route snapshots say the same (the route and its checkpoints)? */
function sameNews(a: { route: ShipRoute; checkpoints: readonly RouteCheckpoint[] }, b: { route: ShipRoute; checkpoints: readonly RouteCheckpoint[] }): boolean {
  const wire = (x: typeof a): string =>
    JSON.stringify([routeToWire(x.route), x.checkpoints.map((e) => [e.kind, e.legSeq, checkpointToWire(e)])]);
  return wire(a) === wire(b);
}

export function createGateKeeper(deps: GateKeeperDeps): GateKeeper {
  const clock = deps.clock ?? Date.now;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const watches = new Map<string, Watch>();
  let room = '';
  /** Bumped by reset: work from before it is dropped when it answers. */
  let generation = 0;
  /** 🕰️ Since when the computer has been awake (routeKeeper.mayBeOld). */
  const awake = awakeSince();
  let woke = 0;

  const safe = <T>(fn: (() => T) | undefined, fallback: T): T => {
    if (!fn) return fallback;
    try {
      return fn();
    } catch {
      return fallback;
    }
  };

  const hangUp = (w: Watch): void => {
    w.session?.close();
    w.session = null;
    w.refreshed = false;
  };

  // A tuple: a room id or a door id may hold any character, a newline
  // included, so no joined string tells two ferries apart.
  const watchKey = (ship: string, port: string): string => JSON.stringify([ship, port]);
  const watchOf = (ship: string, port: string): Watch => {
    const key = watchKey(ship, port);
    let w = watches.get(key);
    if (!w) {
      w = {
        ship,
        port,
        session: null,
        dialing: false,
        openedAt: 0,
        nextDialAt: Number.NEGATIVE_INFINITY,
        dialBackoffMs: GATE_REDIAL_MS,
        ackBackoffMs: 0,
        address: '',
        ownAddress: '',
        busy: false,
        memory: null,
        stationCache: createRouteWalkCache(),
        aheadCache: createRouteWalkCache(),
        ferryCache: createRouteWalkCache(),
        pairSeen: new Map(),
        portSeen: new Map(),
        settled: new Set(),
        due: null,
        loader: freshLoaderMemory(),
        mines: null,
        unpublished: null,
        repair: false,
        managed: new Set(),
        refreshed: false,
        capacityRead: null,
        probed: false,
      };
      watches.set(key, w);
    }
    return w;
  };

  const nearOf = (w: Watch, doorId: string): NearEnd => {
    const pose = safe(() => deps.doorPose(doorId), null);
    return {
      roomId: room,
      address: w.ownAddress,
      doorId,
      ...(pose ? { wall: pose.wall, lateral: pose.lateral } : {}),
    };
  };

  /** This room's side of a dock at `doorId`, written only while this room is
   *  still the one bound and the keeper has not reset since (a dock's await
   *  may outlast both). Read whatever its gate setting, so a claim at a gate
   *  switched off meanwhile is still seen, and taken back. Live while it is
   *  an auto-dock gate admitting the ferry and nothing locks a dock here now:
   *  the dock locks and the flight gate act checked may have changed while a
   *  claim settled. */
  const gateEnd = (w: Watch, doorId: string, roomId: string): GateEnd => {
    const gen = generation;
    const bound = (): boolean => gen === generation && safe(deps.roomId, '') === roomId;
    return {
      near: nearOf(w, doorId),
      read: () => safe(() => (deps.door ? deps.door(doorId) : deps.doors()?.get(doorId)), undefined),
      write: (rec) => {
        if (!bound()) return false;
        deps.writeDoor(doorId, rec);
        return true;
      },
      live: () => bound()
        && safe(() => (deps.gates() ?? []).some((g) => g.doorId === doorId && admitsFerry(g, w.ship)), false)
        && !safe(() => deps.dockLocked?.([roomId, w.ship], clock()) === true, false)
        && safe(deps.mayPair, true),
      place: () => safe(() => deps.stationPlace?.(roomId, clock()), undefined),
    };
  };

  const dial = (w: Watch, address: string): void => {
    w.dialing = true;
    w.address = address;
    const gen = generation;
    const roomId = room;
    void Promise.all([
      deps.open(address).catch(() => null),
      deps.ownAddress(roomId, address).catch(() => null),
    ]).then(([session, own]) => {
      w.dialing = false;
      if (gen !== generation || watches.get(watchKey(w.ship, w.port)) !== w) {
        session?.close();
        return;
      }
      // An address of this room's own longer than the keeper reads would
      // write a dock to the ferry's port that this keeper could not read
      // back (roomOf): no session.
      if (!session || !own || own.length > MAX_DOOR_ADDRESS_LEN) {
        session?.close();
        w.nextDialAt = clock() + w.dialBackoffMs;
        w.dialBackoffMs = Math.min(w.dialBackoffMs * 2, GATE_REDIAL_MAX_MS);
        return;
      }
      w.session = session;
      w.ownAddress = own;
      w.openedAt = clock();
      w.dialBackoffMs = GATE_REDIAL_MS;
      w.refreshed = false;
    });
  };

  /** The ferry's route and checkpoints as its doc has them at `now`, read
   *  afresh each time: which run counts depends on the clock too (a later
   *  START counts once it is within shipRoute.RUN_AHEAD_MS). */
  const newsOf = (w: Watch, now: number): { route: ShipRoute; checkpoints: readonly RouteCheckpoint[] } | null => {
    if (!w.session) return null;
    const r = routeIn(w.session.doc.getMap(SHIP_MAP), now);
    return r.route ? { route: r.route, checkpoints: r.checkpoints } : null;
  };

  /** A write of this keeper's to the ferry's room was never acknowledged
   *  (`repair`: one to its side of a dock). The session hangs up, so nothing
   *  is read from a doc the room may never hold, and a fresh one reads what
   *  it does hold (reconcile and the keeper's step write again what is
   *  missing): at once the first time, then backing off. */
  const unacked = (w: Watch, repair: boolean): void => {
    if (repair) w.repair = true;
    hangUp(w);
    w.nextDialAt = clock() + w.ackBackoffMs;
    w.ackBackoffMs = Math.min(Math.max(w.ackBackoffMs * 2, GATE_REDIAL_MS), GATE_REDIAL_MAX_MS);
  };

  /** Publish the ferry as its doc has it now (🚪 its door too), with the
   *  tanks' `capacity` act read there this tick: here, and (after this keeper's own checkpoint
   *  write) to every other stop's room. A finished route goes
   *  with the run it ended (🏁 endedRun), as its riders' finish does, so a
   *  board ranks it above every snapshot of that run. */
  const publish = (w: Watch, ferry: DepartureFerry, everywhere: boolean, legSeq: number | null, capacity: number): void => {
    const now = clock();
    const news = newsOf(w, now);
    if (!news || !w.session) return;
    const endedRun = isRouteRunning(news.route) ? undefined : endedRunIn(w.session.doc.getMap(SHIP_MAP), now);
    const pub: DeparturesPublish = {
      shipRoomId: ferry.shipRoomId,
      name: ferry.name,
      capacity,
      ...(takesGuestsIn(w.session.doc, news.route.shipPort) ? {} : { guests: false as const }),
      route: news.route,
      checkpoints: [...news.checkpoints],
      at: now,
      ...(endedRun !== undefined ? { endedRun } : {}),
    };
    safe(() => deps.publishHere?.(pub), undefined);
    if (!everywhere) return;
    for (const r of publishRoomOrder(news.route, legSeq)) {
      if (r !== room) safe(() => deps.publishTo?.(r, pub), undefined);
    }
  };

  /** How long ago `key` was first seen (0, and seen from now, the first
   *  time). */
  const sinceSeen = (seen: Map<string, number>, key: string, now: number): number => {
    const first = seen.get(key);
    if (first !== undefined) return now - first;
    seen.set(key, now);
    return 0;
  };
  const heldFor = (w: Watch, now: number) => (doorId: string, rec: DoorPairing): number =>
    sinceSeen(w.pairSeen, pairKey(doorId, rec), now);
  const portHeldFor = (w: Watch, now: number) => (doorId: string, dockedAt: number | undefined): number =>
    sinceSeen(w.portSeen, stampKey(doorId, dockedAt), now);

  /** The module of this station `w`'s ferry would overlap docked at
   *  `doorId`, its port posed as `berthing` has it, or null. A check that
   *  throws counts as an overlap: nothing is docked there. */
  const overlapAt = (w: Watch, doorId: string, berthing: FerryBerthing): string | null => {
    if (!deps.overlap) return null;
    try {
      return deps.overlap(doorId, { roomId: w.ship, farWall: berthing.farWall, farLateral: berthing.farLateral });
    } catch (err) {
      console.warn('[gate] overlap check failed:', err);
      return 'another module';
    }
  };

  /**
   * The gate follows the ferry (gateFixes), whatever its route does: paused,
   * ended or finished, a claim at a gate is still settled, and so is what
   * this keeper left under way at a gate switched off since (`retired`), or
   * a door that let go of the ferry after its port's dock (`letGo`).
   * Returns whether it changed anything (then the step waits for the next
   * tick).
   */
  const reconcile = (
    w: Watch,
    session: FerrySession,
    gates: readonly GateView[],
    retired: readonly GateView[],
    shipPort: string,
    berthing: FerryBerthing | null,
    now: number,
  ): boolean => {
    const roomId = room;
    const near = (doorId: string) => nearOf(w, doorId);
    const port = readDoorFrom(session.doc, shipPort);
    const views = [...gates, ...retired];
    // As the keeper's own dock checks (act, GateEnd.live), and by the moves
    // the ferry's room holds too, as its room judges a DOCK or an UNDOCK
    // (farDoorWrite): a station move or a tow this game has not heard of yet
    // still locks the docks, and is learned, so this game's own lock holds
    // them from now on.
    const farLocked = safe(() => roomDocLockedByMove(session.doc, w.ship, now), true);
    if (farLocked) safe(() => rememberMovesIn(session.doc), undefined);
    const locked = farLocked || safe(() => deps.dockLocked?.([roomId, w.ship], now) === true, false);
    const fixes = gateFixes({
      gates: views,
      port,
      shipRoomId: w.ship,
      shipPort,
      berthing,
      near,
      heldFor: heldFor(w, now),
      portHeldFor: portHeldFor(w, now),
      locked,
      mayPair: safe(deps.mayPair, true),
      overlap: (g, mine) => overlapAt(w, g.doorId, mine),
      now,
    });
    // What it watches: the gate pairings to the ferry there are now, which
    // of them the ferry's port holds too, and the docks its port holds to a
    // gate that does not hold the ferry.
    const live = new Set<string>();
    const alone = new Set<string>();
    for (const g of views) {
      if (port?.paired === true && holdsDock(port, near(g.doorId)) && g.record?.paired !== true) {
        alone.add(stampKey(g.doorId, port.dockedAt));
      }
      if (!holdsFerry(g.record, w.ship, shipPort)) continue;
      const key = pairKey(g.doorId, g.record);
      live.add(key);
      if (port?.paired === true && holdsDock(port, near(g.doorId)) && port.dockedAt === g.record.dockedAt) w.settled.add(key);
    }
    for (const k of [...w.pairSeen.keys()]) if (!live.has(k)) w.pairSeen.delete(k);
    for (const k of [...w.portSeen.keys()]) if (!alone.has(k)) w.portSeen.delete(k);
    for (const k of [...w.settled]) if (!live.has(k)) w.settled.delete(k);
    // Its business at each gate (Watch.managed), as this fresh look has it:
    // a fix under way, a claim the ferry's port does not hold (yet), a dock
    // its port holds that the gate does not (taken there or let go, however
    // long that waits, a station move or a tow included), or, while
    // AUTO-DOCK is on there, a dock both ends hold. Anything else between
    // that gate and the ferry is settled. A door that only let go of the
    // ferry becomes its business by a release there alone.
    for (const g of views) {
      const fixing = fixes.some((f) => f.gate === g.doorId);
      if (g.letGo) {
        if (fixing) w.managed.add(g.doorId);
        continue;
      }
      const portHolds = port?.paired === true && holdsDock(port, near(g.doorId));
      const gateHolds = holdsFerry(g.record, w.ship, shipPort);
      const portOnly = portHolds && !gateHolds;
      if (!fixing && !portOnly && !w.managed.has(g.doorId)) continue;
      if (fixing || portOnly || (gateHolds && (!portHolds || !g.retired))) w.managed.add(g.doorId);
      else w.managed.delete(g.doorId);
    }
    // The ferry's port agrees with the gate (as this fresh look has it).
    // Not while the docks are locked: nothing is fixed then, so a release of
    // this keeper's never acknowledged keeps the session until the lock
    // lifts, when the gate's tombstone (it let go after the port's dock) has
    // the port let go too.
    if (!locked && !fixes.some((f) => f.kind === 'release-ferry')) w.repair = false;
    if (fixes.length === 0) return false;
    for (const fix of fixes) {
      const end = gateEnd(w, fix.gate, roomId);
      if (fix.kind === 'join' || fix.kind === 'release-gate') {
        const wrote = end.write(fix.record);
        // A join takes the port's own stamp: the two ends agree. A gate let
        // go of a dock the port does not hold: nothing is left between them.
        if (wrote && fix.kind === 'join') w.settled.add(pairKey(fix.gate, fix.record));
        if (wrote && fix.kind === 'release-gate') w.managed.delete(fix.gate);
        continue;
      }
      const since = Y.encodeStateVector(session.doc);
      let wrote = false;
      try {
        wrote = applyFarDockRequest(session.doc, {
          kind: 'undock',
          nearRoomId: roomId,
          farAddress: w.address,
          farDoor: shipPort,
          nearDoorId: fix.gate,
          ...(end.near.wall !== undefined ? { nearWall: end.near.wall } : {}),
          ...(end.near.lateral !== undefined ? { nearLateral: end.near.lateral } : {}),
          undockedAt: fix.undockedAt,
        }, end.near).wrote;
      } catch (err) {
        console.warn('[gate] ferry-side release threw:', err);
      }
      if (!wrote) continue;
      // Kept open until the ferry's room acknowledges it.
      w.busy = true;
      const gen = generation;
      void session.confirm(since, GATE_ACK_MS).then((ok) => {
        if (gen !== generation) return;
        w.busy = false;
        if (!ok) {
          unacked(w, true);
          return;
        }
        w.ackBackoffMs = 0;
        w.managed.delete(fix.gate);
      });
    }
    return true;
  };

  /** 📦 One thing that the loader robots do between this room and the ferry's, if there is any. Without
   *  a `look` they only finish what they have on their way. */
  const load = (w: Watch, ferry: DepartureFerry, look: FerryLook | null, holds: boolean, sameStation: (stop: RouteStop, roomId: string) => boolean, now: number): void => {
    const [session, doc] = [w.session!, safe(deps.doc, null)];
    if (!doc) return;
    const { step } = loaderAt({
      here: { room, doc }, ship: { room: w.ship, doc: session.doc, name: ferry.name },
      route: look?.view.route ?? null, flight: look?.view.flight ?? null, dockedAt: holds && look?.port?.paired ? look.port.dockedAt ?? 0 : null, sameStation,
      mayTake: !look?.view.old && !look?.view.towing, memory: w.loader,
      others: [...watches.values()].filter((other) => other !== w).map(({ ship, loader }) => ({ ship, memory: loader })), now,
    });
    if (!step) return;
    const { what } = step;
    if (w.loader.due?.what !== what) w.loader.due = { what, since: now };
    if (now - w.loader.due.since < safe(deps.later, NO_LATER).write) return;
    w.loader.due = null;
    const since = Y.encodeStateVector(session.doc);
    step.write();
    if (step.in === 'here') return;
    // The next thing is done once the ferry's room holds this.
    w.busy = true;
    const gen = generation;
    void session.confirm(since, GATE_ACK_MS).then((ok) => {
      if (gen !== generation) return;
      w.busy = false;
      if (ok) w.ackBackoffMs = 0;
      else unacked(w, false);
    });
  };

  /** ⛏️ The book of the ferry's mining robots, and what they put in its crates, 🔧 and the robots there
   *  that are ready now: is there something to write of that? Whoever is aboard does it first. */
  const mine = (w: Watch, session: FerrySession, { view: { route, flight: f, old, towing } }: FerryLook, now: number): boolean => {
    if (old || towing) return false;
    const what = JSON.stringify([route.startedAt, f.legSeq, f.status]);
    if (w.mines?.what !== what) w.mines = { what, since: now };
    if (now - w.mines.since < safe(deps.later, NO_LATER).write) return false;
    const { doc } = session;
    const stay = digStayOf(route, f);
    const since = Y.encodeStateVector(doc);
    const wrote = [finishRobotsIn(doc, now), tendRobotDigIn(doc, stay, now), emptyHoppers(doc, now) && (tendRobotDigIn(doc, stay, now), true)].some(Boolean);
    if (!wrote) return false;
    w.busy = true;
    const gen = generation;
    void session.confirm(since, GATE_ACK_MS).then((ok) => {
      if (gen !== generation) return;
      w.busy = false;
      if (ok) w.ackBackoffMs = 0;
      else unacked(w, false);
    });
    return true;
  };

  /** One in-session step for one watch: `gates` are the auto-dock gates,
   *  `retired` the ones switched off since with something left to settle.
   *  `ferry` is null when its entry here no longer calls here by the watch's
   *  port: then the gate only follows the ferry. */
  const act = (
    w: Watch,
    ferry: DepartureFerry | null,
    gates: GateView[],
    retired: GateView[],
    berthing: FerryBerthing | null,
    now: number,
  ): void => {
    const session = w.session!;
    w.probed = true;
    // The ferry's tanks as its own doc has them: what its riders' timetable
    // clamps to, whatever the entry here says (and what the station look
    // plans with from now on).
    const capacity = tankCapacityIn(session.doc);
    w.capacityRead = capacity;

    // 1. The gate follows the ferry (by the watch's port, which the
    // departures entry here names).
    if (reconcile(w, session, gates, retired, w.port, berthing, now)) return;
    if (!ferry) return;
    const news = newsOf(w, now);
    if (!news) {
      // No route in the ferry's room: nothing to tell any stop.
      w.unpublished = null;
      return;
    }
    // The board here learns what the ferry's doc says, once per session: a
    // finish it missed too, or its timetable would run on here, and this
    // keeper dial on it. Route news this board lacks may be missing at every
    // stop (a checkpoint of a keeper that reset before the ferry's room
    // acknowledged it, which nothing here remembers), so every stop is told;
    // tanks (🚪 or a door) this board has wrong are only its own. After a
    // write of this keeper's that was never acknowledged, every stop is told
    // too (it may have landed after all), even when this board has it already
    // (another game told it).
    if (!w.refreshed) {
      w.refreshed = true;
      const missed = !sameNews(news, ferry);
      if (w.unpublished !== null || missed || capacity !== ferry.capacity
        || takesGuestsIn(session.doc, news.route.shipPort) !== (ferry.guests !== false)) {
        publish(w, ferry, w.unpublished !== null || missed, w.unpublished, capacity);
      }
      w.unpublished = null;
    }
    const sameStation = safe(deps.sameStation, null)
      ?? ((stop: RouteStop, roomId: string) => roomId === stop.berth?.roomId);
    if (!isRouteRunning(news.route)) {
      load(w, ferry, null, false, sameStation, now);
      return;
    }
    // A newer route on another port than the entry here names (the refresh
    // above tells this board, and a watch on that port takes over): the
    // berthing and the gates' claims are this watch's port's, so nothing is
    // done by it.
    if (news.route.shipPort !== w.port) return;
    // 🚚 A DEPART casting the ferry off under the shared hold (shipDoc.ts)
    // has its docks until it ends: this keeper neither docks it back nor
    // casts it off, nor writes its stay, meanwhile (as a rider's keeper
    // stands aside: routeKeeper.ts). The gate still follows its port (1.).
    if (castOffHoldIn(session.doc.getMap(SHIP_MAP), now)) return;
    const look = ferryLook({
      doc: session.doc,
      capacity,
      now,
      sameStation,
      memory: w.memory,
      towing: safe(() => deps.towing?.(w.ship, now) === true, false),
      old: mayBeOld(w.openedAt > now ? woke : Math.max(w.openedAt, woke), now, () => safe(() => deps.othersKeep?.(w.ship, session.doc) === true, false)),
      room: w.ship,
      cache: w.ferryCache,
    });
    if (!look) return;
    const mem = look.view.memory;
    w.memory = mem;
    const route = look.view.route;
    const near = (doorId: string) => nearOf(w, doorId);
    const roomId = room;

    if (mine(w, session, look, now)) return;

    // 2. The ferry's riders' decision, on the ferry's own doc.
    const step = keeperStep(look.view);
    // Where the ferry's port would put its module at each gate.
    const overlap = (g: GateView): string | null => (berthing ? overlapAt(w, g.doorId, berthing) : null);
    // 🚚🎚️ Is the current stop's station still where the route copied it,
    // by this game's directory (as riders' keepers judge it)?
    const stop = route.stops[look.view.flight.stopIndex];
    const moved = !!stop && step.kind === 'dock'
      && (stop.site ? !!deps.site && safe(() => deps.site!(now), null) !== stop.stationId
        : safe(() => stopStationMoved(stop, (deps.station ?? directoryStationFor)(stop)), false));
    const later = safe(deps.later, NO_LATER);
    const move = gateMove({ step, look, gates, settling: retired, roomId, shipRoomId: w.ship, near, overlap, moved, later, now });
    const dockLocked = (): boolean => safe(() => deps.dockLocked?.([roomId, w.ship], now) === true, false);
    switch (move.kind) {
      case 'none':
        if (move.why === 'no-gate' || move.why === 'overlap' || move.why === 'moved') {
          mem.nextPassAt = now + KEEPER_RETRY_MS;
          mem.verdict = 'none';
        }
        if (move.why === 'overlap') {
          safe(() => deps.note?.(move.gate.doorId, `Can't dock ${ferry.name} here: it would overlap ${move.module}.`, 'bad'), undefined);
        }
        load(w, ferry, look, gates.some((g) => holdsDock(look.port, near(g.doorId))), sameStation, now);
        return;
      case 'write': {
        const what = JSON.stringify([move.why, route.startedAt, move.entry.legSeq]);
        if (w.due?.what !== what) w.due = { what, since: now };
        if (now - w.due.since < later.write) return;
        mem.wroteAt[move.why] = now;
        const since = Y.encodeStateVector(session.doc);
        const wrote = writeRouteCheckpointIn(session.doc, session.doc.getMap(SHIP_MAP), route.startedAt, move.entry, now);
        if (!wrote) return;
        // Boards hear of it only once the ferry's room holds it.
        w.busy = true;
        const gen = generation;
        const legSeq = move.entry.legSeq;
        void session.confirm(since, GATE_ACK_MS).then((ok) => {
          if (gen !== generation) return;
          w.busy = false;
          if (!ok) {
            // It may never land: a fresh session reads what the ferry's room
            // does hold (the keeper writes it again if it is missing).
            w.unpublished = legSeq;
            unacked(w, false);
            return;
          }
          w.ackBackoffMs = 0;
          publish(w, ferry, true, legSeq, capacity);
          if (move.why === 'restart') {
            const gate = gates.find((g) => holdsFerry(g.record, w.ship, route.shipPort));
            if (gate) safe(() => deps.note?.(gate.doorId, `${ferry.name} was still docked after its departure: its stay starts again.`, 'warn'), undefined);
          }
        });
        return;
      }
      case 'cast-off': {
        if (dockLocked()) return;
        mem.castOff = true;
        w.managed.add(move.gate.doorId);
        const end = gateEnd(w, move.gate.doorId, roomId);
        const { wrote, since, moving } = stationCastOff({
          doc: session.doc, address: w.address, gate: end, shipRoomId: w.ship, shipPort: route.shipPort, now,
        });
        // 🚚 Learn the move that held it, as a far session does (farDoorWrite):
        // this game's own lock then holds the gate too, until it arrives.
        if (moving) rememberMovesIn(session.doc);
        if (!wrote) return;
        w.busy = true;
        const gen = generation;
        void session.confirm(since, GATE_ACK_MS).then((ok) => {
          if (gen !== generation) return;
          w.busy = false;
          safe(() => deps.note?.(move.gate.doorId, ok
            ? `Cast off ${ferry.name} on its timetable.`
            : `Cast off ${ferry.name}, but its module did not confirm yet.`, ok ? 'ok' : 'warn'), undefined);
          if (!ok) {
            unacked(w, true);
            return;
          }
          // Both ends let go: nothing is left between that gate and the ferry.
          w.ackBackoffMs = 0;
          w.managed.delete(move.gate.doorId);
        });
        return;
      }
      case 'dock': {
        if (!berthing || dockLocked() || !safe(deps.mayPair, true)) {
          mem.nextPassAt = now + KEEPER_RETRY_MS;
          return;
        }
        w.busy = true;
        mem.passing = true;
        w.managed.add(move.gate.doorId);
        const gen = generation;
        const legSeq = look.view.flight.legSeq;
        const run = route.startedAt;
        const stopIndex = look.view.flight.stopIndex;
        // The stay the ferry's route still rules, as this look found it: a
        // hand DEPART that began and ended meanwhile paused the route.
        const inStay = (): boolean => {
          const again = ferryLook({ doc: session.doc, capacity, now: clock(), sameStation, memory: null });
          const f = again?.view.flight;
          return !!f && again!.view.route.startedAt === run && f.legSeq === legSeq && f.stopIndex === stopIndex
            && f.status === 'docked';
        };
        void stationDock({
          session,
          gate: gateEnd(w, move.gate.doorId, roomId),
          shipRoomId: w.ship,
          shipPort: route.shipPort,
          berthing,
          now: clock,
          wait,
          inStay,
        }).then((r) => {
          if (gen !== generation) return;
          w.busy = false;
          if (r.ok) {
            // Both ends hold this stamp now.
            w.settled.add(stampKey(move.gate.doorId, r.dockedAt));
            w.ackBackoffMs = 0;
          } else if (r.reason === 'unconfirmed') {
            // The gate keeps its claim, unsettled, and a fresh session reads
            // whether the ferry's side landed.
            unacked(w, false);
          } else if (r.releaseUnconfirmed) {
            // A dock withdrawn whose release the ferry's room never took: a
            // fresh session reads whether its port let go (reconcile lets it
            // go again).
            unacked(w, true);
          }
          const m = w.memory;
          if (!m || m.run !== run || m.legSeq !== legSeq) return;
          m.passing = false;
          m.answeredAt = clock();
          if (r.ok) {
            m.verdict = 'docked';
            m.nextPassAt = clock();
            m.backoffMs = KEEPER_RETRY_MS;
            if (!r.joined) safe(() => deps.note?.(move.gate.doorId, `Docked ${ferry.name} automatically.`, 'ok'), undefined);
          } else {
            m.verdict = 'none';
            m.nextPassAt = clock() + m.backoffMs;
            m.backoffMs = Math.min(m.backoffMs * 2, KEEPER_RETRY_MAX_MS);
          }
        }, (err) => {
          console.warn('[gate] dock failed:', err);
          if (gen !== generation) return;
          w.busy = false;
          const m = w.memory;
          if (m && m.run === run && m.legSeq === legSeq) {
            m.passing = false;
            m.nextPassAt = clock() + m.backoffMs;
          }
        });
        return;
      }
    }
  };

  /** Does the gate hold a pairing to `w`'s ferry that both ends were seen
   *  to hold? */
  const settledAt = (w: Watch, g: GateView, shipPort: string): boolean =>
    holdsFerry(g.record, w.ship, shipPort) && w.settled.has(pairKey(g.doorId, g.record));

  /** One watch, one tick. `ferry` is its ferry's departures entry here, or
   *  null when that no longer calls here by the watch's port (a newer route
   *  leaves this room out or calls by another port, or the capped map evicted
   *  the entry): then what the watch left under way at a gate is still
   *  settled, by its port and the address it last dialled, and nothing else
   *  is done. Returns whether the watch is still wanted: with no entry, only
   *  while something is left to settle. */
  const tend = (
    w: Watch,
    ferry: DepartureFerry | null,
    gates: GateView[],
    doors: ReadonlyMap<string, DoorRecord>,
    now: number,
  ): boolean => {
    if (w.busy || w.dialing) return true;
    const shipPort = w.port;
    const noted = safe(() => deps.noted?.(w.ship), undefined);
    const berthing = ferryBerthingIn(doors, w.ship, shipPort, noted);
    const running = ferry !== null && isRouteRunning(ferry.route);
    // Another ship at the same gate would make this room forget the ferry.
    const toNote = running ? berthToNote(doors, w.ship, shipPort, noted) : null;
    if (toNote) safe(() => deps.noteBerth?.(w.ship, toNote), undefined);
    // Gates this ferry is any business of: holding it, or (its route
    // running) admitting it, free or not: one may free just before the
    // ferry arrives, and a session dialled only then could open after its
    // stay has ended (dockableGates says, as it docks, which is free).
    const holding = gates.filter((g) => holdsFerry(g.record, w.ship, shipPort));
    for (const g of holding) w.managed.add(g.doorId);
    // A gate switched off since (read whatever its setting) is settled, never
    // used again; once both ends hold its dock it is no longer this keeper's.
    const retired: GateView[] = [];
    for (const doorId of [...w.managed]) {
      if (gates.some((g) => g.doorId === doorId)) continue;
      const g: GateView = { doorId, record: safe(() => (deps.door ? deps.door(doorId) : doors.get(doorId)), undefined), retired: true };
      if (settledAt(w, g, shipPort)) w.managed.delete(doorId);
      else retired.push(g);
    }
    // So is any other door of this room holding a dock that names the
    // ferry's port, whatever its gate setting: a claim a keeper left at a
    // gate switched off as it settled (the keeper reset before it could take
    // it back, so nothing here remembers it), or a dock made there by hand.
    // A session reads it until both ends are seen to hold it: a claim the
    // ferry's port never took is let go once held GATE_STALE_MS, and a dock
    // both ends hold is left to people. (A keeper's claim always names the
    // port: a record naming none may be a dock by another of its doors.)
    // And any other door here that let go of the ferry by its port: a
    // cast-off or a release whose keeper reset before the ferry's room
    // acknowledged it (its gate's AUTO-DOCK switched off since, so nothing
    // here remembers it) leaves the port holding a dock this room let go of.
    // A session lets the port go too; such a door keeps none open itself.
    const letGo: GateView[] = [];
    for (const [doorId, rec] of doors) {
      if (w.managed.has(doorId) || gates.some((g) => g.doorId === doorId)) continue;
      if (holdsFerry(rec, w.ship, shipPort) && rec.farDoor === shipPort) retired.push({ doorId, record: rec, retired: true });
      else if (rec.paired === false && rec.dock?.farDoor === shipPort && roomOf(rec.retiredAddress) === w.ship) {
        letGo.push({ doorId, record: rec, retired: true, letGo: true });
      }
    }
    const admitting = running && !!berthing && gates.some((g) => admitsFerry(g, w.ship));
    // A gate it has business at where the two ends are not known to agree:
    // a claim the ferry's port has not been seen to hold, a gate that let go
    // of the ferry or took another pairing (the port may still hold it), or
    // a gate switched off with something still under way.
    const watched = [...gates.filter((g) => w.managed.has(g.doorId)), ...retired];
    const pending = watched.some((g) => !settledAt(w, g, shipPort));
    // That, or a write of its own to the ferry's side never acknowledged,
    // keeps a session whatever the route does, until the two ends agree
    // (reconcile); and so does a checkpoint never acknowledged, until every
    // stop is told what the ferry's room holds (act), while the ferry still
    // calls here.
    const unsettled = w.repair || pending || (ferry !== null && w.unpublished !== null);
    if (!ferry && !unsettled) return false;
    // A watch no session has read yet (Watch.probed), of a ferry this room
    // can dial.
    const unprobed = !w.probed && !!berthing;
    if (holding.length === 0 && !admitting && !unsettled && !unprobed) {
      hangUp(w);
      return true;
    }
    // Planned on tanks the ferry may really hold (lookCapacity), never fewer:
    // a session is what reads them.
    const look = ferry && running
      ? stationLook({ ...ferry, capacity: lookCapacity(ferry.capacity, w.capacityRead) }, room, boardDocksOf(doors, w.ship), now, w.stationCache, w.aheadCache)
      : null;
    // It reads the ferry's doors at once, unless its timetable will bring a
    // session anyway (a gate here admits it, and its route runs on, unpaused,
    // toward a call here): with no gate here admitting it, or its route
    // paused, ended or finished, none would, and a dock its port holds alone
    // to one of these gates would stay (gateFixes takes it or lets it go).
    const probing = unprobed && !(admitting && !!look?.f && !look.f.paused && look.f.ended === null);
    const loading = safe(() => loaderWants({ doc: deps.doc?.(), ship: w.ship, route: ferry?.route ?? null, look, memory: w.loader, now }), false);
    if (!unsettled && !probing && !loading && !(look && gateSessionWanted(look, now))) {
      hangUp(w);
      return true;
    }
    if (!w.session) {
      const address = berthing?.address
        ?? watched.map((g) => (holdsFerry(g.record, w.ship, shipPort) ? g.record.connectedRoomAddress : '')).find(Boolean)
        // Nothing here names the ferry any more (its gate took another
        // pairing) and its port may still hold that gate: the address this
        // keeper last dialled it by.
        ?? (unsettled && w.address ? w.address : undefined);
      if (address && now >= w.nextDialAt) dial(w, address);
      return true;
    }
    if (w.session.closed) {
      hangUp(w);
      w.nextDialAt = now + GATE_REDIAL_MS;
      return true;
    }
    if (now - w.openedAt >= GATE_SESSION_MAX_MS && !(look && callClose(look, now))) {
      hangUp(w);
      w.nextDialAt = now;
      return true;
    }
    act(w, ferry, gates, [...retired, ...letGo], berthing, now);
    return true;
  };

  const reset = (): void => {
    generation++;
    for (const w of watches.values()) hangUp(w);
    watches.clear();
    room = '';
  };

  return {
    tick(): void {
      if (!safe(deps.ready, false)) return;
      const roomId = safe(deps.roomId, '');
      if (roomId !== room) {
        reset();
        room = roomId;
      }
      if (!roomId) return;
      const now = clock();
      woke = awake(now, safe(deps.offline, false));
      safe(() => deps.tendMiners?.(now), undefined);
      const gates = safe(deps.gates, null);
      const snapshot = gates ? safe(deps.doors, null) : null;
      // This room's gates or doors are more than a look reads (a peer may
      // have flooded them): a gate or a dock left out could be the one a step
      // is about, so nothing is done, and no session held, until they are
      // not. What each watch has left to settle is kept.
      if (!gates || !snapshot) {
        for (const w of watches.values()) if (!w.busy && !w.dialing) hangUp(w);
        return;
      }
      // Each gate's record as read by its id, over the room's snapshot.
      const doors = new Map(snapshot);
      for (const g of gates) if (g.record) doors.set(g.doorId, g.record);
      // The rooms docked at a door of this room that is no auto-dock gate: a
      // ferry among them may hold a claim a keeper left there (tend). And the
      // ferries (by route port) such a door let go of: a keeper that reset
      // before the ferry's room took its cast-off or release may have left
      // the port holding that dock (tend's letGo), so a fresh keeper reads it.
      const dockedAtOthers = new Set<string>();
      const letGoAtOthers = new Set<string>();
      for (const [doorId, rec] of doors) {
        if (gates.some((g) => g.doorId === doorId)) continue;
        if (rec.paired === true) {
          if (!isDockChain(rec.segments)) continue;
          const ship = roomOf(rec.connectedRoomAddress);
          if (ship) dockedAtOthers.add(ship);
        } else if (rec.dock?.farDoor) {
          const ship = roomOf(rec.retiredAddress);
          if (ship) letGoAtOthers.add(watchKey(ship, rec.dock.farDoor));
        }
      }
      // No auto-dock gate here, no dock at another door or one let go of,
      // and nothing left to settle at a gate switched off since, or to tell
      // the stops: nothing to watch.
      if (
        gates.length === 0 && dockedAtOthers.size === 0 && letGoAtOthers.size === 0
        && ![...watches.values()].some((w) => w.managed.size > 0 || w.repair || w.unpublished !== null)
      ) {
        for (const w of watches.values()) hangUp(w);
        watches.clear();
        return;
      }
      const seen = new Set<string>();
      for (const ferry of safe(deps.ferries, [] as readonly DepartureFerry[])) {
        // A route that is not running (finished) is tended too: a gate's
        // claim on its ferry is still settled.
        if (!ferry.route.stops.some((s) => s.berth?.roomId === roomId)) continue;
        const key = watchKey(ferry.shipRoomId, ferry.route.shipPort);
        // With no auto-dock gate here, a ferry is this keeper's business only
        // while docked at another door, or let go of there by its port, or
        // while its watch has something left.
        if (gates.length === 0 && !dockedAtOthers.has(ferry.shipRoomId) && !letGoAtOthers.has(key) && !watches.has(key)) continue;
        const w = watchOf(ferry.shipRoomId, ferry.route.shipPort);
        seen.add(key);
        try {
          tend(w, ferry, gates, doors, now);
        } catch (err) {
          console.warn('[gate] keeper tick failed:', err);
        }
      }
      // A watch whose ferry no longer calls here by its port settles what it
      // left under way at a gate first; then it is forgotten.
      for (const [key, w] of watches) {
        if (seen.has(key)) continue;
        let wanted = w.busy;
        if (!wanted) {
          try {
            wanted = tend(w, null, gates, doors, now);
          } catch (err) {
            // Kept: a failed tick is no reason to drop what is left to settle.
            wanted = true;
            console.warn('[gate] keeper tick failed:', err);
          }
        }
        if (wanted) continue;
        hangUp(w);
        watches.delete(key);
      }
    },

    reset,

    sessions(): string[] {
      return [...watches.values()].filter((w) => w.session || w.dialing).map((w) => w.ship);
    },
  };
}
