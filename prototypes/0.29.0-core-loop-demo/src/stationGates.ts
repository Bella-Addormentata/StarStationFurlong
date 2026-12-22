/**
 * 🛂 What the GATES page at a station's helm shows (stationGatesUI.ts),
 * worked out from plain reads: every gate of the station, the ship docked
 * there, who may dock, and the ships that ask to. No DOM, no session and no
 * clock of its own.
 *
 * A gate is read from its own room where that is open to this game: the room
 * the helm stands in, and the station's other rooms while gateLink.ts has them
 * on the line. The others are shown as this game's station list has them, and
 * can only be looked at. A station the list does not have (gangways, but never
 * saved) has the gates of the helm's own room.
 */

import type * as Y from 'yjs';
import { isDockChain } from './adapter';
import { ASK_ACT_ANSWER, answerAskIn, askIn, askRows, dropAskIn, readAsksIn, type AskAct, type AskRow } from './dockAsks';
import { dockPortsIn, gateAccessIn, writeGateAccessIn, type GateAccess } from './doorPolicy';
import { readDoorFrom } from './doorsDoc';
import type { GateRoom } from './gateLink';
import { byGate, gateKey, gateLabel, gateRooms, listedGates, roomOf, type StationGates } from './helmDocking';
import type { BuildKind, ModuleBuildRecord } from './moduleBuild';
import { doorsHeldIn } from './moduleBuildDoc';

/** A module on a gate's other side. */
export interface GatePartner {
  roomId: string;
  /** '' when this game knows no name for it. */
  name: string;
}

export interface StationGateRow {
  /** Room and door: what the row is about, whatever else changes. */
  key: string;
  roomId: string;
  doorId: string;
  gate?: number;
  /** The module the gate is in, by name when known. */
  module: string;
  /** In the room the helm stands in. */
  here: boolean;
  /** Read from the gate's own room just now, not from the station list. */
  live: boolean;
  /** This game can call the gate's room: it stands there, or holds a pass. */
  reachable: boolean;
  /** What is on the gate's other side, and whether by a gangway: a door
   *  joined by one keeps its dock port, and nothing docks there. */
  joined: (GatePartner & { gangway: boolean }) | null;
  /** 🏗️ The module that robots build there, or take apart, or whose end cap
   *  with the gate in it they took off. The gate is closed to every ship
   *  meanwhile, whatever it is set to. */
  building?: Pick<ModuleBuildRecord, 'kind' | 'name'>;
  access: GateAccess;
  /** With `reserved`: the one ship that may dock here. */
  reservedFor?: GatePartner;
  /** The ships that ask, and the ones cleared: only where it docks ships by
   *  permission, which is where they count. */
  asks: AskRow[];
  /** owner: this player sets the gate · not-yours: another player does ·
   *  no-line: its room is not on the line, so nobody can from here. */
  rights: 'owner' | 'not-yours' | 'no-line';
}

export interface StationGateReads {
  /** The station as the list has it, or null when it is not on it. */
  station: StationGates | null;
  /** The room the helm stands in, a part of the station. */
  here: string;
  /** A pass this game holds for a room (shipArrival.berthPassFor). */
  passFor: (roomId: string) => string | undefined;
  /** A room's live copy: the helm's own, or one on the line (gateLink.ts). */
  docOf: (roomId: string) => Y.Doc | null;
  /** A module's name, or '' when this game knows none. */
  nameOf: (roomId: string) => string;
  /** What this game last knew to be on a door's other side. */
  partnerOf: (roomId: string, doorId: string) => { roomId: string; gangway: boolean } | null;
  /** Does this player own the module (its gates are theirs to set)? */
  owns: (roomId: string, doc: Y.Doc) => boolean;
  now: number;
}

/** The station's other rooms with gates, to call: all but the helm's own. */
export function stationGateRooms(o: Pick<StationGateReads, 'station' | 'here' | 'passFor'>): GateRoom[] {
  return o.station ? gateRooms({ station: o.station, passFor: o.passFor }).filter((r) => r.roomId !== o.here) : [];
}

