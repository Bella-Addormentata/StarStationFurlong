/**
 * 🎒 The ore pack: what one player carries home from the rocks (digSites.ts).
 *
 * It is the player's own and goes wherever they go, so it is kept with this
 * browser (localStorage) and never in a room: another player can no more empty
 * it than see it. It holds PACK_LIMIT units of ore, any mix; then it is full,
 * and the way to more is home to a workshop (workshop.ts).
 *
 * It also remembers everything ever made of its ore, by the room that was made
 * for, and all the ore that came out of each robot's hopper. That is written
 * together with the ore it took, so the one is never kept without the other,
 * and the room's own records follow it (cratesHere.ts settleMade,
 * robotDigDoc.ts). 🧊 Of the ice it remembers how much melted in which room,
 * ⛽ how much fuel was made of it in which, 💧 how much ice came back out of the water
 * of which, and how much its player made there of the water, the same way
 * (waterHere.ts settleWater, iceFuelHere.ts settleIceFuel). 🌫️ What CO₂ ice became CO₂ in the tanks of which is
 * counted with what came into those out of gas cans (co2IceHere.ts). 📦 Of each crate it knows
 * what its player put in there and took out (cratesHere.ts), 🧱 and of each room how much of
 * that was its own building materials, 🛢️ or came out of its tanks into gas cans, and back
 * (gasCanHere.ts). ✋ And it has what the player carries in their arms,
 * with the pieces that they picked up and set down, for as long as it isn't sure that their
 * rooms have heard of it (armsHere.ts). That is for one tab at a time (armsTab.ts). 📮 And it
 * knows which of the crates that were sent somewhere got there (freightHere.ts), 🧬 and what its
 * player had in their arms as they beamed out of a room where it can't stand, and their clothes (leftBehind.ts). 🧵 And
 * it has those that are with them, each with its box as it was in their arms, and which of them they wear
 * (closetHere.ts). 🧑‍🚀 And it knows which parts they fitted by hand to modules that are built, as those come out of crates
 * in one room and go to another (handFitHere.ts). 🪢 And of each hose that they fitted between two modules, or had a hand in, it knows what
 * became of that, as those may be other rooms, too (hosesHere.ts). 🧶 What is on the rolls of fabric in it is kept beside it (rollsKept.ts).
 *
 * All of this browser's tabs share it: they change it inside withPack, one at a
 * time. Whatever is stored is read as whole units within the limit.
 */

import { JACK, asCarried, asMove, type Carried, type Move } from './arms';
import type { Cargo } from './cargo';
import { asCrateCount, asCrateLabel, isSwap, moreCount, mostCount, noCount, type Crate, type CrateCount, type CrateLabel } from './crates';
import { asEnded, endOf, whoEnded, type Ended } from './freight';
import { addMaterialsTo, isMaterials, noMaterials } from './moduleBuild';
import type { Materials } from './moduleBuild';
import { ORES, asOreCount, kindsIn, lessOre, moreOre, mostOre, noOre, oreOf, oreTotal } from './ore';
import type { OreCount, OreKind, SomeOre } from './ore';
import { asHoseRecord, type HoseRecord } from './hoseLine';
import { hearOfBooks, keepBooks } from './booksTold';
import { hearOfRolls, keepRolls } from './rollsKept';
import { asRound, type Round } from './swaps';

/** Units of ore a pack holds. */
export const PACK_LIMIT = 50;
/** Most hoppers it keeps count of, the last it took from: those of 64 ships with
 *  as many robots as dig from one. There has to be an end to them, as nobody can
 *  tell which it will never see again. 📦 And most crates, 🎁 sacks among them, the last it
 *  was at. Their rooms have the same counts: this is for what a room never heard of, or
 *  another tab whose copy of the room is cut off. */
const MAX_COUNTED = 1024;
/** ✋ And most of the pieces its player moved that their rooms may not have for good. */
const MAX_MOVES = 256;

/** 🧵 And garments. */
export const MAX_CLOTHES = 12;

const KEY = 'ssf-ore-pack';

/** 💧 Water that fuel was made of: the ice it had been, and the fuel. */
export interface SplitWater {
  ice: number;
  fuel: number;
}

/** 📦 What it knows of a crate: what its player put in there and took out, and which room that
 *  is in and what it says on it, for a room that never heard of it. 🤝 Of the other's side of a
 *  mat it also knows all that was swapped there by the time they last took something out of
 *  it, by the packs that this was made with (swaps.ts). */
export interface CrateBook extends CrateCount {
  room: string;
  label: CrateLabel;
  made?: Readonly<Record<string, Round>>;
}

/** 🧑‍🚀 The parts that its player fitted by hand to a module, by their numbers (buildUnits.ts), and which room builds that. */
export interface FitBook {
  room: string;
  fitted: readonly number[];
}

/** 🪢 What became of a hose that the player had a hand in, and the two rooms that are to know. */
export interface HoseBook {
  rooms: readonly [string, string];
  is: HoseRecord;
}

/** 🧬 What was in the player's arms, or on their pallet jack, as they beamed out of this room, where
 *  it can't stand: it waits for them there. `n`: which of these it is. 🧵 `worn`: it is one of their
 *  clothes, and whether they had that on. */
export interface Waiting {
  n: number;
  room: string;
  what: Carried;
  worn?: boolean;
}

