/**
 * ⚓ What the flight computer's DOCKING app shows (helmCrtDocking.ts), worked
 * out from plain reads: how far the ship is with its docking, every gate of
 * the station it looks at, and what the pilot can do with each. No DOM, no
 * session and no clock of its own.
 *
 * A station's gates are known from two places. This game's station list
 * (stationDirectory.ts) has them as of the last word from the station. The
 * gate's own room, while gateLink.ts has it on the line, has them now, so it
 * wins: its ports are the gates, and one it no longer has is gone. Whatever
 * is shown here, the station decides on the DOCK itself (farDoorWrite.ts).
 */

import type * as Y from 'yjs';
import { askIn, type AskAnswer } from './dockAsks';
import { HULL_KM, bodyOffset, type FreePose, type FreeReadout } from './freeFlight';
import type { ScopeView } from './dockScope';
import { dockPortsIn, gateAccessIn } from './doorPolicy';
import { readDoorFrom } from './doorsDoc';
import type { GateAsked } from './gateAsk';
import type { GateRoom } from './gateLink';
import type { FlightStatus } from './shipDoc';
import { roomIdFromSeed } from './stationAtlas';
import type { StationBerth, StationDestination } from './stationDirectory';

// ── The gates ────────────────────────────────────────────────────────────────

export type GateStatus =
  /** This ship is docked there. */
  | 'here'
  /** Open to any ship, and nobody there. */
  | 'free'
  /** Reserved for this ship, and nobody there. */
  | 'ours'
  /** By permission, which this ship or its captain has. */
  | 'cleared'
  /** By permission: asked for, no answer yet. */
  | 'asked'
  /** By permission: not asked for. */
  | 'ask'
  /** By permission: asked for, and turned down. */
  | 'refused'
  /** Another ship is docked there. */
  | 'taken'
  /** Reserved for another ship. */
  | 'reserved'
  | 'closed'
  /** This game holds no pass to the module the gate is in. */
  | 'no-pass';

export const GATE_WORDS: Record<GateStatus, string> = {
  here: 'YOU ARE DOCKED HERE',
  free: 'FREE',
  ours: 'RESERVED FOR YOU',
  cleared: 'CLEARED TO DOCK',
  asked: 'ASKED, NO ANSWER YET',
  ask: 'BY PERMISSION',
  refused: 'REFUSED',
  taken: 'TAKEN',
  reserved: 'RESERVED FOR ANOTHER SHIP',
  closed: 'CLOSED',
  'no-pass': 'NO PASS TO ITS MODULE',
};

export interface GateRow {
  /** Room and door: what the row is about, whatever else changes. */
  key: string;
  roomId: string;
  doorId: string;
  gate?: number;
  /** The module the gate is in, by name when known. */
  module: string;
  status: GateStatus;
  /** With `taken`: the ship there, by name when known. */
  by?: string;
  /** Read from the gate's own room just now, not from the station list. */
  live: boolean;
  /** What a DOCK there asks, or null with no pass to its room. */
  berth: StationBerth | null;
}

export type StationGates = Pick<StationDestination, 'berth' | 'berths' | 'unaddressed' | 'berthRooms'>;

export interface GateReads {
  station: StationGates;
  /** The ship's room. */
  ship: string;
  /** Where the ship's own ports are docked now: the far room, and the door
   *  there when the dock says. */
  docks: ReadonlyArray<{ roomId: string; farDoor?: string }>;
  /** This captain's identity key ('' when it has none). */
  pub: string;
  /** A pass this game holds for a room (shipArrival.berthPassFor). */
  passFor: (roomId: string) => string | undefined;
  /** A room's live copy, while it is on the line (gateLink.ts). */
  docOf: (roomId: string) => Y.Doc | null;
  /** A module's name, or '' when this game knows none. */
  nameOf: (roomId: string) => string;
  now: number;
}

export function gateKey(roomId: string, doorId: string): string {
  return `${roomId}|${doorId}`;
}

/** One gate as the station list has it. */
export type ListedGate = Omit<StationBerth, 'address' | 'farDoor'> & { roomId: string; doorId: string; address?: string };

/** The room a pass or an address names, or ''. */
export function roomOf(seed: string): string {
  try {
    return roomIdFromSeed(seed);
  } catch {
    return '';
  }
}

