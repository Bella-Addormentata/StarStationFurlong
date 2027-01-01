/**
 * 🛢️ A hose out of this module's tanks into those of the module on the other side of a door: a ship
 * that is docked there, or whatever else is joined to it.
 *
 * Dorkmo's idea (2026-12-28): "Perhaps we should allow for ship to ship transfer of liquids and
 * gases?"
 *
 * It is counted as if a gas can were filled here and emptied there (gasCanHere.ts), and the player's
 * pack has it down for both modules at once, before either of them has it (orePack.ts pour). This
 * one's records follow right after, and the other's over a line to that room (gateLink.ts), whose
 * node says that they are there. Where that is cut off, the next hose to that module brings it, or
 * the player's next visit there (cratesHere.ts settleCrates).
 *
 * Out goes what may go into a can, for who may edit this module. It is a gift: nobody over there has
 * to do anything for it, and there is no way to draw something out of the tanks over there. For that
 * somebody goes there, who may, and holds the hose from that side. (⛽ Between a ship and a station
 * of one owner there is no need to: autoRefuel.ts.)
 *
 * Pinned by hoseHere.test.ts, and with several games by gasCanRandom.test.ts.
 */

import type * as Y from 'yjs';
import type { Cargo } from './cargo';
import { settleCo2 } from './co2Here';
import type { CrateCount } from './crates';
import { atOnce } from './cratesDoc';
import { inTurn, knownParts, noteParts } from './cratesHere';
import type { DoorPairing } from './doorsDoc';
import { ferryDoorsIn, moduleUnderWayIn, roomOf, routeRulesTanksIn } from './ferryDoc';
import { FLUIDS, fluidOf, type Fluid } from './gasCan';
import { tanksFor, type TanksFor } from './gasCanHere';
import { hoseNewsIn } from './hosesDoc';
import { buildDoc, buildRoomId } from './moduleBuildDoc';
import { noOre } from './ore';
import { cratedAll, pour } from './orePack';
import { PROPELLANTS, capacityOf } from './propellants';
import { refoldFuel } from './shipDoc';
import { shipTanks } from './shipTanks';
import { isBerthDoor, noteHosesInAtlas } from './stationAtlas';
import { fluidsIn, noteFluidsIn, tanksThere, type TanksThere } from './tanksTold';

/** What is sent: one of them, or ⛽ hydrogen and as much oxygen, which an engine burns together. */
export type Flow = 'fuel' | Fluid;
const isPropellant = (kind: Fluid): boolean => PROPELLANTS.some((one) => one === kind);
export const partsOf = (what: Flow): readonly Fluid[] => (what === 'fuel' ? PROPELLANTS : [what]);

/** The module on the other side, with a line to its room. */
export interface FarSide {
  roomId: string;
  /** Is it joined to this one for good? Then their water and CO₂ are the same (waterHere.ts, stationAir.ts). */
  joined: boolean;
  /** Its records, while the line is up… */
  doc(): Y.Doc | null;
  /** …and a change to them: true once its node has it. */
  write(change: (doc: Y.Doc) => boolean): Promise<boolean>;
}

/** What a hose finds on the other side. */
export interface TanksBeyond {
  /** The tanks there, of all that it could bring. */
  tanks: TanksThere[];
  /** 🚢 It isn't at this module's door any more, or not yet, as its own records have it: there is
   *  nothing to fill. */
  away: boolean;
  /** 🚏 A ferry's timetable flies on the engine's. */
  route: boolean;
  /** 💧🌫️ It has its water and CO₂ together with other modules (tanksTold.ts). */
  shares: boolean;
}