interface Pack {
  ore: OreCount;
  /** Its own name, which the rooms know it by. */
  id: string;
  /** Everything ever made of its ore, by room. */
  made: ReadonlyMap<string, Materials>;
  /** All the ore it ever took out of a robot's hopper, by hopper. */
  took: ReadonlyMap<string, OreCount>;
  /** All the ice that ever melted out of it, by room… */
  melted: ReadonlyMap<string, number>;
  /** …and all that it ever got back out of the water there. */
  drawn: ReadonlyMap<string, number>;
  /** All the fuel that was ever made of its ice, by room. */
  fuel: ReadonlyMap<string, number>;
  /** All the water that its player ever made fuel of, by room. */
  split: ReadonlyMap<string, SplitWater>;
  /** All that its player ever put into a crate and took out, by crate… */
  crates: ReadonlyMap<string, CrateBook>;
  /** …and what of that was a room's building materials, 🛢️ or out of its tanks, by room. */
  parts: ReadonlyMap<string, CrateCount>;
  /** What its player has in their arms… */
  arms: Carried | null;
  /** …how often they ever picked something up or set it down, … */
  moved: number;
  /** …and what became of each piece, for the rooms that may not have heard of it. */
  moves: readonly Move[];
  /** 📮 The ways of crates (freight.ts wayOf) that are over, as far as its player knows. */
  over: ReadonlyMap<string, Ended>;
  /** 🧬 What waits for its player in the rooms they beamed out of, the oldest first. */
  waits: readonly Waiting[];
  /** 🧵 Their clothes, and which of them they have on, by its box. */
  closet: readonly Carried[];
  wears: string | null;
  /** 🧑‍🚀 What they fitted by hand, by the job. */
  fits: ReadonlyMap<string, FitBook>;
  /** 🪢 The hoses that they had a hand in. */
  hoses: ReadonlyMap<string, HoseBook>;
}

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[ore] pack listener threw:', err);
    }
  }
}

/** Told of every change, another tab's too. */
export function subscribePack(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', heard);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', heard);
  };
}

function heard(e: StorageEvent): void {
  if (e.key === KEY || e.key === null) notify();
}

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;
const isSplit = (v: unknown): v is SplitWater => isCount((v as SplitWater | null)?.ice) && isCount((v as SplitWater).fuel);

/** What a room's part makes sense of, by room, as it was stored. */
function byRoom<T>(value: unknown, makesSense: (v: unknown) => v is T): Map<string, T> {
  return new Map(Object.entries((value ?? {}) as object).filter((m): m is [string, T] => makesSense(m[1])));
}

/** What was counted for a hopper or a crate, by its name, as it was stored: whatever
 *  `asCount` can read. */
function byName<T>(value: unknown, asCount: (v: unknown) => T | null): Map<string, T> {
  return new Map(Object.entries((value ?? {}) as object).flatMap(([name, all]): Array<[string, T]> => {
    const count = asCount(all);
    return count ? [[name, count]] : [];
  }));
}

function asCrateBook(value: unknown): CrateBook | null {
  const { room, label: says, made: was } = (value ?? {}) as Partial<Record<keyof CrateBook, unknown>>;
  const [count, label, made] = [asCrateCount(value), asCrateLabel(says), byName(was, asRound)];
  return count && label && typeof room === 'string' ? { ...count, room, label, ...(made.size > 0 && { made: Object.fromEntries(made) }) } : null;
}

function asFitBook(value: unknown): FitBook | null {
  const { room, fitted } = (value ?? {}) as Partial<Record<keyof FitBook, unknown>>;
  return typeof room === 'string' && Array.isArray(fitted) && fitted.every((no) => Number.isInteger(no) && no >= 0) ? { room, fitted } : null;
}

function asHoseBook(value: unknown): HoseBook | null {
  const { rooms, is } = (value ?? {}) as Partial<Record<keyof HoseBook, unknown>>;
  const record = asHoseRecord(is);
  return record && Array.isArray(rooms) && rooms.length === 2 && rooms.every((room) => typeof room === 'string') ? { rooms: rooms as [string, string], is: record } : null;
}

function asWaiting(value: unknown): Waiting | null {
  const { n, room, what, worn } = (value ?? {}) as Partial<Record<keyof Waiting, unknown>>;
  const carried = asCarried(what);
  return isCount(n) && typeof room === 'string' && carried ? { n, room, what: carried, ...(typeof worn === 'boolean' && { worn }) } : null;
}

/** A list with one entry written anew: it is the last on it now, and the ones that were
 *  written longest ago go where there would be too many, but for those that something still
 *  needs. (Those stay beside all the others.) */
function lastOf<T>(list: ReadonlyMap<string, T>, name: string, is: T, isNeeded = (_name: string): boolean => false): Map<string, T> {
  const others = [...list].filter(([other]) => other !== name);
  const old = new Set(others.filter(([other]) => !isNeeded(other)).slice(0, 1 - MAX_COUNTED).map(([other]) => other));
  return new Map([...others.filter(([other]) => !old.has(other)), [name, is]]);
}

/** What was stored when it was read last, and the pack that came to: it is asked for many times
 *  a second, and may know of hundreds of crates. */
let seen: { text: string; pack: Pack } | null = null;

