/**
 * 🛢️ What a player does with the gas cans in this room (gasCan.ts): fills one out of the tanks of
 * the module, empties it into them, or pours it over into another that stands there.
 *
 * It is written in the player's pack first, for both ends at once (orePack.ts pour), and the
 * room's records follow: right after, or on the next visit, should this one be cut off in between
 * (cratesHere.ts settleCrates). So what is in a can is always out of some tanks, whatever anybody
 * else does at that moment, and never in both.
 *
 * Whoever may open a can may empty it, into any tanks that have room. Out of a module's tanks it
 * goes for who may edit the room, and not all of it does:
 *   - hydrogen and oxygen as much as was ever made of ice here, or poured in, and what REFUEL gives
 *     for nothing stays in the ship (iceFuel.ts FREE_FUEL). Or anybody could fill cans without end.
 *     (Nobody counts what was burnt of that. Where a ferry's home refill made up for it, that goes
 *     out in its place, and never more of it than came in.)
 *     🚏 Nothing goes in or out while a ferry's timetable flies the ship (shipDoc.ts).
 *   - 💧 water as much as went in here and no pool needs, as with ice for the pack (water.ts).
 *   - 🌫️ CO₂ out of the module's own tanks, not its neighbours'.
 *
 * Pinned by gasCanHere.test.ts, and with several games by gasCanRandom.test.ts.
 */

import type { Cargo } from './cargo';
import { ownCo2, settleCo2 } from './co2Here';
import { isCan } from './crates';
import type { Crate, CrateCount } from './crates';
import { atOnce, crateCountOf, crateOf, noteCrateCount } from './cratesDoc';
import { forMe, inTurn, isMine, knownParts, noteParts, payFor } from './cratesHere';
import type { AtCrate, Moved } from './cratesHere';
import { goesTo } from './freight';
import { FLUIDS, fareOf, fluidOf, roomFor, type Fluid } from './gasCan';
import { FREE_FUEL } from './iceFuel';
import { iceFuelMade } from './iceFuelDoc';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, moreOre, noOre, oreTotal, type OreCount } from './ore';
import { exchange, packRoom, pour, readPack, type Vessel } from './orePack';
import { capacityOf, type Propellant } from './propellants';
import { readPropellants, refoldFuel, tankRoom } from './shipDoc';
import { routeRulesFlightNow } from './shipRoute';
import { shipTanks } from './shipTanks';
import { tapped } from './tapsDoc';
import { noteGiven } from './warehouseHere';
import { waterHere } from './waterHere';

/** This module's tanks for one of them. */
export interface TanksFor {
  kind: Fluid;
  /** What is in them, and what they hold: 0 without any. */
  has: number;
  holds: number;
  /** How much of that may go into a can, and how much more they take out of one. */
  out: number;
  room: number;
  /** Why no more of it goes out than that: 🚏 the ship's route flies on them, what is left is what
   *  REFUEL gives, or it neither came out of ice here nor out of a can. */
  kept?: 'route' | 'free' | 'given';
}

function propellantTanks(one: Propellant): TanksFor {
  const capacity = capacityOf(shipTanks());
  const [level, holds] = [readPropellants(capacity)[one], tankRoom(capacity)[one]];
  const [has, flies] = [Math.floor(level), routeRulesFlightNow()];
  const [free, brought] = [level - Math.min(FREE_FUEL, capacity), iceFuelMade() + tapped('out', one) - tapped('in', one)];
  const out = flies ? 0 : Math.max(0, Math.floor(Math.min(free, brought)));
  return {
    kind: one, has, holds, out, room: flies ? 0 : Math.max(0, Math.floor(holds - level)),
    ...(out < has && { kept: flies ? 'route' : brought < free ? 'given' : 'free' }),
  };
}

function waterTanks(): TanksFor {
  const { left, tanks, own, room } = waterHere();
  return { kind: 'water', has: left, holds: tanks, out: own, room };
}

function co2Tanks(): TanksFor {
  const { has, room } = ownCo2() ?? { has: 0, room: 0 };
  return { kind: 'carbondioxide', has, holds: has + room, out: has, room };
}

export const tanksFor = (kind: Fluid): TanksFor => (kind === 'water' ? waterTanks() : kind === 'carbondioxide' ? co2Tanks() : propellantTanks(kind));

/** All of this module's tanks, as somebody at a can sees them. */
export const allTanks = (): TanksFor[] => FLUIDS.map(({ kind }) => tanksFor(kind));

