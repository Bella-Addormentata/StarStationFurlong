/**
 * ⛽ A ship that docks at a station of its owner's fills up by itself.
 *
 * Dorkmo's idea (2026-12-29): "Can we have an option to automatically refuel when a ship docks at a
 * station with the same ownership?"
 *
 * The option is the dock's: AUTO-REFUEL on the door's panel (docking.ts, doorPolicy.ts `refuel`), at
 * either end of it. At the station's gate it is for every ship of the owner's that docks there, and
 * at a ship's own port for every station of theirs that it docks at. The game of somebody aboard
 * the ship sees to it, soon after it has docked, or as soon as anybody comes aboard:
 *   - as far as REFUEL at the helm goes for free (iceFuel.ts refuelsTo),
 *   - and the rest out of the station's tanks: first those of the module with the gate, and then of
 *     the others joined to it for good, 🪢 as far as hoses go (pipes.ts). Out of each goes what somebody who may edit it could fill
 *     cans with (tanksTold.ts toSpare). So the last 100 stay, and what was never made of ice.
 * The ship and each of these modules have one owner, by their deeds (roomDeedDoc.ts): what goes from
 * one to the other is theirs before and after. It is counted as over a hose (hoseHere.ts), only that
 * here it is the side that gets something which holds it.
 *
 * It is done once each time that the ship docks, whatever came of it, and not at all for one that is
 * full (tapsDoc.ts filledAt). So the fuel that somebody brings to the station and sends over with the
 * hose doesn't come back to them. Only the owner's game goes on with what a guest's began, or what it
 * left off itself: it gets into every module of the station, and a guest's by doors for everybody.
 * 🚏 And it isn't while a ferry's timetable flies on the ship's tanks: those have a free refill of
 * their own at the first stop (shipRoute.ts homeRefuel).
 *
 * Known limits: a module that has only hydrogen gives none, though another one of the station's has
 * the oxygen that goes with it; nor does one that no game which tells of its tanks was in yet.
 *
 * Pinned by autoRefuel.test.ts.
 */

import type * as Y from 'yjs';
import { moveRefusal } from './cratePanel';
import { atOnce, cratesVisit } from './cratesDoc';
import { inTurn, knownParts, noteParts } from './cratesHere';
import { readDoorPolicy, refuelsAtIn, takesGuestsIn } from './doorPolicy';
import { readPhysicalDoors, type DoorPairing } from './doorsDoc';
import { ferryDoorsIn, roomOf, shipReadyIn } from './ferryDoc';
import { tanksFor } from './gasCanHere';
import type { GateLink, GateRoom } from './gateLink';
import { bringOver, hearHoses, isOnItsWay, type FarSide } from './hoseHere';
import type { HoseWord } from './hoseLine';
import { hoseNewsIn } from './hosesDoc';
import { engineTanks } from './hullTank';
import { refuelsTo } from './iceFuel';
import { listed, noOre } from './ore';
import { pour } from './orePack';
import { isPiped, pipedWith } from './pipes';
import { PROPELLANTS, capacityOf, ofEach, type OfEach } from './propellants';
import { ownerKeyIn } from './roomDeedDoc';
import { readFlightRecord, readFuelLevel, refoldFuel, writeFuelLevel } from './shipDoc';
import { routeRulesFlightNow } from './shipRoute';
import { shipTanks } from './shipTanks';
import { atlasComponent, isBerthDoor, readAtlas } from './stationAtlas';
import { dockedStationFor } from './stations';
import { fluidsIn, toSpare } from './tanksTold';
import { filledAt, noteFilledAt } from './tapsDoc';

export interface AutoRefuelDeps {
  /** The ship that the player is aboard, once all of its room is here; null aboard anything that
   *  can't fly. */
  ship(): { roomId: string; doc: Y.Doc } | null;
  /** This player's own key. */
  me(): string;
  /** A pass for another module of the station, where this game has one. */
  passFor(roomId: string): string | undefined;
  /** Lines to other rooms, for this alone. */
  link: Pick<GateLink, 'want' | 'state' | 'doc' | 'write'>;
  /** The player hears what the ship got. */
  tell(words: string): void;
  /** How long this game leaves it to the others aboard, ms: the ship's owner's goes first. */
  waits?: (mine: boolean) => number;
}

export interface AutoRefuel {
  /** Once a second. `now` is of a clock that nobody sets. */
  tend(now?: number): void;
}

/** (Each of the others waits for another while, to hear of it if one of them was first.) */
const WAITS = (mine: boolean): number => (mine ? 1_000 : 4_000 + Math.random() * 6_000);
/** The station has it down by then that the ship is at its gate, ms, … */
const DOCKING_MS = 15_000;
/** …and so long the ship calls that module. Then not again before it docks, or somebody comes aboard. */
const CALLS_MS = 180_000;
/** So long it waits for each of the others, or for what a module gave to be written down there. */
const OTHERS_MS = 50_000;