function read(): Pack {
  const ore = noOre();
  try {
    const text = localStorage.getItem(KEY) ?? 'null';
    if (text === seen?.text) return seen.pack;
    hearOfRolls(text);
    hearOfBooks(text);
    const { id, made: from, took: out, melted, drawn, fuel, split, crates: crated, parts, arms, moved, moves: last, over, waits, closet, wears, fits, hoses, ...held } = (JSON.parse(text) ?? {}) as Record<string, unknown>;
    let room = PACK_LIMIT;
    // An ore that only a later version knows stays in too: it would be lost as
    // this one writes.
    for (const kind of Object.keys({ ...ore, ...asOreCount(held) }) as OreKind[]) {
      const n = held[kind];
      if (typeof n !== 'number' || !Number.isFinite(n)) continue;
      ore[kind] = Math.min(room, Math.max(0, Math.floor(n)));
      room -= ore[kind];
    }
    // What was made, or taken, is counted under the name it was by, or not at all.
    if (typeof id === 'string' && /^\w{1,16}$/.test(id)) {
      const moves = (Array.isArray(last) ? last : []).map(asMove).filter((move) => move !== null);
      const pack = {
        ore, id, made: byRoom(from, isMaterials), took: byName(out, asOreCount), melted: byRoom(melted, isCount), drawn: byRoom(drawn, isCount),
        fuel: byRoom(fuel, isCount), split: byRoom(split, isSplit), crates: byName(crated, asCrateBook), parts: byName(parts, asCrateCount),
        arms: asCarried(arms), moved: Math.max(isCount(moved) ? moved : 0, ...moves.map(({ n }) => n)), moves, over: byName(over, asEnded),
        waits: (Array.isArray(waits) ? waits : []).map(asWaiting).filter((one) => one !== null),
        closet: (Array.isArray(closet) ? closet : []).map(asCarried).filter((one) => one !== null), wears: typeof wears === 'string' ? wears : null, fits: byName(fits, asFitBook), hoses: byName(hoses, asHoseBook),
      };
      seen = { text, pack };
      return pack;
    }
  } catch {
    /* no storage, or not ours: an empty pack */
  }
  return {
    ore, id: Math.random().toString(36).slice(2, 10), made: new Map(), took: new Map(), melted: new Map(), drawn: new Map(), fuel: new Map(), split: new Map(),
    crates: new Map(), parts: new Map(), arms: null, moved: 0, moves: [], over: new Map(), waits: [], closet: [], wears: null, fits: new Map(), hoses: new Map(),
  };
}

function write({ ore, id, made, took, melted, drawn, fuel, split, crates, parts, arms, moved, moves, over, waits, closet, wears, fits, hoses }: Pack): boolean {
  try {
    const text = JSON.stringify({
      ...ore, id, made: Object.fromEntries(made), took: Object.fromEntries(took), melted: Object.fromEntries(melted), drawn: Object.fromEntries(drawn),
      fuel: Object.fromEntries(fuel), split: Object.fromEntries(split), crates: Object.fromEntries(crates), parts: Object.fromEntries(parts), arms, moved, moves,
      over: Object.fromEntries(over), waits, ...(closet.length > 0 && { closet, wears }), ...(fits.size > 0 && { fits: Object.fromEntries(fits) }), ...(hoses.size > 0 && { hoses: Object.fromEntries(hoses) }),
    });
    // 🧶 (What is on the rolls in it first, 📖 and in the books: nobody could tell any more, otherwise.)
    if (![keepRolls, keepBooks].every((keep) => keep(text, () => JSON.stringify([ore, arms, waits])))) return false;
    localStorage.setItem(KEY, text);
  } catch {
    return false;
  }
  notify();
  return true;
}

export function readPack(): OreCount {
  return read().ore;
}

/** How many more units fit. */
export function packRoom(ore: OreCount = readPack()): number {
  return PACK_LIMIT - oreTotal(ore);
}

/** 📈 Everything ever made of its ore, for all rooms together. */
export const madeEver = (): Materials => [...read().made.values()].reduce(addMaterialsTo, noMaterials());

/** Everything ever made of its ore for a room, with the pack's own name; null
 *  for nothing. */
export function madeFor(roomId: string): { pack: string; all: Materials } | null {
  const { id, made } = read();
  const all = made.get(roomId);
  return all ? { pack: id, all } : null;
}

/** All it ever took out of the robots' hoppers, by hopper, with the pack's own
 *  name. */
export function tookAll(): { pack: string; took: ReadonlyMap<string, OreCount> } {
  const { id, took } = read();
  return { pack: id, took };
}

/** Do `what` once no other tab of this browser is at the pack. It runs from
 *  start to end in one go, so what it finds stays true till it is done. */
export async function withPack<T>(what: () => T): Promise<T> {
  // Not there in every browser, nor on a page that isn't secure.
  const locks = (globalThis.navigator as Navigator | undefined)?.locks as LockManager | undefined;
  if (!locks) return what();
  let begun = false;
  try {
    return await locks.request(KEY, () => {
      begun = true;
      return what();
    });
  } catch (err) {
    if (begun) throw err;
    return what(); // a page that may not ask for one
  }
}

/** Put a unit of ore in (inside withPack). False when it is full, or cannot be
 *  kept. */
export function stowOre(kind: OreKind): boolean {
  const pack = read();
  if (packRoom(pack.ore) < 1) return false;
  return write({ ...pack, ore: { ...pack.ore, [kind]: pack.ore[kind] + 1 } });
}

/** 🧶 Put in so much that did not come out of a rock, all of it or none (inside withPack). False when it doesn't
 *  fit, or cannot be kept. */
export function stowAll(some: SomeOre): boolean {
  const pack = read();
  const what = oreOf(some);
  return packRoom(pack.ore) >= oreTotal(what) && write({ ...pack, ore: moreOre(pack.ore, what) });
}

/** 📖 Some of what is in it becomes something else, by the player's own hands: paper, pages or books (bookBench.ts). All of it or none
 *  (inside withPack): false when it does not hold that much, the rest and what it becomes doesn't fit, or that cannot be kept. */
export function turnInto(takes: SomeOre, gives: SomeOre): boolean {
  const pack = read();
  const [from, into] = [oreOf(takes), oreOf(gives)];
  if (oreTotal(lessOre(from, pack.ore)) > 0) return false;
  const ore = moreOre(lessOre(pack.ore, from), into);
  // (None of those is written down as none of it.)
  return packRoom(ore) >= 0 && write({ ...pack, ore: { ...noOre(), ...Object.fromEntries(Object.entries(ore).filter(([, n]) => n > 0)) } });
}

/** Put in the ore out of a robot's hopper, all of it or none, inside withPack.
 *  All it ever took out of that one by now, or null when it doesn't fit or
 *  cannot be kept. `known` is the room's word for what that was before: a pack
 *  written by an older version has lost its own. */
