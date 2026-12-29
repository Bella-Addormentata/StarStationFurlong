/**
 * 🚏🦀 A background program for the tests of the ferry keeper it runs
 * (ferryNodeEntry.ts): the bundle itself, in an engine that has nothing a
 * browser has, over rooms that are ordinary docs. It answers the keeper as
 * ferry_keeper.rs does: what is new in each copy key by key, and a write only
 * where the room still holds what the keeper saw, whole or not at all.
 */

import { createContext, runInContext, type Context } from 'node:vm';
import * as Y from 'yjs';
import { dockChain } from './adapter';
import { linkNamingNobody } from './defaultStation';
import { applyDeparturesPublish } from './departuresDoc';
import { buildDoorPairing, buildDoorTombstone, readDoorFrom, type DoorPairing } from './doorsDoc';
import { noteFerryBerth } from './ferryBerths';
import { roomOf } from './ferryDoc';
import type { Cell, Feed, RoomKind, Take } from './ferryNodeEntry';
import type { GateKeeperLater } from './gateKeeper';
import { startCheckpoint } from './pilotRoute';
import { TANK_CAPACITY } from './shipDoc';
import { checkpointKey, checkpointToWire, routeToWire, type RouteStop, type ShipRoute } from './shipRoute';

interface Bundle {
  MAPS: Readonly<Record<RoomKind, readonly string[]>>;
  WRITES: Readonly<Record<RoomKind, readonly string[]>>;
  start(room: string, key: string): void;
  feed(text: string): void;
  tick(): void;
  take(): string;
  missed(): string[];
}

/** A fresh engine with the keeper's bundle in it. */
export function engineWith(text: string): Context & { SSFFerry: Bundle } {
  const engine = createContext({});
  runInContext(text, engine);
  return engine as Context & { SSFFerry: Bundle };
}

/** Every promise that can go on has. */
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const NO_LATER: GateKeeperLater = { dock: 0, castOff: 0, write: 0 };

/** A copy as the keeper has it: by map and key, the JSON it was last told
 *  (null: that there is nothing), or that it is to be told again (undefined). */
interface Copy {
  id: string;
  kind: RoomKind;
  told: Map<string, string | null | undefined> | null;
}

export class TestProgram {
  readonly bundle: Bundle;
  /** What the keeper did, and what it wrote, in order. */
  readonly notes: string[] = [];
  readonly writes: Array<{ room: string; cells: Cell[]; landed: boolean }> = [];
  /** The rooms it holds a copy of besides the gate's. */
  open: string[] = [];
  /** What somebody else does in the rooms while the keeper is at it. */
  meanwhile: (() => void) | null = null;
  now = 0;
  private readonly copies = new Map<number, Copy>();
  private settled: Array<[number, boolean]> = [];

  constructor(
    text: string,
    /** The rooms this computer has. */
    readonly rooms: Map<string, Y.Doc>,
    readonly gate: string,
    key: string,
    readonly later: GateKeeperLater = NO_LATER,
  ) {
    this.bundle = engineWith(text).SSFFerry;
    this.bundle.start(gate, key);
    this.copies.set(0, { id: gate, kind: 'gate', told: null });
  }

  /** One step, at `now` (ms). */
  async step(now: number): Promise<Take> {
    this.now = now;
    const rooms: Feed['rooms'] = [];
    for (const [gen, copy] of this.copies) {
      const doc = this.rooms.get(copy.id);
      if (!doc) {
        rooms.push({ gen, absent: true });
        continue;
      }
      const all = copy.told === null;
      const cells = this.news(copy, doc);
      if (all || cells.length > 0) rooms.push({ gen, ...(all ? { all } : {}), cells });
    }
    this.bundle.feed(JSON.stringify({ now, later: this.later, rooms, settled: this.settled } satisfies Feed));
    this.settled = [];
    await settle();
    this.bundle.tick();
    await settle();
    const take = JSON.parse(this.bundle.take()) as Take;
    this.meanwhile?.();
    this.notes.push(...take.notes);
    for (const { id, gen, kind } of take.rooms) {
      if (!this.copies.has(gen)) this.copies.set(gen, { id, kind, told: null });
    }
    for (const w of take.writes) this.settled.push([w.id, this.land(w.gen, w.cells)]);
    this.open = take.rooms.map((r) => r.id);
    for (const gen of [...this.copies.keys()]) {
      if (gen !== 0 && !take.rooms.some((r) => r.gen === gen)) this.copies.delete(gen);
    }
    return take;
  }

  /** What the copy has not been told of its room. */
  private news(copy: Copy, doc: Y.Doc): Cell[] {
    const told = (copy.told ??= new Map());
    const cells: Cell[] = [];
    for (const name of this.bundle.MAPS[copy.kind]) {
      const map = doc.getMap(name);
      for (const [key, value] of map.entries()) {
        const at = JSON.stringify([name, key]);
        const json = JSON.stringify(value);
        if (told.get(at) === json) continue;
        told.set(at, json);
        cells.push([name, key, JSON.parse(json)]);
      }
      for (const [at, json] of told) {
        const [of, key] = JSON.parse(at) as [string, string];
        if (of !== name || json === null || map.has(key)) continue;
        told.set(at, null);
        cells.push([name, key]);
      }
    }
    return cells;
  }