/** A dock that the ship is at: its door there, and the module on the other side. */
interface Dock extends GateRoom {
  doorId: string;
  door: DoorPairing;
  at: number;
  /** Is AUTO-REFUEL on at the ship's own end? */
  own: boolean;
}

/** What it got so far: for nothing, and out of the station's tanks. */
type Got = Record<'free' | 'station', number>;

/** A ship that fills up. */
interface Filling {
  visit: number;
  ship: string;
  owner: string;
  /** Is this game the owner's? */
  mine: boolean;
  dock: Dock;
  /** All the modules that it knows of by now… */
  known: Set<string>;
  /** …🪢 with those that each of them is joined to, by its own records as last seen… */
  doors: Map<string, string[]>;
  /** …and those that it still gets something out of; the first one is the one it is at… */
  modules: GateRoom[];
  /** 🪢 Those that it is done with stay on the line behind them, as far as there is room for that: hoses go on from there. */
  past: GateRoom[];
  /** …since then. Not before then with the first of all. */
  since: number;
  /** Has that one given what it had to spare? */
  gave?: boolean;
  got?: Got;
}

const keyOf = ({ doorId, roomId, at, own }: Dock): string => [doorId, roomId, at, own].join('|');

/** The docks that the ship is at now. */
function docksOf(ship: string): Dock[] {
  return [...readPhysicalDoors()].flatMap(([doorId, door]) => {
    if (!door.paired || !isBerthDoor(door)) return [];
    const { connectedRoomAddress: address, dockedAt: at = 0 } = door;
    const roomId = roomOf(address);
    return roomId && roomId !== ship ? [{ doorId, door, roomId, address, at, own: readDoorPolicy(doorId).refuel === true }] : [];
  });
}

/** The doors of another module that lead anywhere, by a copy of its records. */
const doorsOf = (doc: Y.Doc): Array<[string, DoorPairing]> => [...ferryDoorsIn(doc) ?? []].flatMap(([doorId, door]): Array<[string, DoorPairing]> => (door.paired ? [[doorId, door]] : []));

/** Is it to fill up at this dock, by a copy of the records of the module there? Undefined while that
 *  one doesn't say yet that the ship is there. */
function isOnAt({ owner, ship, dock }: Filling, doc: Y.Doc): boolean | undefined {
  const doors = doorsOf(doc);
  const gate = doors.find(([, door]) => isBerthDoor(door) && roomOf(door.connectedRoomAddress) === ship)?.[0];
  if (gate === undefined) return undefined;
  return (dock.own || refuelsAtIn(doc, gate)) && ownerKeyIn(doc, dock.roomId) === owner
    // (Of two ships neither is the station. A module that stands alone is one if it can't fly.)
    && (doors.some(([, door]) => !isBerthDoor(door)) || dockedStationFor(ship, [dock.door]) !== null || !shipReadyIn(doc));
}

/** Is that module the owner's, or not known in here to be somebody else's? */
const mayBeOf = (owner: string, { roomId }: GateRoom): boolean => (readAtlas()[roomId]?.owner?.key ?? owner) === owner;

/** The other modules of that station, as far as this game knows it and has a pass for them. Those
 *  come first that have the most outside for an engine: of tanks indoors the atlas says nothing. */
function othersAt({ dock }: Filling, passFor: AutoRefuelDeps['passFor']): GateRoom[] {
  const atlas = readAtlas();
  const holds = ({ roomId }: GateRoom): number => capacityOf(engineTanks(atlas[roomId]?.tanks ?? []));
  return [...atlasComponent(atlas, dock.roomId)]
    .flatMap((roomId) => {
      const address = passFor(roomId);
      return address ? [{ roomId, address }] : [];
    })
    .sort((one, other) => holds(other) - holds(one));
}

/** …and what this one of them is joined to for good, by a copy of its records: a guest may never have
 *  heard of that. They look only behind doors that are for everybody. */
const joinedTo = (doc: Y.Doc, { mine }: Filling): GateRoom[] =>
  doorsOf(doc).filter(([doorId, door]) => !isBerthDoor(door) && (mine || takesGuestsIn(doc, doorId)))
    .map(([, { connectedRoomAddress: address }]) => ({ roomId: roomOf(address), address }));

/** How much of each goes in, so that an engine gets the most out of it: in the end there is as much
 *  of the one as of the other, as far as there is some `spare` and room for it. */