export function stowFrom(hopper: string, ore: OreCount, known: (pack: string) => OreCount): OreCount | null {
  const pack = read();
  if (packRoom(pack.ore) < oreTotal(ore)) return null;
  const before = mostOre(known(pack.id), pack.took.get(hopper) ?? noOre());
  const all = moreOre(before, ore);
  return write({ ...pack, ore: moreOre(pack.ore, ore), took: lastOf(pack.took, hopper, all) }) ? all : null;
}

/** What is counted along with what goes into a crate, or comes out of it. */
export interface Along {
  /** 🏬 The share that a room gets of what is in its racks (warehouseHere.ts) is settled for so
   *  many units more. */
  settles?: number;
  /** And so much of what goes in goes right on into others. */
  gives?: readonly Onward[];
  /** 🤝 Or all the swaps by which it is the player's (swapsHere.ts). */
  made?: CrateBook['made'];
  /** 🏷️ Or this much of what is in the pack is used up for it: the label that is stuck on (signsHere.ts). */
  uses?: SomeOre;
}
/** Some of what goes into a crate goes on into this one, through nobody's pack. */
export interface Onward extends Pick<Crate, 'id' | 'label'> {
  ore: OreCount;
  /** 🏬 It counts for so many PARTS there, if that is the room's share. */
  parts?: number;
  /** 📮 And so much of it comes out again into the player's pack, if they earned it (payHere.ts). */
  fits?: OreCount;
  /** As for stowFrom. */
  known: (pack: string) => CrateCount;
}
/** All that the player ever put into such a one by now, and took out. */
export type Gave = Pick<Crate, 'id' | 'label'> & { all: CrateCount };

/** A pack once this went into one of its crates, or came out: with all that ever did by now down in
 *  its book, and the same for those that some of it went on into, and what came out of these, 📮 and
 *  that the way of the first is over if its label says that it has arrived. (What
 *  went in or came out itself is for whoever asks to take from it, or add.) `known`: the room's word
 *  for the first of them. None of those that the `moves` are about is forgotten for it, 🤝 nor any
 *  side of a mat: what the player put there would be theirs again without the swaps it went by. */
function crated(
  pack: Pack, { id, label }: Pick<Crate, 'id' | 'label'>, room: string, way: 'in' | 'out', cargo: Cargo, known: CrateCount, moves: readonly Move[],
  { settles = 0, gives = [], made }: Along = {},
): { so: Pack; all: CrateCount; gave: Gave[] } {
  const counted = (of: string, there: CrateCount, more: CrateCount): CrateCount => moreCount(mostCount(there, pack.crates.get(of) ?? noCount()), more);
  const sum = (of: (one: Onward) => OreCount): OreCount => gives.reduce((all, one) => moreOre(all, of(one)), noOre());
  const fitsOf = ({ fits = noOre() }: Onward): OreCount => fits;
  const all = counted(id, known, { in: noOre(), out: sum(({ ore }) => ore), [way]: cargo, tally: settles });
  const gave = gives.map((one): Gave => ({ id: one.id, label: one.label, all: counted(one.id, one.known(pack.id), { in: one.ore, out: fitsOf(one), tally: one.parts ?? 0 }) }));
  const isNeeded = (one: string): boolean => isSwap(one) || moves.some((move) => move.id === one);
  const book = lastOf(pack.crates, id, { ...all, room, label, ...(made && { made }) }, isNeeded);
  const crates = gave.reduce((so, one) => lastOf(so, one.id, { ...one.all, room, label: one.label }, isNeeded), book);
  const over = label.came && !whoEnded(label, pack.over) ? lastOf(pack.over, ...endOf(label, label.came)) : pack.over;
  return { so: { ...pack, ore: moreOre(pack.ore, sum(fitsOf)), crates, over }, all, gave };
}

/** 🧱 All that ever went out of what a room itself has into the crates and 🛢️ cans there ('in'), and out
 *  of them into that, once this did, too. `known`: the room's word for it. */
const ofRoom = (pack: Pack, room: string, known: CrateCount, way: 'in' | 'out', cargo: Cargo): CrateCount =>
  moreCount(mostCount(known, pack.parts.get(room) ?? noCount()), { ...noCount(), [way]: cargo });

/** 📦 Put ore into a crate in this room ('in'), or take it out of there ('out'), all of it or
 *  none, inside withPack. All that ever went either way between the two by now, with the pack's
 *  own name; or null when the pack does not hold that much, or has no room for it, or
 *  the change cannot be kept. `known`: as for stowFrom. 🏬 `along`: kept with it, or none of it is.
 *
 *  🧱 Or building materials, which come from the room itself, and go to it: with `knownParts`,
 *  the room's word for what of its own ever went into crates here and came out of them by
 *  this pack's player. Nothing goes through the pack then, but it has the count of both. */
export function moveCrated(
  crate: Pick<Crate, 'id' | 'label'>, room: string, way: 'in' | 'out', cargo: Cargo,
  known: (pack: string) => CrateCount, knownParts?: (pack: string) => CrateCount, along?: Along,
): { pack: string; all: CrateCount; gave: Gave[]; parts?: CrateCount } | null {
  const pack = read();
  const fits = way === 'in' ? oreTotal(lessOre(cargo, pack.ore)) === 0 : packRoom(pack.ore) >= oreTotal(cargo);
  const uses = oreOf(along?.uses ?? {});
  if ((!knownParts && !fits) || oreTotal(lessOre(uses, pack.ore)) > 0) return null;
  const { so, ...counts } = crated(pack, crate, room, way, cargo, known(pack.id), pack.moves, along);
  if (knownParts) {
    const parts = ofRoom(pack, room, knownParts(pack.id), way, cargo);
    return write({ ...so, parts: room ? new Map(pack.parts).set(room, parts) : pack.parts }) ? { pack: pack.id, ...counts, parts } : null;
  }
  return write({ ...so, ore: lessOre(way === 'in' ? lessOre(so.ore, cargo) : moreOre(so.ore, cargo), uses) }) ? { pack: pack.id, ...counts } : null;
}