/** The station list's gates, with a pass to each where this game holds one. */
export function listedGates(o: Pick<GateReads, 'station' | 'passFor'>): ListedGate[] {
  const out = new Map<string, ListedGate>();
  const add = (roomId: string, doorId: string | undefined, g: Omit<StationBerth, 'address' | 'farDoor'>, address: string | undefined) => {
    if (!roomId || !doorId || out.has(gateKey(roomId, doorId))) return;
    out.set(gateKey(roomId, doorId), { ...g, roomId, doorId, ...(address ? { address } : {}) });
  };
  const own = o.station.berths ?? (o.station.berth ? [o.station.berth] : []);
  for (const { address, farDoor, ...g } of own) add(roomOf(address), farDoor, g, address);
  for (const { roomId, farDoor, ...g } of o.station.unaddressed ?? []) add(roomId, farDoor, g, o.passFor(roomId));
  return [...out.values()].sort(byGate);
}

/** Gate order: by number, then by door. */
export function byGate(a: { gate?: number; doorId: string }, b: { gate?: number; doorId: string }): number {
  return (a.gate ?? Infinity) === (b.gate ?? Infinity)
    ? (a.doorId < b.doorId ? -1 : a.doorId > b.doorId ? 1 : 0)
    : (a.gate ?? Infinity) - (b.gate ?? Infinity);
}

/** The rooms to look at for a station's gates, in gate order: each one its
 *  gates are in that this game holds a pass for. A station that lists no
 *  gate is looked at in the rooms it is known by. */
export function gateRooms(o: Pick<GateReads, 'station' | 'passFor'>): GateRoom[] {
  const out = new Map<string, GateRoom>();
  const add = (roomId: string, address: string | undefined) => {
    if (roomId && address && !out.has(roomId)) out.set(roomId, { roomId, address });
  };
  for (const g of listedGates(o)) add(g.roomId, g.address);
  for (const roomId of o.station.berthRooms ?? []) add(roomId, o.passFor(roomId));
  return [...out.values()];
}

/** Every gate of a station, in gate order. */
export function gateRows(o: GateReads): GateRow[] {
  const listed = listedGates(o);
  const rows: GateRow[] = [];
  const nameOf = (roomId: string) => o.nameOf(roomId) || 'A MODULE';
  const dockedAt = (roomId: string, doorId: string, partner = '') =>
    o.docks.some((d) => d.roomId === roomId && (d.farDoor !== undefined ? d.farDoor === doorId : partner === o.ship));

  const live = new Set<string>();
  for (const { roomId, address } of gateRooms(o)) {
    const doc = o.docOf(roomId);
    if (!doc) continue;
    live.add(roomId);
    for (const port of dockPortsIn(doc)) {
      const known = listed.find((g) => g.roomId === roomId && g.doorId === port.doorId);
      const rec = readDoorFrom(doc, port.doorId);
      const partner = rec?.paired ? roomOf(rec.connectedRoomAddress) : '';
      const status = liveStatus(doc, port.doorId, o, {
        here: dockedAt(roomId, port.doorId, partner),
        // Its end of a dock this ship has let go of holds nobody.
        taken: rec?.paired === true && partner !== o.ship,
      });
      // The door's place as its room has it now, else as the list last did.
      const wall = port.wall ?? known?.farWall;
      const lateral = port.wall !== undefined ? port.lateral : known?.farLateral;
      rows.push({
        key: gateKey(roomId, port.doorId),
        roomId,
        doorId: port.doorId,
        ...(port.gate !== undefined ? { gate: port.gate } : {}),
        module: nameOf(roomId),
        status,
        ...(status === 'taken' && partner && o.nameOf(partner) ? { by: o.nameOf(partner) } : {}),
        live: true,
        berth: {
          address,
          farDoor: port.doorId,
          ...(wall !== undefined ? { farWall: wall } : {}),
          ...(lateral !== undefined ? { farLateral: lateral } : {}),
          ...(port.gate !== undefined ? { gate: port.gate } : {}),
        },
      });
    }
  }

  for (const g of listed) {
    if (live.has(g.roomId)) continue;
    const { roomId, doorId, address, occupied: _o, access: _a, reservedFor: _r, ...pose } = g;
    rows.push({
      key: gateKey(roomId, doorId),
      roomId,
      doorId,
      ...(g.gate !== undefined ? { gate: g.gate } : {}),
      module: nameOf(roomId),
      status: dockedAt(roomId, doorId) ? 'here' : listedStatus(g, o.ship),
      live: false,
      berth: address ? { address, farDoor: doorId, ...pose } : null,
    });
  }
  return rows.sort(byGate);
}

function liveStatus(doc: Y.Doc, doorId: string, o: Pick<GateReads, 'ship' | 'pub' | 'now'>, held: { here: boolean; taken: boolean }): GateStatus {
  if (held.here) return 'here';
  if (held.taken) return 'taken';
  const gate = gateAccessIn(doc, doorId, o.pub || undefined, o.ship, o.now);
  switch (gate.access) {
    case 'open': return 'free';
    case 'closed': return 'closed';
    case 'reserved': return gate.reservedFor === o.ship ? 'ours' : 'reserved';
    case 'pass': {
      if (gate.granted) return 'cleared';
      const ask = askIn(doc, doorId, o.ship, o.now);
      return !ask ? 'ask' : ask.answer === 'refused' ? 'refused' : 'asked';
    }
  }
}