/** Every gate of the station, in gate order. */
export function stationGateRows(o: StationGateReads): StationGateRow[] {
  const listed = o.station ? listedGates({ station: o.station, passFor: o.passFor }) : [];
  const rows: StationGateRow[] = [];
  const module = (roomId: string) => o.nameOf(roomId) || 'A module';

  const live = new Set<string>();
  for (const roomId of [o.here, ...stationGateRooms(o).map((r) => r.roomId)]) {
    const doc = o.docOf(roomId);
    if (!roomId || !doc) continue;
    live.add(roomId);
    const owner = o.owns(roomId, doc);
    const held = doorsHeldIn(doc);
    for (const port of dockPortsIn(doc)) {
      const rec = readDoorFrom(doc, port.doorId);
      const gate = gateAccessIn(doc, port.doorId);
      const build = held.get(port.doorId);
      // A ship this game never met is listed by its room id: the name it asked
      // with says more.
      const partner = (id: string): GatePartner => {
        const known = o.nameOf(id);
        const asked = known === '' || known === id ? askIn(doc, port.doorId, id, o.now)?.shipName : undefined;
        return { roomId: id, name: asked ?? known };
      };
      const joinedTo = rec?.paired ? roomOf(rec.connectedRoomAddress) : '';
      rows.push({
        key: gateKey(roomId, port.doorId),
        roomId,
        doorId: port.doorId,
        ...(port.gate !== undefined ? { gate: port.gate } : {}),
        module: module(roomId),
        here: roomId === o.here,
        live: true,
        reachable: true,
        joined: rec?.paired ? { ...partner(joinedTo), gangway: !isDockChain(rec.segments) } : null,
        ...(build ? { building: { kind: build.kind, name: build.name } } : {}),
        access: gate.access,
        ...(gate.reservedFor ? { reservedFor: partner(gate.reservedFor) } : {}),
        asks: gate.access === 'pass' ? askRows(readAsksIn(doc, o.now, port.doorId), o.now) : [],
        rights: owner ? 'owner' : 'not-yours',
      });
    }
  }

  for (const g of listed) {
    if (live.has(g.roomId)) continue;
    const known = (id: string): GatePartner => ({ roomId: id, name: o.nameOf(id) });
    const other = g.occupied ? o.partnerOf(g.roomId, g.doorId) : null;
    rows.push({
      key: gateKey(g.roomId, g.doorId),
      roomId: g.roomId,
      doorId: g.doorId,
      ...(g.gate !== undefined ? { gate: g.gate } : {}),
      module: module(g.roomId),
      here: false,
      live: false,
      reachable: g.address !== undefined,
      joined: g.occupied ? { ...known(other?.roomId ?? ''), gangway: other?.gangway ?? false } : null,
      access: g.access ?? 'open',
      ...(g.reservedFor ? { reservedFor: known(g.reservedFor) } : {}),
      asks: [],
      rights: 'no-line',
    });
  }
  return rows.sort(byGate);
}

/** The ships waiting for an answer at the gates of one room. */
export function shipsAsking(doc: Y.Doc, now: number): number {
  return dockPortsIn(doc)
    .filter((p) => gateAccessIn(doc, p.doorId).access === 'pass')
    .reduce((n, p) => n + readAsksIn(doc, now, p.doorId).filter((a) => a.answer === undefined).length, 0);
}

function asking(row: Pick<StationGateRow, 'asks'>): number {
  return row.asks.filter((a) => a.ask.answer === undefined).length;
}

// ── Who may dock ─────────────────────────────────────────────────────────────

export interface AccessChoice {
  access: GateAccess;
  label: string;
  /** What the gate is set to now. */
  on: boolean;
  /** False: a reservation, and no ship to reserve the gate for. */
  enabled: boolean;
  /** What it does, in a sentence. */
  title: string;
  /** With `reserved`: the ship's room. */
  reservedFor?: string;
}

function shipName(p: GatePartner): string {
  return p.name || 'the ship there';
}

/** A gate is reserved for the ship docked there now, else the one it is
 *  reserved for already. */
function toReserveFor(row: Pick<StationGateRow, 'joined' | 'reservedFor'>): GatePartner | null {
  return row.joined && !row.joined.gangway ? row.joined : row.reservedFor ?? null;
}

/** The four settings of a gate, as buttons. */
export function accessChoices(row: Pick<StationGateRow, 'access' | 'joined' | 'reservedFor'>): AccessChoice[] {
  const ship = toReserveFor(row);
  const choice = (access: GateAccess, label: string, title: string): AccessChoice =>
    ({ access, label, title, on: row.access === access, enabled: true });
  return [
    choice('open', 'OPEN', 'Any ship may dock here'),
    choice('pass', 'BY PERMISSION', 'A ship asks first, and you answer here'),
    {
      ...choice('reserved', 'RESERVED', ship ? `Only ${shipName(ship)} may dock here` : 'Only one ship may dock here: set it while that ship is docked'),
      enabled: ship !== null,
      ...(ship ? { reservedFor: ship.roomId } : {}),
    },
    choice('closed', 'CLOSED', 'No ship may dock here'),
  ];
}