/** 🏷️ So much that comes out of a crate, or goes into it, along with other such moves. */
export interface Leg extends Pick<Crate, 'id' | 'label'> {
  way: 'in' | 'out';
  what: Cargo;
  /** As for stowFrom. */
  known: (pack: string) => CrateCount;
  along?: Along;
}

/** 🏷️ Do all of these at once, or none of it, inside withPack: what comes out of crates and does not go
 *  into others is in the pack then, but for what is `used` up, and what goes in and does not come out of one has come out of
 *  the pack. Only ore is ever in there: of building materials, 🛢️ gases and water as much goes in as
 *  comes out. All that ever went either way at each crate by now, with the pack's own name; or null when
 *  the pack does not hold that much, or has no room for it, or the change cannot be kept. */
export function exchange(legs: readonly Leg[], room: string, used: Cargo = noOre()): { pack: string; all: Gave[] } | null {
  const pack = read();
  const sum = (of: 'in' | 'out'): Cargo => legs.filter(({ way }) => way === of).reduce<Cargo>((all, { what }) => moreOre(all, what), noOre());
  const [out, into] = [sum('out'), sum('in')];
  const has = lessOre(moreOre(pack.ore, out), used);
  const ore = lessOre(has, into);
  if (oreTotal(lessOre(used, out)) > 0 || oreTotal(lessOre(into, has)) > 0 || packRoom(ore) < 0 || others(lessOre(ore, pack.ore)) > 0) return null;
  let so = pack;
  const all = legs.map(({ id, label, way, what, known, along }): Gave => {
    const { so: next, all: count } = crated(so, { id, label }, room, way, what, known(pack.id), so.moves, along);
    so = next;
    return { id, label, all: count };
  });
  // (None of those is written down as none of it.)
  const held = { ...noOre(), ...Object.fromEntries(Object.entries(ore).filter(([, n]) => n > 0)) };
  return write({ ...so, ore: held }) ? { pack: pack.id, all } : null;
}
/** 🧑‍🚀 Parts come out of crates in this room and are fitted by hand to a module that another builds, or this one, all of them or none, inside
 *  withPack. Nothing goes through the pack, but it has the count of it all, written at once. All that ever went either way at each crate
 *  by now, all that ever came out of crates among that room's building materials, and all that the player ever fitted to that module, with
 *  the pack's own name; or null when that cannot be kept. */
export function fitOut(
  legs: readonly Leg[], here: string,
  to: { room: string; job: string; fitted: readonly number[]; what: Cargo; known: (pack: string) => { parts: CrateCount; fitted: readonly number[] } },
): { pack: string; all: Gave[]; parts: CrateCount; fitted: readonly number[] } | null {
  const pack = read();
  let so = pack;
  const all = legs.map(({ id, label, what, known, along }): Gave => {
    const { so: next, all: count } = crated(so, { id, label }, here, 'out', what, known(pack.id), so.moves, along);
    so = next;
    return { id, label, all: count };
  });
  const known = to.known(pack.id);
  const parts = ofRoom(so, to.room, known.parts, 'out', to.what);
  const fitted = [...new Set([...known.fitted, ...(so.fits.get(to.job)?.fitted ?? []), ...to.fitted])].sort((a, b) => a - b);
  so = { ...so, parts: new Map(so.parts).set(to.room, parts), fits: lastOf(so.fits, to.job, { room: to.room, fitted }) };
  return write(so) ? { pack: pack.id, all, parts, fitted } : null;
}
/** 🧑‍🚀 All that they ever fitted to the modules that a room builds, and all that they ever took out of crates for that room, with the pack's own
 *  name; null for nothing. */
export function fittedFor(room: string): { pack: string; fits: Array<{ job: string; fitted: readonly number[] }>; parts: CrateCount | null } | null {
  const { id, fits, parts } = read();
  const own = [...fits].filter(([, one]) => one.room === room).map(([job, { fitted }]) => ({ job, fitted }));
  return own.length > 0 ? { pack: id, fits: own, parts: parts.get(room) ?? null } : null;
}
/** 🪢 What became of a hose, inside withPack: with a `leg` it came out of a crate in this room for that, or went into one, both written at
 *  once. The pack's own name, and all that ever went either way at that crate by now; or null when it can't be kept. */
export function bookHose(hose: HoseBook, here: string, leg?: Leg): { pack: string; all: Gave[] } | null {
  const pack = read();
  const hoses = lastOf(pack.hoses, hose.is.id, hose);
  if (!leg) return write({ ...pack, hoses }) ? { pack: pack.id, all: [] } : null;
  const { id, label, way, what, known, along } = leg;
  const { so, all } = crated(pack, { id, label }, here, way, what, known(pack.id), pack.moves, along);
  return write({ ...so, hoses }) ? { pack: pack.id, all: [{ id, label, all }] } : null;
}
/** 🪢 All that they know of the hoses on a module. */
export const hosesBooked = (room: string): HoseRecord[] => [...read().hoses.values()].filter(({ rooms }) => rooms.includes(room)).map(({ is }) => is);
/** The units of it that are not ore. */
const others = (cargo: Cargo): number => oreTotal(cargo) - kindsIn(cargo).reduce((sum, { kind }) => sum + cargo[kind], 0);

/** 🛢️ What something is poured out of, or into: a gas can in this room, or the room's own tanks. */
export interface Vessel {
  room: string;
  can?: Pick<Crate, 'id' | 'label'>;
  /** As for stowFrom: of the can, or as moveCrated's `knownParts`. */
  known: (pack: string) => CrateCount;
}