export function evenly(tanks: Record<keyof OfEach, { has: number; room: number }>, spare: OfEach): OfEach {
  const most = ofEach((one) => Math.min(tanks[one].room, spare[one]));
  const to = Math.min(...PROPELLANTS.map((one) => tanks[one].has + most[one]));
  return ofEach((one) => Math.max(0, Math.min(most[one], to - tanks[one].has)));
}

/** What it got in words, with room for so much more; '' where it needed none. */
export function refuelWords({ free, station }: Got, room: number): string {
  const count = (units: number): string => Math.round(units).toLocaleString('en-US');
  const got = listed([
    ...(free >= 1 ? [`${count(free)} fuel for free`] : []),
    ...(station >= 1 ? [`${count(station)}${free >= 1 ? '' : ' fuel'} out of the station’s tanks`] : []),
  ]);
  if (room < 1) return got && `⛽ The tanks are full: ${got}.`;
  return `⛽ ${got ? `The ship got ${got}. The station has no more to give just now` : 'The station has no fuel to give just now'}, and there is room for ${count(room)} more: an ELECTROLYSIS MACHINE there makes it out of ice.`;
}

export function createAutoRefuel({ ship, me, passFor, link, tell, waits = WAITS }: AutoRefuelDeps): AutoRefuel {
  let filling: Filling | null = null;
  /** The docks that it looked at on this visit, and fills nothing at. */
  let left = { visit: -1, docks: new Set<string>() };
  let busy = false;

  const farOf = ({ roomId }: GateRoom): Pick<FarSide, 'roomId' | 'doc' | 'write'> =>
    ({ roomId, doc: () => link.doc(roomId), write: (change) => link.write(roomId, change) });
  const room = (): number => {
    const capacity = capacityOf(shipTanks());
    return capacity - readFuelLevel(capacity);
  };

  /** Is there nothing more to do for this game? */
  const isDone = (dock: Dock, mine: boolean): boolean => {
    const was = filledAt(dock.doorId, dock);
    return was === 'all' || (was === 'some' && !mine);
  };

  const begin = (now: number): Filling | null => {
    const here = ship();
    if (!here || routeRulesFlightNow() || readFlightRecord().status !== 'docked') return null;
    const visit = cratesVisit();
    if (left.visit !== visit) left = { visit, docks: new Set() };
    const docks = docksOf(here.roomId).filter((dock) => !left.docks.has(keyOf(dock)) && filledAt(dock.doorId, dock) !== 'all');
    const owner = docks.length > 0 ? ownerKeyIn(here.doc, here.roomId) : undefined;
    if (!owner) return null;
    const mine = me() === owner;
    const dock = docks.find((one) => mayBeOf(owner, one) && !isDone(one, mine));
    if (!dock) return null;
    if (room() < 1) {
      noteFilledAt(dock.doorId, dock);
      return null;
    }
    return { visit, ship: here.roomId, owner, mine, dock, known: new Set([here.roomId, dock.roomId]), doors: new Map(), modules: [dock], past: [], since: now + waits(mine) };
  };
  /** Is the player still aboard, and the ship at that dock, and was no other game first? */
  const holds = ({ visit, ship: roomId, mine, dock, got }: Filling): boolean =>
    visit === cratesVisit() && !routeRulesFlightNow() && (got !== undefined || !isDone(dock, mine)) && docksOf(roomId).some((one) => keyOf(one) === keyOf(dock));

  const end = (): void => {
    filling = null;
    link.want([]);
  };
  const leave = (one: Filling): void => {
    left.docks.add(keyOf(one.dock));
    end();
  };
  /** On to the next module, if there is one and room for more. */
  const next = (one: Filling, now: number): void => {
    const done = one.modules.shift();
    if (done && one.gave) one.past.unshift(done);
    Object.assign(one, { since: now, gave: false });
    const more = holds(one) ? room() : null;
    if (more !== null && more >= 1 && one.modules.length > 0) return;
    end();
    // (The player has left the ship meanwhile, or that has left the station.)
    if (more === null || !one.got) return;
    if (more < 1 || one.mine) noteFilledAt(one.dock.doorId, one.dock);
    const words = refuelWords(one.got, more);
    if (words) tell(words);
  };
  /** …once the one it is at has down what it gave; or else the next hose or visit there brings it
   *  (hoseHere.ts). */
  const goOn = async (one: Filling, now: number): Promise<void> => {
    const far = farOf(one.modules[0]);
    if (far.doc() && isOnItsWay(far)) await bringOver(far);
    if (!isOnItsWay(far) || now - one.since > OTHERS_MS) next(one, now);
  };

  /** 🪢 What the records of these have of their hoses, while they are on the line. */
  const newsOf = (...rooms: string[]): HoseWord[] => rooms.flatMap((roomId) => {
    const doc = link.doc(roomId);
    return doc ? hoseNewsIn(doc, roomId) : [];
  });
  /** 🪢 All that hoses go to from the gate now, whichever way: as far as the station atlas knows, and on by the doors of those that it has never heard of. */
  const fedBy = ({ dock, doors }: Filling): Set<string> => {
    const atlas = readAtlas();
    const ways = [...doors].flatMap(([room, beside]) => beside.flatMap((to) => [[room, to], [to, room]]));
    const fed = new Set(pipedWith(atlas, dock.roomId, 'fuel'));
    // (Those that come in are looked at in their turn.)
    for (const room of fed) for (const [from, to] of ways) if (from === room && !fed.has(to) && isPiped(atlas, room, to, 'fuel', newsOf(room, to))) fed.add(to);
    return fed;
  };
  /** Fill it up out of the tanks of the module it is at, as far as that has some to spare; at the
   *  gate as far as it goes for free before that. */
  const take = async (one: Filling, now: number): Promise<void> => {
    const [from] = one.modules;
    const got = await inTurn((): Got | 'unsaved' | null => {
      const doc = link.doc(from.roomId);
      if (!doc || !holds(one)) return null;
      // (🪢 Somebody may have shut a hose, or taken it off, since it heard of this one.)
      for (const roomId of one.known) {
        const its = link.doc(roomId);
        if (!its) continue;
        hearHoses(roomId, its);
        one.doors.set(roomId, joinedTo(its, one).map((to) => to.roomId));
      }
      const fed = fedBy(one);
      if (!fed.has(from.roomId)) return { free: 0, station: 0 };
      for (const other of [...(one.got ? [] : othersAt(one, passFor)), ...joinedTo(doc, one)]) {
        if (!other.roomId || one.known.has(other.roomId) || !mayBeOf(one.owner, other) || !fed.has(other.roomId)) continue;
        one.known.add(other.roomId);
        one.modules.push(other);
      }
      const capacity = capacityOf(shipTanks());
      const [was, free] = [readFuelLevel(capacity), refuelsTo(capacity)];
      if (!one.got) {
        atOnce(() => {
          noteFilledAt(one.dock.doorId, one.dock, 'some');
          if (was < free) writeFuelLevel(free, capacity);
        });
      }
      const has = readFuelLevel(capacity);
      const units = evenly({ hydrogen: tanksFor('hydrogen'), oxygen: tanksFor('oxygen') }, toSpare(doc));
      if (PROPELLANTS.some((kind) => units[kind] > 0)) {
        const all = pour({ ...noOre(), ...units }, { room: from.roomId, known: (pack) => fluidsIn(doc, pack) }, { room: one.ship, known: knownParts });
        if (!all) return 'unsaved';
        atOnce(() => {
          noteParts(all.pack, all.to);
          refoldFuel(capacity);
        });
      }
      return { free: has - was, station: readFuelLevel(capacity) - has };
    });
    if (got === 'unsaved') {
      leave(one);
      tell(moveRefusal(got));
    }
    // (What came in between is looked at a second later.)
    if (got === null || typeof got === 'string') return;
    one.got = { free: (one.got?.free ?? 0) + got.free, station: (one.got?.station ?? 0) + got.station };
    Object.assign(one, { since: now, gave: true });
    await goOn(one, now);
  };

  /** Whatever there is to do at this moment; a promise where that takes a while. */
  const step = (now: number): Promise<unknown> | undefined => {
    if (filling && !holds(filling)) end();
    filling ??= begin(now);
    if (!filling || now < filling.since) return undefined;
    const one = filling;
    const [at] = one.modules;
    // (The others are called all at once, as some may not answer; but not for a ship that is full.)
    link.want(room() < 1 ? [at] : [...one.modules, ...one.past]);
    if (one.gave) return goOn(one, now);
    const [doc, waited] = [link.doc(at.roomId), now - one.since];
    if (one.got) {
      if (doc && ownerKeyIn(doc, at.roomId) === one.owner) return take(one, now);
      if (doc || link.state(at.roomId) === 'failed' || waited > OTHERS_MS) next(one, now);
    } else if (doc) {
      const on = isOnAt(one, doc);
      if (on) return take(one, now);
      if (on === false || waited > DOCKING_MS) leave(one);
    } else if (waited > CALLS_MS) leave(one);
    return undefined;
  };

  return {
    tend(now = performance.now()) {
      if (busy) return;
      const does = step(now);
      if (!does) return;
      busy = true;
      void does.catch((err) => {
        console.warn('[refuel] filling up failed:', err);
        if (filling) leave(filling);
      }).finally(() => { busy = false; });
    },
  };
}