function listedStatus(g: ListedGate, ship: string): GateStatus {
  if (g.occupied) return 'taken';
  if (g.access === 'closed') return 'closed';
  if (g.access === 'reserved' && g.reservedFor !== ship) return 'reserved';
  if (!g.address) return 'no-pass';
  if (g.access === 'reserved') return 'ours';
  // Whether this captain has permission, only the gate's own room says.
  return g.access === 'pass' ? 'ask' : 'free';
}

/** What a row says of its gate. */
export function gateSays(row: Pick<GateRow, 'status' | 'by'>): string {
  return row.status === 'taken' && row.by ? `TAKEN BY ${row.by.toUpperCase()}` : GATE_WORDS[row.status];
}

export function gateLabel(row: Pick<GateRow, 'gate'>): string {
  return row.gate === undefined ? 'GATE -' : `GATE ${row.gate}`;
}

/** What came of an ask, on the DOCKING app's screen. */
export function askedWords(asked: GateAsked, gate: string): string {
  switch (asked) {
    case 'asked': return `ASKED FOR ${gate}. ITS OWNER HAS A DAY TO ANSWER: YOU HEAR IT ABOARD.`;
    case 'cleared': return `THE SHIP MAY DOCK AT ${gate}.`;
    case 'shut': return `${gate} DOCKS NO SHIP BY PERMISSION ANY MORE.`;
    case 'unheard': return `${gate}: THE STATION DID NOT HEAR THE ASK. TRY AGAIN IN A MOMENT.`;
  }
}

/** What the pilot hears when the station answers an ask, the DOCKING app
 *  open or not. */
export function answerSays(answer: AskAnswer, gate: number | undefined, station: string): string {
  const which = gate === undefined ? 'the gate you asked for' : `gate ${gate}`;
  return answer === 'cleared'
    ? `${station} cleared your ship to dock at ${which}, for a day.`
    : `${station} turned your ship down for ${which}.`;
}

// ── What the pilot can do with a gate ────────────────────────────────────────

/** dock: the ship is at rest beside the station. pick: it is not there yet,
 *  so the pilot picks the gate it tries first. look: neither. */
export type GateMode = 'dock' | 'pick' | 'look';

export type GateAct = 'dock' | 'pick' | 'unpick' | 'ask' | 'ask-again' | 'take-back';

export const ACT_WORDS: Record<GateAct, string> = {
  dock: 'DOCK',
  pick: 'PICK',
  unpick: 'UNPICK',
  ask: 'ASK TO DOCK',
  'ask-again': 'ASK AGAIN',
  'take-back': 'TAKE IT BACK',
};

/** `call`: the gate's room is not on the line, and is there to be called. */
export function gateAct(row: Pick<GateRow, 'status' | 'live' | 'berth'>, mode: GateMode, picked: boolean, call = false): GateAct | null {
  if (mode === 'look') return null;
  switch (row.status) {
    case 'free':
    case 'ours':
    case 'cleared':
      if (!row.berth) return null;
      return mode === 'dock' ? 'dock' : picked ? 'unpick' : 'pick';
    // Asking writes in the gate's own room: on the line, or called for it.
    case 'ask': return row.live || call ? 'ask' : null;
    case 'refused': return row.live ? 'ask-again' : null;
    case 'asked': return row.live ? 'take-back' : null;
    // A pick on a gate that shut or filled since can still be taken off.
    default: return mode === 'pick' && picked ? 'unpick' : null;
  }
}

// ── Where the ship is with its docking ───────────────────────────────────────

export type DockPhase =
  /** Not a ship: a station's own module. */
  | 'station'
  | 'docked'
  /** At rest beside a station, not docked. */
  | 'beside'
  /** At rest in open orbit, or where this game knows no station. */
  | 'adrift'
  /** Cast off, waiting for its launch window. */
  | 'hold'
  | 'fly'
  /** Letting go of its docks: the other side is being told. */
  | 'leaving'
  /** Arrived, a dock under way. */
  | 'docking'
  /** Flown by hand. */
  | 'free';

export function dockPhase(s: {
  status: FlightStatus;
  /** The flight waits for its burn (helmRoute.helmFlightFigures). */
  holding: boolean;
  grounded: boolean;
  /** One of its ports holds a dock. */
  docked: boolean;
  /** A DEPART casts it off, or an UNDOCK runs on one of its ports. */
  leaving: boolean;
  /** A dock runs on one of its ports. */
  busy: boolean;
  /** Where it is, is a station this game lists. */
  listed: boolean;
}): DockPhase {
  switch (s.status) {
    case 'redocking': return 'docking';
    case 'undocking': return 'hold';
    case 'in-flight': return s.holding ? 'hold' : 'fly';
    case 'free-flight': return 'free';
    case 'docked':
      if (s.grounded) return 'station';
      if (s.leaving) return 'leaving';
      if (s.busy) return 'docking';
      return s.docked ? 'docked' : s.listed ? 'beside' : 'adrift';
  }
}