/** 🛢️ Pour that much out of the one into the other, inside withPack. None of it goes through the
 *  pack, but it has the count of both, written at once: whatever comes in between, there is as much
 *  more in the one as there is less in the other. All that ever went either way at each of them by
 *  now, with the pack's own name; or null when that cannot be kept. */
export function pour(what: Cargo, from: Vessel, to: Vessel): { pack: string; from: CrateCount; to: CrateCount } | null {
  const pack = read();
  let so = pack;
  const poured = ({ room, can, known }: Vessel, way: 'in' | 'out'): CrateCount => {
    if (can) {
      const { so: next, all } = crated(so, can, room, way, what, known(pack.id), so.moves);
      so = next;
      return all;
    }
    // (What comes out of the tanks goes into a can.)
    const all = ofRoom(so, room, known(pack.id), way === 'out' ? 'in' : 'out', what);
    so = { ...so, parts: new Map(so.parts).set(room, all) };
    return all;
  };
  const counts = { from: poured(from, 'out'), to: poured(to, 'in') };
  return write(so) ? { pack: pack.id, ...counts } : null;
}

/** What it knows of the crates, by crate, 🧱 and of building materials in them, 🛢️ and of what came
 *  out of its tanks into cans, by the room whose they were, with the pack's own name. */
export function cratedAll(): { pack: string; crates: ReadonlyMap<string, CrateBook>; parts: ReadonlyMap<string, CrateCount> } {
  const { id, crates, parts } = read();
  return { pack: id, crates, parts };
}

/** 📮 The ways of crates that are over, as far as the player knows… */
export const waysOver = (): ReadonlyMap<string, Ended> => read().over;
/** …and that these are, too (inside withPack). */
export function noteOver(ways: ReadonlyArray<readonly [string, Ended]>): void {
  const pack = read();
  write({ ...pack, over: ways.reduce((all, [way, end]) => lastOf(all, way, end), pack.over) });
}

/** 🤝 The pack's own name, for as long as there is this pack: one that was never kept is now. Or
 *  null when it can't be. */
export function keepPack(): string | null {
  const pack = read();
  return write(pack) ? pack.id : null;
}

/** ✋ What the player has in their arms, or null. */
export const inArms = (): Carried | null => read().arms;

/** The pieces they picked up and set down that their rooms may not have for good, with the
 *  pack's own name. */
export function movesMade(): { pack: string; moves: readonly Move[] } {
  const { id, moves } = read();
  return { pack: id, moves };
}

/** Their rooms have these for good (inside withPack). */
export function forgetMoves(done: readonly Move[]): void {
  const pack = read();
  write({ ...pack, moves: pack.moves.filter(({ n }) => !done.some((move) => move.n === n)) });
}

/** What a room has down of a piece and a pack: the last move there out of that pack, the last
 *  on this piece if it was out of another (movesDoc.ts), and what went between the two if it
 *  is a crate. */
export interface KnownOfPiece {
  last: number;
  after?: string;
  count: CrateCount;
}

/** The next move of a pack, with its number, and all that it knows of by then. */
function nextMove({ moved, moves }: Pick<Pack, 'moved' | 'moves'>, where: Pick<Move, 'room' | 'id' | 'put'>, known: KnownOfPiece): { move: Move; moves: Move[] } {
  // (No player ever gets that far: whoever wrote it down there was somebody else.)
  const last = known.last < 2 ** 40 ? known.last : 0;
  // (Where a piece got to in the end is all that its room has to hear of.)
  const before = moves.find((one) => one.room === where.room && one.id === where.id);
  const after = known.after ?? before?.after;
  const move = { ...where, n: Math.max(moved, last) + 1, ...(after && { after }) };
  return { move, moves: [...moves.filter((one) => one !== before), move] };
}

/** 🛠️ Note that the player unpacks a machine out of its box, inside withPack: the box is gone, as if they had
 *  picked it up, all that was in it is counted out of it, for good, and the machine stands there, as if they
 *  had set it down. Both moves with the pack's own name, and the count of the box; or null when it can't be
 *  kept. `known`: the room's own word, for either piece. */
export function unpackBox(
  box: Pick<Crate, 'id' | 'label' | 'ore'>, room: string, piece: Pick<Move, 'id' | 'put'>, known: (id: string) => (pack: string) => KnownOfPiece, along?: Along,
): { pack: string; moves: Move[]; all: CrateCount; gave: Gave[] } | null {
  const pack = read();
  const [ofBox, ofPiece] = [known(box.id)(pack.id), known(piece.id)(pack.id)];
  const gone = nextMove(pack, { room, id: box.id }, ofBox);
  const there = nextMove({ moved: gone.move.n, moves: gone.moves }, { room, ...piece }, ofPiece);
  if (there.moves.length > MAX_MOVES) return null;
  const { so, all, gave } = crated(pack, box, room, 'out', box.ore, ofBox.count, there.moves, along);
  return write({ ...so, moves: there.moves }) ? { pack: pack.id, moves: [gone.move, there.move], all, gave } : null;
}

/** ✋ Note that the player picks up `takes`, or, with null, that they set down what they have
 *  in their arms, inside withPack. 🛒 With a pallet jack by the handle it goes onto its forks,
 *  or comes off them, and the jack itself is let go once there is nothing on it. What is in
 *  a crate goes with it, and is counted out of that crate or into it, as by moveCrated, 🏬 `along`,
 *  too, 📮 with what they get for bringing it. The move with its number, the pack's own name, and
 *  the crate's count; or null when their arms are full, or empty, or the change cannot be kept, or
 *  there is too much already that their rooms may not have for good. `known`: the room's own word. */