  /** A write lands where the room still holds what the keeper was told. */
  private land(gen: number, cells: Cell[]): boolean {
    const copy = this.copies.get(gen);
    const doc = copy && this.rooms.get(copy.id);
    if (!copy?.told || !doc) return false;
    const { told } = copy;
    const here = (name: string, key: string): string | null => {
      const map = doc.getMap(name);
      return map.has(key) ? JSON.stringify(map.get(key)) : null;
    };
    const landed = cells.every(([name, key]) => {
      const at = JSON.stringify([name, key]);
      return this.bundle.WRITES[copy.kind].includes(name) && here(name, key) === (told.has(at) ? told.get(at) : null);
    });
    if (landed) {
      doc.transact(() => {
        for (const cell of cells) {
          if (cell.length === 3) doc.getMap(cell[0]).set(cell[1], cell[2]);
          else doc.getMap(cell[0]).delete(cell[1]);
        }
      });
    }
    // Landed or not, the copy holds what the keeper wrote.
    for (const [name, key] of cells) told.set(JSON.stringify([name, key]), landed ? here(name, key) : undefined);
    this.writes.push({ room: copy.id, cells, landed });
    return landed;
  }
}

// ── Two stations and a ferry ─────────────────────────────────────────────────

export const T0 = Date.UTC(2026, 11, 29, 12, 0, 0);
/** The stations' rooms, and the ferry's. */
export const DEN = 'room-den';
export const PORT = 'room-port';
export const FERRY = 'room-ferry';
/** The gate of each station, and the ferry's own. */
export const GATE = 'east';
export const HATCH = 'd:hatch';
/** Any 32 bytes, as a link has them. */
export const keyOf = (room: string): string => btoa(room.padEnd(32, '.').slice(0, 32)).replace(/=+$/, '');
const linkTo = (roomId: string): string => linkNamingNobody(btoa(JSON.stringify({ roomId, roomKeyB64: keyOf(roomId) })));

const stopAt = (roomId: string, orbitSlot: number): RouteStop => ({
  stationId: `st-${roomId}`, name: roomId, planetId: 'planet-sovereign', orbitSlot, waitSecs: 60,
  berth: { roomId, farDoor: GATE, anyGate: true },
});
const ROUTE = {
  stops: [stopAt(DEN, 0), stopAt(PORT, 1)], shape: 'backAndForth', shipPort: HATCH, robotDockId: 'dock-1',
  startedAt: T0, startStop: 0,
} as ShipRoute & { startedAt: number };
const TANKS = 20;
const CAPACITY = TANKS * TANK_CAPACITY;
/** Its first flight: from the Den, where it was started at T0, to the Port. */
export const FIRST = startCheckpoint(ROUTE, { at: T0, pilot: 'robot', fuel: CAPACITY })!;

/** The three rooms as they stand at T0: the ferry has its START, and is docked
 *  at the Den. The Port has seen it before. (The ferry worker's own tests fly
 *  it too, by ssf-p2p-node/ferry/test-world.json.) */
export function world(): Map<string, Y.Doc> {
  const room = (id: string, n: number, doorId: string, door: DoorPairing, policy: object): Y.Doc => {
    const doc = new Y.Doc();
    doc.clientID = n;
    const info = doc.getMap('roomInfo');
    info.set('owner', 'somebody');
    info.set('name', id);
    doc.getMap('doorLayout').set(doorId, { id: doorId, wall: 'x+', lateral: 0, placed: true });
    doc.getMap('doorPolicy').set(doorId, { passage: 'public', construction: 'owner', adapter: true, ...policy });
    doc.getMap('doors').set(doorId, door);
    return doc;
  };
  const dockedTo = (roomId: string, farDoor: string, dockedAt: number): DoorPairing => buildDoorPairing(linkTo(roomId), {
    segments: dockChain(), farDoor, farWall: 'x+', farLateral: 0, transient: true, dockedAt,
  });
  const docked = T0 - 60_000;
  const auto = { gate: 1, autoFerry: true };
  const ferry = room(FERRY, 1, HATCH, dockedTo(DEN, GATE, docked), {});
  const den = room(DEN, 2, GATE, dockedTo(FERRY, HATCH, docked), auto);
  const port = room(PORT, 3, GATE, dockedTo('room-other', HATCH, docked), auto);
  for (let i = 0; i < TANKS; i++) ferry.getMap('furniture').set(`tank-${i}`, { kind: 'fuel-tank', x: i, z: 0, rot: 0, movable: true });
  ferry.getMap('ship').set('route', routeToWire(ROUTE));
  ferry.getMap('ship').set(checkpointKey(T0, FIRST.legSeq, FIRST.kind), checkpointToWire(FIRST));
  const left = buildDoorTombstone(linkTo(FERRY), { farDoor: HATCH, farWall: 'x+', farLateral: 0, undockedAt: docked });
  port.getMap('doors').set(GATE, left);
  noteFerryBerth(port, FERRY, left, () => true);
  for (const doc of [den, port]) {
    applyDeparturesPublish(doc, {
      shipRoomId: FERRY, name: 'THE SHUTTLE', capacity: CAPACITY, route: ROUTE, checkpoints: [FIRST], at: T0,
    }, T0);
  }
  return new Map([[FERRY, ferry], [DEN, den], [PORT, port]]);
}

/** What the ferry's hatch and the two gates say: whom each is docked to. */
export function docks(rooms: Map<string, Y.Doc>): { ferry: string | null; den: string | null; port: string | null } {
  const at = (id: string, doorId: string): string | null => {
    const doc = rooms.get(id);
    const door = doc && readDoorFrom(doc, doorId);
    return door?.paired ? roomOf(door.connectedRoomAddress) : null;
  };
  return { ferry: at(FERRY, HATCH), den: at(DEN, GATE), port: at(PORT, GATE) };
}
