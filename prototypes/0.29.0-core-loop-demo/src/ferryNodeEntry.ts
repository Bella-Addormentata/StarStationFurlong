/**
 * 🚏🦀 The station's gate keeper, as the background program runs it: ferries
 * keep to their timetable with nobody in the game.
 *
 * gateKeeper.ts docks and casts off a ferry with nobody aboard, but it runs
 * in the games of the people who stand in the station. The background program
 * (ssf-p2p-node) of any computer on which the game is open, wherever its
 * player is, has all the rooms that were open there: so it runs THIS code, the
 * game's own, not a port of it. scripts/build-ferry-bundle.mjs puts this file
 * and all that it needs into ssf-p2p-node/ferry/keeper.js (checked in;
 * ferryNode.test.ts fails when it is stale), and the ferry worker
 * (ferry_worker.rs) runs that in QuickJS.
 *
 * ONE GATE ROOM PER JS CONTEXT. The game's modules keep the room a player
 * stands in as their own (the bound doc, the atlas, the stations): a context
 * is a small game with no screen and no player, that stands in one station's
 * room for good.
 *
 * COPIES, NOT ROOMS. The background program has the room docs. A context has
 * a copy of the few maps the keeper reads (MAPS), given to it key by key as
 * they change, and what the keeper writes into a copy goes back the same way.
 * The background program puts it into its own doc only where that still holds
 * what the keeper saw, all of a write or nothing of it, and says which.
 *
 * ONE CLOCK, ONE STEP A SECOND. Each step the background program calls `feed`
 * (what is new, and the time), `tick` and `take` (what the keeper wants and
 * wrote), and lets the promises run dry after each. Nothing happens between.
 */

import { runTimers, setTime, takeSaid, takeTime } from './ferryNodeGlobals';
import * as Y from 'yjs';
import { bindDeparturesDoc, applyDeparturesPublish } from './departuresDoc';
import { linkNamingNobody } from './defaultStation';
import { physicalDoorPose, setDoorRecords } from './doorLayout';
import { bindDoorLayoutDoc, defaultDoorLayoutRecords, readAllDoorLayout, subscribeDoorLayout } from './doorLayoutDoc';
import { bindDoorPolicy } from './doorPolicy';
import { bindDoorsDoc, doorsNeverWritten, readPhysicalDoors } from './doorsDoc';
import { ferryDoorsIn, roomOf } from './ferryDoc';
import { bindFloorPlan, roomPlanArrived, subscribeFloorPlan } from './floorPlanDoc';
import { createGateKeeper, type FerrySession, type GateKeeper, type GateKeeperLater } from './gateKeeper';
import { gateRoom } from './gateRoom';
import { emptyHoppers } from './hoppers';
import { outpostStay } from './outpost';
import {
  bindPlanetSummaryDoc, installKnownPlacesResolver, installTrimResolver, portableStationId, resolveStationAlias,
} from './planetSummary';
import { tendRobotDigIn } from './robotDigDoc';
import { finishRobotsIn } from './robotDoc';
import { bindShipDoc } from './shipDoc';
import { bindStationAtlasDoc, readAtlas } from './stationAtlas';
import { directoryFromStationRecords, setStationDirectory } from './stationDirectory';
import { bindStationKeepingDoc } from './stationKeeping';
import { bindStationMoveDoc, installStationMoveResolver } from './stationMove';
import { dockedStationFor, listStations, setRoomStationResolver, setStationRoomSource } from './stations';

// ── What a copy holds ────────────────────────────────────────────────────────

/** What the keeper does with a room: it stands in the gate's, works on the
 *  ferry's, and tells another stop's boards. */
export type RoomKind = 'gate' | 'ferry' | 'stop';

/** The maps of a room that its copy holds, by what the keeper does with it.
 *  A map that is read and not here reads as empty: `missed` tells of one. */
export const MAPS: Readonly<Record<RoomKind, readonly string[]>> = {
  gate: [
    'atlas', 'books', 'crates', 'departures', 'doorLayout', 'doorPolicy', 'doors', 'exterior', 'ferryBerths', 'floorPlan', 'furniture',
    'hauls', 'moduleBuild', 'moves', 'oreDig', 'oreRobots', 'players', 'racks', 'robot', 'rolls', 'roomInfo', 'ship', 'shipSummaries', 'stationKeeping', 'stationMoves',
    'stationSummaries', 'swaps',
  ],
  ferry: [
    'books', 'crates', 'doorLayout', 'doorPolicy', 'doors', 'exterior', 'floorPlan', 'furniture', 'hauls', 'moduleBuild', 'moves',
    'oreDig', 'oreRobots', 'players', 'racks', 'robot', 'rolls', 'roomInfo', 'ship', 'stationKeeping', 'stationMoves', 'stationSummaries', 'swaps',
  ],
  stop: ['departures'],
};