export function movePiece(
  takes: Carried | null, where: Pick<Move, 'room' | 'id' | 'put'>, known: (pack: string) => KnownOfPiece, along?: Along,
): { pack: string; move: Move; all: CrateCount | null; gave: Gave[] } | null {
  const pack = read();
  const { arms: held } = pack;
  const jack = held?.kind === JACK ? held : null;
  const what = takes ?? jack?.load ?? held;
  if (!what || (takes && held && (!jack || jack.load || takes.kind === JACK))) return null;
  const room = known(pack.id);
  const { move, moves } = nextMove(pack, where, room);
  if (moves.length > MAX_MOVES) return null;
  const { so, all, gave } = what.crate
    ? crated(pack, { id: move.id, label: where.put?.label ?? what.crate.label }, move.room, takes ? 'out' : 'in', what.crate.ore, room.count, moves, along)
    : { so: pack, all: null, gave: [] };
  const { load, ...bare } = jack ?? {};
  const arms = !jack || (!takes && !load) ? takes : { ...(bare as Carried), ...(takes && { load: takes }) };
  return write({ ...so, arms, moves }) ? { pack: pack.id, move, all, gave } : null;
}

/** 🛒 The player has a pallet jack by the handle that stood nowhere before, or, with null, puts
 *  away the one they have, inside withPack. False when their arms are full, or there is
 *  something on the jack, or it cannot be kept. */
export function holdJack(jack: Carried | null): boolean {
  const pack = read();
  if (jack ? pack.arms : pack.arms?.kind !== JACK || pack.arms.load) return false;
  return write({ ...pack, arms: jack });
}

/** 🧵 The player's clothes, and which of them they have on, if any. */
export function closet(): { all: readonly Carried[]; wears: string | null } {
  const { closet: all, wears } = read();
  return { all, wears };
}

/** 🧵 What they have in their arms, or on their pallet jack, is one of their clothes now, and they have it on, inside
 *  withPack. False where that is nothing, or they have too many, or it can't be kept. */
export function wearFromArms(): boolean {
  const pack = read();
  const { arms: held } = pack;
  const [jack, what] = held?.kind === JACK ? [held, held.load] : [null, held];
  if (!what || pack.closet.length >= MAX_CLOTHES) return false;
  const { load: _, ...bare } = jack ?? {};
  return write({ ...pack, arms: jack && (bare as Carried), closet: [...pack.closet.filter(({ id }) => id !== what.id), what], wears: what.id });
}

/** 🧵 They put another of them on, or with null none, inside withPack. */
export function putOnFrom(id: string | null): boolean {
  const pack = read();
  return (id === null || pack.closet.some((one) => one.id === id)) && write({ ...pack, wears: id });
}

/** 🧵 They have one of them in their arms, in its box, inside withPack. False if those are full. */
export function takeFromCloset(id: string): boolean {
  const pack = read();
  const what = pack.closet.find((one) => one.id === id);
  return what !== undefined && !pack.arms && write({ ...pack, arms: what, closet: pack.closet.filter((one) => one !== what), wears: pack.wears === id ? null : pack.wears });
}

/** 🧬 What waits for the player in the rooms that they beamed out of, the oldest first… */
export const waiting = (): readonly Waiting[] => read().waits;

/** …and now what they have in their arms waits in this one, or their pallet jack with what is on it,
 *  inside withPack. What that is; or null for nothing, or if it cannot be kept. */
export function leaveArms(room: string): Carried | null {
  const pack = read();
  const { arms: what } = pack;
  if (!what) return null;
  return write({ ...pack, arms: null, waits: [...pack.waits, { n: nextOf(pack), room, what }] }) ? what : null;
}
const nextOf = ({ waits }: Pack): number => Math.max(0, ...waits.map(({ n }) => n)) + 1;

/** 🧵 And all their clothes wait there, inside withPack. Which of them those are; none if they have none, or
 *  it cannot be kept. */
export function leaveCloset(room: string): number[] {
  const pack = read();
  const first = nextOf(pack);
  const all = pack.closet.map((what, i): Waiting => ({ n: first + i, room, what, worn: what.id === pack.wears }));
  return all.length > 0 && write({ ...pack, closet: [], wears: null, waits: [...pack.waits, ...all] }) ? all.map(({ n }) => n) : [];
}

/** 🧵 They have those of them with them again, inside withPack, as many as they can, the one that they had on
 *  first: and that is on again, unless they wear something else by now. How many those are, or null where the
 *  change cannot be kept. */
export function fetchCloset(these: readonly number[]): number | null {
  const pack = read();
  const all = pack.waits.filter(({ n, worn }) => worn !== undefined && these.includes(n));
  const out = all.sort((a, b) => Number(b.worn) - Number(a.worn)).slice(0, Math.max(0, MAX_CLOTHES - pack.closet.length));
  if (out.length === 0) return 0;
  const wears = pack.wears ?? out.find(({ worn }) => worn)?.what.id ?? null;
  const closet = [...pack.closet, ...out.map(({ what }) => what)];
  return write({ ...pack, closet, wears, waits: pack.waits.filter((one) => !out.includes(one)) }) ? out.length : null;
}

/** They have it in their arms again, inside withPack. Null if those are full, or it waits there no
 *  more, or the change cannot be kept. */
export function fetchLeft(n: number): Carried | null {
  const pack = read();
  const one = pack.waits.find((waits) => waits.n === n);
  return one && !pack.arms && write({ ...pack, arms: one.what, waits: pack.waits.filter((other) => other !== one) }) ? one.what : null;
}

/** 🧬 Nothing waits for them in this crate any more, whatever they put in it: somebody took it out
 *  who has their key, at another computer (inside withPack). */
export function forgetLeft(id: string): void {
  const pack = read();
  const book = pack.crates.get(id);
  if (!book?.label.left) return;
  const { left: _, ...label } = book.label;
  write({ ...pack, crates: new Map(pack.crates).set(id, { ...book, label }) });
}

/** Take ore out, all of it or none, and note what it became and for which room
 *  ('' for none that lasts), inside withPack. False when it does not hold that
 *  much, or the change cannot be kept. */