/** What a button does to a gate: set who may dock, or answer a ship. */
export type GateChange =
  | { kind: 'access'; access: GateAccess; reservedFor?: string }
  | { kind: 'ask'; act: AskAct; ship: string; shipName: string };

/** Make it, in the gate's own room. False: there was nothing to change. Owner
 *  only: the caller checks. */
export function changeGateIn(doc: Y.Doc, doorId: string, c: GateChange, now: number): boolean {
  if (c.kind === 'access') return writeGateAccessIn(doc, doorId, c.access, c.reservedFor);
  const answer = ASK_ACT_ANSWER[c.act];
  if (answer !== null) return answerAskIn(doc, doorId, c.ship, answer, now);
  dropAskIn(doc, doorId, c.ship);
  return true;
}

/** What the owner reads once it is made. No setting turns a docked ship out. */
export function changeSaid(row: Pick<StationGateRow, 'gate' | 'joined' | 'reservedFor'>, c: GateChange): string {
  const gate = `gate ${row.gate ?? '-'}`;
  const Gate = `Gate ${row.gate ?? '-'}`;
  if (c.kind === 'ask') {
    switch (c.act) {
      case 'clear': return `${c.shipName} may dock at ${gate} for a day.`;
      case 'refuse': return `${c.shipName} was turned down for ${gate}. It may ask again.`;
      case 'revoke': return `${c.shipName} may no longer dock at ${gate}, unless it asks again.`;
    }
  }
  switch (c.access) {
    case 'open': return `${Gate} is open to any ship.`;
    case 'pass': return `${Gate} docks ships by permission: they ask, and you answer here.`;
    case 'reserved': {
      const ship = toReserveFor(row);
      return `${Gate} is reserved for ${ship ? shipName(ship) : 'one ship'}.`;
    }
    case 'closed':
      return `${Gate} is closed.${row.joined && !row.joined.gangway ? ` ${row.joined.name || 'The ship there'} stays docked until it leaves.` : ''}`;
  }
}

// ── What a gate says ─────────────────────────────────────────────────────────

const ACCESS_WORDS: Record<GateAccess, string> = {
  open: 'Open to any ship',
  pass: 'By permission',
  reserved: 'Reserved',
  closed: 'Closed',
};

/** What the robots are at there. */
const WORK_WORDS: Record<BuildKind, { now: (module: string) => string; line: string }> = {
  new: { now: (m) => `${m} is being built here`, line: 'MODULE BEING BUILT' },
  apart: { now: (m) => `${m} is being taken apart here`, line: 'MODULE COMING APART' },
  longer: { now: () => 'Its end cap is off', line: 'END CAP OFF' },
  shorter: { now: () => 'Its end cap is off', line: 'END CAP OFF' },
};

/** Who is at the gate, and who may dock there where no buttons say so. */
export function gateNow(row: Pick<StationGateRow, 'joined' | 'building' | 'access' | 'reservedFor' | 'rights'>): string {
  if (row.building) return WORK_WORDS[row.building.kind].now(row.building.name || 'A module');
  const at = !row.joined ? 'Free'
    : row.joined.gangway ? `Joined to ${row.joined.name || 'another module'} by a gangway`
      : `${row.joined.name || 'A ship'} is docked`;
  const access = row.access === 'reserved' && row.reservedFor?.name
    ? `Reserved for ${row.reservedFor.name}`
    : row.rights === 'owner' ? '' : ACCESS_WORDS[row.access];
  return access ? `${at} · ${access}` : at;
}

/** The whole station in a line. */
export function gatesInAll(rows: readonly StationGateRow[]): string {
  const docked = rows.filter((g) => g.joined && !g.joined.gangway).length;
  const waiting = rows.reduce((n, g) => n + asking(g), 0);
  return [
    `${rows.length} gate${rows.length === 1 ? '' : 's'}`,
    docked === 0 ? 'no ship docked' : `${docked} ship${docked === 1 ? '' : 's'} docked`,
    ...(waiting > 0 ? [`${waiting} asking to dock`] : []),
  ].join(' · ');
}

/** The gates on the tube in the room, one line each. */
export function gateLines(rows: readonly StationGateRow[]): string[] {
  return rows.map((g) => {
    const waiting = asking(g);
    const says = waiting > 0 ? `${waiting} ASKING TO DOCK`
      : g.building ? WORK_WORDS[g.building.kind].line
      : g.joined ? (g.joined.gangway ? 'GANGWAY' : `${(g.joined.name || 'A SHIP').toUpperCase()} DOCKED`)
        : ACCESS_WORDS[g.access].toUpperCase();
    return `${gateLabel(g)} ${says}`;
  });
}