/** Bound along with those, and nothing the keeper goes by. */
const IDLE: readonly string[] = ['departureBoards', 'doorGrants', 'doorRequests'];

/** …and the ones it writes. What the game's code would say in any other (its
 *  view of the atlas, of the stations and their moves) is for a player's game
 *  to say: such a map of a copy takes no write. */
export const WRITES: Readonly<Record<RoomKind, readonly string[]>> = {
  gate: ['books', 'crates', 'departures', 'doors', 'ferryBerths', 'furniture', 'hauls', 'moves', 'oreRobots', 'robot', 'rolls'],
  ferry: ['books', 'crates', 'doors', 'furniture', 'hauls', 'moves', 'oreRobots', 'robot', 'rolls', 'ship'],
  stop: ['departures'],
};

/** A key of a map and what is there: two long, nothing is (any more). */
export type Cell = [map: string, key: string] | [map: string, key: string, value: unknown];

const missing = new Set<string>();

/** The two that write into a copy, as Yjs tells them apart. */
const ROOM = 1;
const KEEPER = 2;

/** A copy of a room: its listed maps, as the background program has them. */
class RoomCopy extends Y.Doc {
  constructor(private readonly kind: RoomKind, wrote: (cells: Cell[]) => void) {
    super();
    this.clientID = KEEPER;
    const names = new Map<unknown, string>();
    for (const name of MAPS[kind]) {
      const map = this.getMap(name);
      names.set(map, name);
      if (WRITES[kind].includes(name)) continue;
      Object.assign(map, { set: (_key: string, value: unknown) => value, delete: () => undefined, clear: () => undefined });
    }
    this.on('afterTransaction', (tr: Y.Transaction) => {
      if (!tr.local) return;
      const cells: Cell[] = [];
      for (const [type, keys] of tr.changed) {
        const map = type as unknown as Y.Map<unknown>;
        const name = names.get(map);
        if (name === undefined) continue;
        for (const key of keys) if (key !== null) cells.push(map.has(key) ? [name, key, map.get(key)] : [name, key]);
      }
      if (cells.length > 0) wrote(cells);
    });
  }

  // (Yjs has its own notion of what it returns here, by the type asked for.)
  override get(name: string, type?: never): never {
    if (this.kind !== undefined && !MAPS[this.kind].includes(name) && !IDLE.includes(name) && !missing.has(`${this.kind}:${name}`)) {
      missing.add(`${this.kind}:${name}`);
      notes.push(`its copy of a ${this.kind}'s room has no '${name}'`);
    }
    return super.get(name, type) as never;
  }

  /** The room has this now. */
  take(cells: readonly Cell[]): void {
    if (cells.length === 0) return;
    const set = Y.Map.prototype.set;
    const drop = Y.Map.prototype.delete;
    // Somebody else's write, as every reader of a doc expects of what comes
    // from the room (`local` false).
    Y.transact(this, () => {
      this.clientID = ROOM;
      try {
        for (const cell of cells) {
          const [name, key] = cell;
          if (!MAPS[this.kind].includes(name)) continue;
          const map = this.getMap(name);
          if (cell.length === 3) set.call(map, key, cell[2]);
          else drop.call(map, key);
        }
      } finally {
        this.clientID = KEEPER;
      }
    }, 'room', false);
  }
}

// ── The rooms the keeper asked for ───────────────────────────────────────────

/** The gate's own room's number (`Feed.rooms`); the others count on from it. */
const GATE = 0;

interface AskedRoom {
  gen: number;
  id: string;
  kind: RoomKind;
  copy: RoomCopy | null;
  /** Those who asked for it and have no copy yet, and how many hold it. */
  waiting: Array<(copy: RoomCopy | null) => void>;
  holders: number;
}

interface Write {
  id: number;
  gen: number;
  cells: Cell[];
  landed: (ok: boolean) => void;
  done: Promise<boolean>;
}

const asked = new Map<number, AskedRoom>();
let lastGen = GATE;
let lastWrite = 0;
/** Written since the last `take`, and written but not answered for yet. */
let outbox: Write[] = [];
const unanswered = new Map<number, Write>();