/** The other end of what a can is filled out of, or emptied into: the module's tanks, or another
 *  can in this room, by its id. */
export const TANKS = 'tanks';

/** How much of one can go into this can ('in') out of the other end, or out of it ('out') into
 *  that. `at`: what the player is at it for (cratesHere.ts); `left` is what the ship around it can
 *  still carry, and what is in its tanks is no load yet. */
export function pourable(can: Crate, way: 'in' | 'out', kind: Fluid, at: AtCrate, other: string = TANKS): number {
  const tanks = other === TANKS ? tanksFor(kind) : null;
  const beside = tanks ? undefined : crateOf(other);
  if (!tanks && !(beside?.stands && isCan(other) && other !== can.id)) return 0;
  if (way === 'out') return Math.min(fluidOf(forMe(can, at.back), kind), tanks ? tanks.room : roomFor(beside!, kind));
  const there = tanks ? (at.editsRoom() ? tanks.out : 0) : fluidOf(forMe(beside!), kind);
  return Math.min(there, roomFor(can, kind, tanks ? at.left() : undefined));
}

/** 📮 Let whoever takes this can of the player's where it goes have so much ore for that. It comes out of the
 *  player's pack and goes along with the can, and what went along before is in the pack again. Null once that
 *  is so, or why nothing was done: their pack doesn't hold that much, or has no room for the other, or the ship
 *  can't carry it. */
export async function payWithCan(id: string, pays: OreCount, left: () => number): Promise<'gone' | 'full' | 'load' | 'coming' | 'unsaved' | null> {
  return inTurn(() => {
    const can = crateOf(id);
    if (!can?.stands || !isCan(id) || !isMine(can)) return null;
    const [had, has, pack] = [fareOf(can.ore), goesTo(can.label) ? pays : noOre(), readPack()];
    const [more, less] = [lessOre(has, had), lessOre(had, has)];
    if (oreTotal(lessOre(more, pack)) > 0) return 'gone';
    if (oreTotal(more) - oreTotal(less) > left()) return 'load';
    if (oreTotal(less) - oreTotal(more) > packRoom(pack)) return 'full';
    const legs = ([['in', more], ['out', less]] as const).filter(([, what]) => oreTotal(what) > 0)
      .map(([way, what]) => ({ id, label: can.label, way, what, known: (of: string) => crateCountOf(id, of) }));
    const done = legs.length > 0 ? exchange(legs, buildRoomId()) : null;
    if (legs.length > 0 && !done) return 'unsaved';
    atOnce(() => {
      if (done) noteGiven(done.pack, done.all);
      payFor(id, has);
    });
    return null;
  });
}

/** …and pour that, `most` at most, as much as it comes to when it is this tab's turn. `still`: does
 *  the player want it even then? */
export async function pourOver(
  id: string, way: 'in' | 'out', kind: Fluid, most: number, at: AtCrate, other: string = TANKS, still = (): boolean => true,
): Promise<Moved> {
  return inTurn((): Moved => {
    // (What was poured a moment ago may not be in the word on the tanks yet.)
    settleCo2();
    const [room, can] = [buildRoomId(), crateOf(id)];
    const units = can?.stands && isCan(id) && still() ? Math.min(pourable(can, way, kind, at, other), most) : 0;
    // (In a room with no name it could never be told whose tanks it was out of.)
    if (!can || room === '' || units < 1) return 0;
    const what: Cargo = { ...noOre(), [kind]: units };
    const [from, to] = way === 'in' ? [other, id] : [id, other];
    const poured = pour(what, vessel(from, room), vessel(to, room));
    if (!poured) return 'unsaved';
    atOnce(() => {
      note(from, poured.pack, poured.from);
      note(to, poured.pack, poured.to);
      if (kind === 'hydrogen' || kind === 'oxygen') refoldFuel(capacityOf(shipTanks()));
    });
    if (kind === 'carbondioxide') settleCo2();
    at.back = way === 'in' ? moreOre(at.back, what) : lessOre(at.back, what);
    return units;
  });
}

const vessel = (end: string, room: string): Vessel => (end === TANKS
  ? { room, known: knownParts }
  : { room, can: { id: end, label: crateOf(end)!.label }, known: (pack) => crateCountOf(end, pack) });

const note = (end: string, pack: string, all: CrateCount): void => (end === TANKS ? noteParts(pack, all) : noteCrateCount(end, pack, all));