/** How the pilot can use the gates of the station looked at: `here` is the
 *  one the ship rests at, any other is one to fly to. */
export function gateMode(phase: DockPhase, here: boolean, mayFly: boolean): GateMode {
  if (!mayFly) return 'look';
  switch (phase) {
    case 'station':
    case 'docking': return 'look';
    case 'docked':
    case 'leaving': return here ? 'look' : 'pick';
    case 'beside': return here ? 'dock' : 'pick';
    case 'adrift':
    case 'hold':
    case 'fly':
    case 'free': return 'pick';
  }
}

// ── Before leaving ───────────────────────────────────────────────────────────

export interface LeaveCheck {
  ok: boolean;
  text: string;
}

/** What stands between the ship and leaving, one line each. DEPART and UNDOCK
 *  & FLY make their own checks: these name the ones a pilot can see to. */
export function leaveChecks(s: { engines: number; tanks: number; fuel: number; capacity: number; gangways: number; docks: number }): LeaveCheck[] {
  const lacks = [...(s.engines < 1 ? ['AN ENGINE'] : []), ...(s.tanks < 1 ? ['A FUEL TANK'] : [])];
  return [
    lacks.length > 0
      ? { ok: false, text: `NEEDS ${lacks.join(' AND ')} TO FLY` }
      : { ok: true, text: 'ENGINE, TANK AND HELM FITTED' },
    ...(s.capacity > 0
      ? [{ ok: s.fuel > 0, text: s.fuel > 0 ? `FUEL ${Math.floor(s.fuel)} OF ${s.capacity}` : 'THE TANKS ARE EMPTY' }]
      : []),
    s.gangways > 0
      ? { ok: false, text: `${s.gangways} GANGWAY${s.gangways === 1 ? '' : 'S'} HOLD${s.gangways === 1 ? 'S' : ''} IT: TAKE ${s.gangways === 1 ? 'IT' : 'THEM'} DOWN AT THE DOOR` }
      : { ok: true, text: s.docks > 0 ? `${s.docks} DOCK${s.docks === 1 ? '' : 'S'} TO LET GO, NO GANGWAY` : 'NOTHING HOLDS IT' },
  ];
}

// ── The scope ────────────────────────────────────────────────────────────────

/** A port this far off the nose sits at the scope's edge. */
const EDGE_BEARING = Math.PI / 3;

/** How near the port looks from `km` away: 0 from 5,000 km, about 0.45 as
 *  the ship enters the docking zone, 0.6 against the hull bubble. */
export function nearFromKm(km: number): number {
  const far = Math.log10(5000);
  const hull = Math.log10(HULL_KM);
  const at = Math.log10(Math.max(HULL_KM, Math.min(5000, km)));
  return Math.round(((far - at) / (far - hull)) * 0.6 * 1000) / 1000;
}

/** Where the port sits on the scope while the ship is flown by hand: as far
 *  off the cross as the station is off the nose, and low when behind. */
export function freeScopePort(pose: FreePose, r: FreeReadout, now: number): ScopeView['port'] {
  if (!r.nearest) return null;
  const off = bodyOffset(pose, r.nearest.station.pointAt(now));
  const bearing = Math.atan2(off.right, off.fwd);
  const dx = Math.max(-1, Math.min(1, bearing / EDGE_BEARING));
  return { near: nearFromKm(r.nearest.distanceKm), dx, dy: Math.abs(bearing) > Math.PI / 2 ? -0.6 : 0, shut: false };
}

/** The port on the scope in every other phase. `progress`: the flight's share
 *  done (0 … 1); `closing`: how far a dock or undock under way has come, by
 *  the clock alone (0 … 1), since neither reports a distance. */
export function scopePort(phase: DockPhase, o: { progress: number; closing: number }): ScopeView['port'] {
  const at = (near: number, shut = false) => ({ near, dx: 0, dy: 0, shut });
  const share = (v: number) => Math.min(1, Math.max(0, v));
  switch (phase) {
    case 'docked': return at(1, true);
    case 'leaving': return at(0.9 - 0.35 * share(o.closing));
    case 'beside': return at(0.55);
    case 'docking': return at(0.55 + 0.35 * share(o.closing));
    case 'hold': return at(0);
    case 'fly': return at(0.5 * share(o.progress));
    default: return null;
  }
}