function wroteIn(gen: number): (cells: Cell[]) => void {
  return (cells) => {
    let landed!: (ok: boolean) => void;
    const done = new Promise<boolean>((resolve) => { landed = resolve; });
    const write: Write = { id: ++lastWrite, gen, cells, landed, done };
    outbox.push(write);
    unanswered.set(write.id, write);
  };
}

/** A copy of a room this computer has, or null when it has it not. */
async function openRoom(id: string, kind: RoomKind): Promise<FerrySession | null> {
  if (!id) return null;
  let room = [...asked.values()].find((r) => r.id === id && r.kind === kind);
  if (!room) {
    room = { gen: ++lastGen, id, kind, copy: null, waiting: [], holders: 0 };
    asked.set(room.gen, room);
  }
  const { gen, waiting } = room;
  room.holders++;
  const copy = room.copy ?? await new Promise<RoomCopy | null>((resolve) => waiting.push(resolve));
  const letGo = (): void => {
    if (--room.holders === 0) asked.delete(gen);
  };
  if (!copy) {
    letGo();
    return null;
  }
  let closed = false;
  return {
    doc: copy,
    // The background program answers for each write at the next step.
    confirm: async () => {
      const landed = await Promise.all([...unanswered.values()].filter((w) => w.gen === gen).map((w) => w.done));
      return !closed && landed.every(Boolean);
    },
    close: () => {
      if (closed) return;
      closed = true;
      letGo();
    },
    get closed() {
      return closed;
    },
  };
}

// ── Standing in the gate's room ──────────────────────────────────────────────

let room = '';
/** The link to it that names nobody (defaultStation.linkNamingNobody). */
let roomLink = '';
let copy: RoomCopy | null = null;
let keeper: GateKeeper | null = null;
let later: GateKeeperLater = { dock: 0, castOff: 0, write: 0 };
let notes: string[] = [];

/** What the stations are read by, as main.ts sets it up for a game. */
function installStations(): void {
  setStationRoomSource(() => room);
  installStationMoveResolver();
  // (Any room can be named here: nothing in this keeper dials by the
  // station list. It asks for rooms by their ids.)
  const named = (roomId: string): string | undefined => {
    try { return btoa(JSON.stringify({ roomId })); } catch { return undefined; }
  };
  setStationDirectory(directoryFromStationRecords(
    () => listStations(), named, () => null, () => null, (id) => resolveStationAlias(id), (id) => portableStationId(id),
  ));
  installTrimResolver();
  installKnownPlacesResolver();
  // ⚓ The gate may be aboard a ship that is docked at a station.
  setRoomStationResolver((roomId) =>
    roomId === room ? dockedStationFor(roomId, readPhysicalDoors().values(), undefined, undefined, doorsNeverWritten()) : null);
}

/** As main.ts binds a room that a player enters, the docs the keeper reads. */
function bindRoom(doc: Y.Doc): void {
  bindDeparturesDoc(doc);
  // (Nobody is let in by what this copy says: `isPassagePublic` says whether
  // the link of the room may go out in the atlas, which takes no write here.)
  bindStationAtlasDoc(doc, { roomId: room, isPassagePublic: () => false });
  bindShipDoc(doc);
  bindStationKeepingDoc(doc);
  bindStationMoveDoc(doc);
  bindDoorsDoc(doc);
  bindDoorPolicy(doc);
  // What the station's players said of it; this keeper has nothing to add.
  bindPlanetSummaryDoc(doc, { currentStation: () => null, localTrim: () => null, ship: () => null });
  bindFloorPlan(doc, readAtlas()[room]?.dims);
  bindDoorLayoutDoc(doc);
  roomPlanArrived(doc);
  const placeDoors = (): void => {
    const doors = readAllDoorLayout();
    setDoorRecords(doors.size > 0 ? doors : defaultDoorLayoutRecords());
  };
  subscribeDoorLayout(placeDoors);
  subscribeFloorPlan(placeDoors);
  placeDoors();
}

/** The gate room's address for the ferry's side of a dock: the one a door of
 *  the ferry has already, which names computers that have the room too, or
 *  the link that names nobody. */
function addressIn(ferry: Y.Doc): string {
  for (const rec of ferryDoorsIn(ferry)?.values() ?? []) {
    const address = rec.paired ? rec.connectedRoomAddress : rec.retiredAddress;
    if (address && roomOf(address) === room && linkNamingNobody(address) === roomLink) return address;
  }
  return roomLink;
}

/** How often it looks after the module's own robots, ms. */
const MINERS_EVERY_MS = 10_000;
let minersAt = 0;
/** ⛏️ The gate may be an outpost's, among the rocks (outpost.ts), with robots of its own that dig: a
 *  player who is there keeps their book, and this keeper does with nobody there. 🔧 So it does with
 *  those that are being built at the gate: they are ready in time. */