/** …by a copy of its records; null where no game that was there has said anything of its tanks yet. */
export function tanksBeyond({ joined }: Pick<FarSide, 'joined'>, doc: Y.Doc): TanksBeyond | null {
  const all = tanksThere(doc);
  if (!all) return null;
  const doors = ferryDoorsIn(doc);
  // (Where that is more of them than a look reads, it may be any.)
  const leads = (as: (door: DoorPairing) => boolean): boolean => !doors || [...doors.values()].some((one) => one.paired && as(one));
  // (This room may not have heard yet that a ship let go. What is joined for good stays, 🚀 or flies along.)
  const away = !joined && (!leads((door) => roomOf(door.connectedRoomAddress) === buildRoomId()) || moduleUnderWayIn(doc));
  const route = routeRulesTanksIn(doc);
  return {
    tanks: away ? [] : all.filter(({ kind }) => (isPropellant(kind) ? !route : !joined)),
    away, route, shares: !joined && leads((door) => !isBerthDoor(door)),
  };
}

/** How much of it can go over: what may go out here, and has room there. */
export const sendable = (what: Flow, here: readonly TanksFor[], there: readonly TanksThere[]): number =>
  Math.min(...partsOf(what).map((kind) => Math.min(here.find((one) => one.kind === kind)?.out ?? 0, there.find((one) => one.kind === kind)?.room ?? 0)));

/** What came of it: how much went out here, and whether the module over there has it. */
export interface Sent {
  units: number;
  there: boolean;
}

/** 🪢 The station hears of the hoses on that module what its own records have: somebody may have shut one, or taken it off, a moment ago. */
export function hearHoses(roomId: string, doc: Y.Doc | null): void {
  if (doc) noteHosesInAtlas(roomId, hoseNewsIn(doc, roomId));
}

/** Send that over, `most` at most, as much as it comes to when it is this tab's turn. `may`: may the
 *  player take something out of the tanks here, asked then? */
export async function sendOver(what: Flow, most: number, far: FarSide, may: () => boolean): Promise<Sent | 'coming' | 'unsaved'> {
  const poured = await inTurn(() => {
    // (What was poured a moment ago may not be in the word on the CO₂ yet.)
    settleCo2();
    const [room, doc] = [buildRoomId(), far.doc()];
    const beyond = doc && tanksBeyond(far, doc);
    for (const [id, of] of [[room, buildDoc()], [far.roomId, doc]] as const) hearHoses(id, of);
    // (Of a room with no name it could never be told whose tanks it was out of.)
    if (!doc || !beyond || !may() || room === '' || far.roomId === '' || far.roomId === room) return null;
    const units = Math.floor(Math.min(most, sendable(what, partsOf(what).map(tanksFor), beyond.tanks)));
    if (units < 1) return null;
    const cargo: Cargo = { ...noOre(), ...Object.fromEntries(partsOf(what).map((kind) => [kind, units])) };
    const all = pour(cargo, { room, known: knownParts }, { room: far.roomId, known: (pack) => fluidsIn(doc, pack) });
    if (!all) return 'unsaved';
    atOnce(() => {
      noteParts(all.pack, all.from);
      if (partsOf(what).some(isPropellant)) refoldFuel(capacityOf(shipTanks()));
    });
    if (what === 'carbondioxide') settleCo2();
    return units;
  });
  if (typeof poured === 'string') return poured;
  return poured === null ? { units: 0, there: true } : { units: poured, there: await bringOver(far) };
}

/** What this player's pack has down for that module, if that has less down. */
function owedTo(roomId: string, doc: Y.Doc): { pack: string; all: CrateCount } | null {
  const { pack, parts } = cratedAll();
  const [all, has] = [parts.get(roomId), fluidsIn(doc, pack)];
  return all && FLUIDS.some(({ kind }) => fluidOf(all.in, kind) > fluidOf(has.in, kind) || fluidOf(all.out, kind) > fluidOf(has.out, kind)) ? { pack, all } : null;
}

/** Is there something of this player's that the module over there doesn't have down yet? */
export function isOnItsWay({ roomId, doc }: Pick<FarSide, 'roomId' | 'doc'>): boolean {
  const there = doc();
  return !there || owedTo(roomId, there) !== null;
}

/** See that it has all of that: right after it was sent, and again where that was cut off. */
export function bringOver({ roomId, write }: Pick<FarSide, 'roomId' | 'write'>): Promise<boolean> {
  return write((doc) => {
    const owed = owedTo(roomId, doc);
    if (owed) noteFluidsIn(doc, owed.pack, owed.all);
    return true;
  });
}