export function spendOre(takes: OreCount, makes: Materials, roomId: string): boolean {
  const pack = read();
  if (ORES.some(({ kind }) => pack.ore[kind] < takes[kind])) return false;
  const made = new Map(pack.made);
  if (roomId) made.set(roomId, addMaterialsTo(made.get(roomId) ?? noMaterials(), makes));
  return write({ ...pack, ore: lessOre(pack.ore, takes), made });
}

/** 🏭 The same for what goes into a crate in this room as it is made, building materials that are the
 *  player's and not the room's. What moveCrated gives back; or null. */
export function makeInto(
  crate: Pick<Crate, 'id' | 'label'>, room: string, takes: OreCount, makes: Cargo, known: (pack: string) => CrateCount, along?: Along,
): { pack: string; all: CrateCount; gave: Gave[] } | null {
  const pack = read();
  if (oreTotal(lessOre(takes, pack.ore)) > 0) return null;
  const { so, ...counts } = crated(pack, crate, room, 'in', makes, known(pack.id), pack.moves, along);
  return write({ ...so, ore: lessOre(so.ore, takes) }) ? { pack: pack.id, ...counts } : null;
}

/** 🧊 Take ice out, all of it or none, to melt in a room ('' for none that
 *  lasts), inside withPack. All that ever melted there out of this pack by now,
 *  with the pack's own name, or null when it does not hold that much, or the
 *  change cannot be kept. `known`: as for stowFrom. ⛽ Or it becomes fuel there,
 *  `fuelEach` out of each unit, and that is what is counted. */
export function spendIce(units: number, roomId: string, known: (pack: string) => number, fuelEach?: number): { pack: string; all: number } | null {
  const pack = read();
  if (pack.ore.ice < units) return null;
  const book = fuelEach === undefined ? 'melted' : 'fuel';
  const all = Math.max(known(pack.id), pack[book].get(roomId) ?? 0) + units * (fuelEach ?? 1);
  const rooms = new Map(pack[book]);
  if (roomId) rooms.set(roomId, all);
  return write({ ...pack, ore: { ...pack.ore, ice: pack.ore.ice - units }, [book]: rooms }) ? { pack: pack.id, all } : null;
}

/** 🌫️ Take CO₂ ice out, all of it or none, and have it in this room's tanks as CO₂, one of that for each,
 *  inside withPack. All that ever went either way between those and cans by now, this among what came in, with the
 *  pack's own name, or null when it does not hold that much, or the change cannot be kept. `known`: as moveCrated's
 *  `knownParts`. */
export function thawInto(units: number, room: string, known: (pack: string) => CrateCount): { pack: string; all: CrateCount } | null {
  const pack = read();
  if (pack.ore.dryice < units) return null;
  const all = ofRoom(pack, room, known(pack.id), 'out', { ...noOre(), carbondioxide: units });
  return write({ ...pack, ore: { ...pack.ore, dryice: pack.ore.dryice - units }, parts: new Map(pack.parts).set(room, all) }) ? { pack: pack.id, all } : null;
}

/** 💧 Put in ice out of a room's water, all of it or none, inside withPack. All that
 *  this pack ever got out of there by now, with its own name, or null when it doesn't
 *  fit or cannot be kept. `known`: as for stowFrom. Unlike a hopper no room is ever
 *  left out of this count: a copy of it that knows nothing of it goes by the pack. */
export function drawIce(units: number, roomId: string, known: (pack: string) => number): { pack: string; all: number } | null {
  const pack = read();
  if (packRoom(pack.ore) < units) return null;
  const all = Math.max(known(pack.id), pack.drawn.get(roomId) ?? 0) + units;
  return write({ ...pack, ore: { ...pack.ore, ice: pack.ore.ice + units }, drawn: new Map(pack.drawn).set(roomId, all) }) ? { pack: pack.id, all } : null;
}

/** How much of `what` this pack has down for a room, with the pack's own name;
 *  null for none. */
function countFor(roomId: string, what: 'melted' | 'drawn' | 'fuel'): { pack: string; all: number } | null {
  const pack = read();
  const all = pack[what].get(roomId);
  return all ? { pack: pack.id, all } : null;
}

/** All the ice of this pack that ever melted in a room… */
export const meltedFor = (roomId: string): { pack: string; all: number } | null => countFor(roomId, 'melted');

/** …all that it ever got back out of the water there… */
export const drawnFor = (roomId: string): { pack: string; all: number } | null => countFor(roomId, 'drawn');

/** …and all the fuel that was ever made there of it. */
export const fuelFor = (roomId: string): { pack: string; all: number } | null => countFor(roomId, 'fuel');

/** 💧 Note that the player makes fuel of the water of so much ice in a room, `fuelEach`
 *  out of each, inside withPack. Nothing comes out of the pack for it, but all tabs
 *  go by its count. All that ever was there by now, or null when it cannot be kept.
 *  `known`: as for stowFrom. */
export function splitWater(units: number, roomId: string, known: (pack: string) => SplitWater, fuelEach: number): { pack: string; all: SplitWater } | null {
  const pack = read();
  const [room, own] = [known(pack.id), pack.split.get(roomId) ?? { ice: 0, fuel: 0 }];
  const all = { ice: Math.max(room.ice, own.ice) + units, fuel: Math.max(room.fuel, own.fuel) + units * fuelEach };
  const split = new Map(pack.split);
  if (roomId) split.set(roomId, all);
  return write({ ...pack, split }) ? { pack: pack.id, all } : null;
}

/** …and all that ever was, with the pack's own name; null for none. */
export function splitFor(roomId: string): { pack: string; all: SplitWater } | null {
  const pack = read();
  const all = pack.split.get(roomId);
  return all ? { pack: pack.id, all } : null;
}