function tendMiners(now: number): void {
  if (!copy || now < minersAt) return;
  minersAt = now + MINERS_EVERY_MS;
  finishRobotsIn(copy, now);
  const stay = outpostStay(copy, [...readPhysicalDoors().values()].some((door) => door.paired), now);
  tendRobotDigIn(copy, stay, now);
  if (emptyHoppers(copy, now)) tendRobotDigIn(copy, stay, now);
}

const startKeeper = (): GateKeeper => createGateKeeper({
  ...gateRoom({
    roomId: () => room,
    doc: () => copy,
    doorPose: (doorId) => {
      const pose = physicalDoorPose(doorId);
      return { wall: pose.wall, lateral: pose.tangent === 'x' ? pose.x : pose.z };
    },
  }),
  ready: () => true,
  open: (address) => openRoom(roomOf(address), 'ferry'),
  ownAddress: async (_roomId, address) => {
    const ferry = await openRoom(roomOf(address), 'ferry');
    if (!ferry) return null;
    ferry.close();
    return addressIn(ferry.doc);
  },
  publishTo: (roomId, pub) => {
    void openRoom(roomId, 'stop').then((stop) => {
      if (!stop) return;
      applyDeparturesPublish(stop.doc, pub);
      stop.close();
    });
  },
  note: (_doorId, text) => { notes.push(text); },
  later: () => later,
  tendMiners,
});

// ── What the background program calls ────────────────────────────────────────

/** Stand in the room `id`, whose key is `key` (base64, as its links have it). */
export function start(id: string, key: string): void {
  if (room) throw new Error('ferryNodeEntry: this context stands in a room already');
  takeTime();
  room = id;
  roomLink = linkNamingNobody(btoa(JSON.stringify({ roomId: id, roomKeyB64: key })));
}

export interface Feed {
  now: number;
  /** How much longer than a game this keeper waits: one of a player who is
   *  there does it first. */
  later: GateKeeperLater;
  /** What is new in a copy, by its number (`Take.rooms`): all of it (`all`)
   *  the first time, or that this computer does not have the room. */
  rooms: Array<{ gen: number; all?: boolean; absent?: boolean; cells?: Cell[] }>;
  /** The writes the background program has settled, and whether they landed. */
  settled: Array<[write: number, ok: boolean]>;
}

/** The time, and what is new since the last step. */
export function feed(text: string): void {
  const { now, rooms, settled, later: wait } = JSON.parse(text) as Feed;
  later = wait;
  setTime(now);
  for (const { gen, all, absent, cells = [] } of rooms) {
    if (gen === GATE) {
      const first = copy === null;
      copy ??= new RoomCopy('gate', wroteIn(GATE));
      copy.take(cells);
      if (first) {
        installStations();
        bindRoom(copy);
        keeper = startKeeper();
      }
      continue;
    }
    const r = asked.get(gen);
    if (!r) continue;
    if (all) r.copy = new RoomCopy(r.kind, wroteIn(gen));
    r.copy?.take(cells);
    if (all || absent) for (const resolve of r.waiting.splice(0)) resolve(r.copy);
  }
  for (const [id, ok] of settled) {
    unanswered.get(id)?.landed(ok);
    unanswered.delete(id);
  }
  runTimers();
}

/** One look of the keeper's. */
export function tick(): void {
  keeper?.tick();
}

export interface Take {
  /** The rooms it wants a copy of, for as long as they are named here. */
  rooms: Array<{ gen: number; id: string; kind: RoomKind }>;
  /** What it wrote, in order: each lands whole, or not at all. */
  writes: Array<{ id: number; gen: number; cells: Cell[] }>;
  /** What it did, and what went wrong, for the log. */
  notes: string[];
}

/** What the keeper wants and wrote in this step. */
export function take(): string {
  const out: Take = {
    rooms: [...asked.values()].map(({ gen, id, kind }) => ({ gen, id, kind })),
    writes: outbox.map(({ id, gen, cells }) => ({ id, gen, cells })),
    notes: [...notes, ...takeSaid()],
  };
  outbox = [];
  notes = [];
  // (Text cut in the middle of a character is no text for the background program.)
  return JSON.stringify(out, (_key, value) => typeof value === 'string' ? value.replace(/\p{Cs}/gu, '\ufffd') : value);
}

/** The maps the keeper read that its copies do not hold (tests: none). */
export const missed = (): string[] => [...missing].sort();
