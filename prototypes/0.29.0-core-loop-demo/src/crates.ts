/**
 * 📦 Crates: how players hand each other ore and ice, where they keep what their packs have
 * no room for, and how building materials get from one room to another (cargo.ts).
 *
 * A crate stands in a room and holds CRATE_LIMIT units, any mix. Anybody there may put
 * something in. It is opened by whoever put it down, and by those they let: players they
 * name, or everybody. Anyone else can take back what they put in by mistake, for as long as
 * they are still at it, and no more.
 *
 * What is in a crate is never written down as such. Each pack has a count of all that its
 * player ever put into which crate, and of all that they took out (orePack.ts), the room has
 * the counts of all packs beside each other (cratesDoc.ts), and what went in, less what came
 * out, is in there. So no game ever writes over what another did. Two who take the last
 * unit without having heard of each other both have it: the crate `owes` one then, and the
 * next one put in makes up for that.
 *
 * 🎁 A sack, in which one player gives another something, is a crate as well, as far as its
 * records go (sacksHere.ts), and so are 🗄️ a drawer under a bunk bed (drawersHere.ts),
 * 🧰 the tray for ore and ice in a trunk (trunksHere.ts), 📚 a bookshelf (shelfHere.ts), 🏬 what a room got of what others
 * put in its racks (warehouseHere.ts), and 🤝 what a player puts down to swap it with another
 * (swapsHere.ts). 🛢️ So is a gas can, which has hydrogen, oxygen, water or CO₂ in it, out of
 * the tanks of the module it stands in, and no ore (gasCan.ts). 📮 A crate can be sent
 * somewhere, for whoever goes there to take it along (freight.ts), and what they get for that
 * is in one of their own, too (payHere.ts). 🏷️ And so is what others paid somebody here for goods
 * out of their crates (dealHere.ts): one for each listing (market.ts). 🚕 And the fare that whoever
 * is flown somewhere puts down aboard the ship (faresHere.ts).
 *
 * 🚀 A player can make one of theirs a company's. Then nobody is named on it any more: who may
 * open it is in the company's book (companyStores.ts).
 *
 * 🛠️ And what a player makes at a bench is in a crate as well, its box (benchHere.ts): what it is
 * made of is what is in there, so it weighs what that does, and goes wherever a crate goes. But
 * nobody takes anything out of it, or puts more in, until it is unpacked, or taken apart.
 *
 * Pure: no DOM, no docs. Pinned by crates.test.ts.
 */

import { asCargo, isGadget, type Cargo } from './cargo';
import { asTagWords, type TagWords } from './crateTag';
import { hash53 } from './hash53';
import { asGarment, type Garment } from './garment';
import { asKnit, type Knit } from './knit';
import { asOreCount, leastOre, lessOre, moreOre, mostOre, noOre, oreTotal, kindsIn, rollsIn } from './ore';
import type { OreCount } from './ore';
import { isMaterials, type Materials } from './moduleBuild';
import { peerName } from './peerName';

/** Units a crate holds: a whole pack. */
export const CRATE_LIMIT = 50;
/** Most crates that stand in one room, 🛢️ gas cans among them. */
export const MAX_CRATES = 24;
/** Most players named on one. */
export const MAX_NAMED = 8;
/** Most units taken for real in all the crates of a room together, whatever others wrote. */
export const MOST_CRATED = 1_000_000;
/** As long as a player's name may be (identity.ts), a company's (companyBook.ts), and a station's (stations.ts). */
const MAX_NAME = 24;
const MAX_COMPANY = 48;
const MAX_PLACE = 64;

/** A player, by their identity key, with the name they had. */
export interface Named {
  key: string;
  name: string;
}

/** 📮 A station: its id, the room that ferries dock at there, and the name it had. */
export interface Place {
  station: string;
  room: string;
  name: string;
}

/** What it says on a crate. */
export interface CrateLabel {
  /** Whose it is: who put it down. */
  by: Named;
  /** When that was, ms. */
  at: number;
  /** Who else may open it: 'all', or those named. */
  opens: 'all' | readonly Named[];
  /** 🗄️ Which drawer it is, for one that its owner has under a bunk bed, 🧰 or in which trunk
   *  it is, 👩‍🚀 or in which place on a SUIT STAND (berthOf)… */
  berth?: string;
  /** …and in which turn they have that: whoever claims it after the first has left it does so in
   *  the second (cratesDoc.ts turnAt). */
  turn?: number;
  /** 📮 Where it is sent, and since when, ms, and how often who had brought it there has taken it
   *  up again since, 📋 and whether its owner has it on the list of all that is to be brought, or not
   *  (marketJobs.ts), if they said so, and when… */
  to?: Place & { at: number; again?: number; list?: { on: boolean; at: number } };
  /** …what whoever takes it there gets of what is in it… */
  pays?: OreCount;
  /** …who brought it there: with that it has arrived… */
  came?: Named;
  /** …and who got what for that, this time or before. */
  paid?: { who: Named; ore: OreCount };
  /** 🧬 It is what its owner had with them as they beamed out of the room (leftBehind.ts). */
  left?: true;
  /** 🚀 It belongs to a company: `by` is that, by the id of its book (companyBook.ts). */
  co?: true;
  /** 🛠️ It is the box of a machine (boxOf): which kind that is, one that this game may not know,
   *  and what it is made of. 📈 It may have come out `broken` (skills.ts), and once it was seen by who made
   *  it, it `counted` for their skill. 🧶 A roll of fabric is one, too: that is made of `goods` out of a pack, and has
   *  a knit on it (knitting.ts), 🧵 or is a garment by now (garment.ts). 🔌 A machine has its motors and control boards
   *  among its `goods`. And a crate with such in it says that they were made here, until who made them has seen it. */
  holds?: { kind: string; parts: Materials; broken?: true; counted?: true; goods?: OreCount; knit?: Knit; garment?: Garment };
  /** 🚕 It is the fare of a ride (faresHere.ts), which `by` put down for `who` as they came aboard their ship: for which
   *  offer that was, and to which station, by its welcome room. They fly together since (`rode`), and were `there`: then
   *  it is the driver's. */
  fare?: { who: Named; lift: string; at: string; rode?: true; there?: true };
  /** 🧶 It is no bin, but rolls of fabric that lie on one another (pilesHere.ts). */
  pile?: true;
  /** 🏷️ What a printed label says that its owner stuck on it (signsHere.ts). */
  tag?: TagWords;
  /** ✈️ It is a paper plane, and was thrown from there `to` where it came down. (It may lie somewhere else since.) */
  flew?: { x: number; z: number; to: { x: number; z: number } };
  /** 📠 It is a fax, and came out of the printer on this desk (faxHere.ts). */
  tray?: string;
}

/** 🧶 As many rolls lie in a pile. */
export const PILE_LIMIT = 10;
/** 🖼️ As many posters hang in a room. */
export const MOST_POSTERS = 40;
/** 📚 And as many books stand on a shelf. */
export const SHELF_LIMIT = 40;

/** All that one pack's player ever put into a crate, and all that they took out. */
export interface CrateCount {
  in: Cargo;
  out: Cargo;
  /** 🏬 What is counted along with that for the share that a room gets of what is in its racks
   *  (warehouseHere.ts): for how many units of ore and ice it is settled, as the room has it, or
   *  as they went out again before. Or, for the crate that has the share, what it came to of all
   *  that they put in racks, in PARTS of a unit (warehouse.ts). It only ever goes up, too. */
  tally?: number;
}

export interface Crate {
  id: string;
  label: CrateLabel;
  /** What is in it. */
  ore: Cargo;
  /** What was taken out of it twice, and has to be put in before anything more is in it. */
  owes: Cargo;
  /** It stands in the room. One that doesn't was put away, with what is in it. */
  stands: boolean;
}

/** By what it is called: is it a crate, 🛢️ a gas can, 🎁 a sack, 🗄️ a drawer, 🧰 what is in a
 *  trunk, 🏬 a room's share, 📮 what a player earned in a room, or 🤝 one side of a swap? */
export const isCrate = (id: string): boolean => id.startsWith('crate-');
export const isCan = (id: string): boolean => id.startsWith('can-');
export const isSack = (id: string): boolean => id.startsWith('sack-');
/** …✈️ and is that one a paper plane, for whoever picks it up (planesHere.ts)? (An older version of the game takes it for any other sack.) */
export const isPlane = (id: string): boolean => id.startsWith('sack-plane_');
export const isDrawer = (id: string): boolean => id.startsWith('drawer-');
export const isTrunk = (id: string): boolean => id.startsWith('trunk-');
/** 📚 …what stands on a bookshelf (shelfHere.ts)? */
export const isShelf = (id: string): boolean => id.startsWith('shelf-');
/** 🖼️ …or a poster on a wall (postersHere.ts), with nothing in it but that… */
export const isPoster = (id: string): boolean => id.startsWith('poster-');
/** …🎉 and is that a wide one, a banner? (An older version of the game takes it for any other poster.) */
export const isBanner = (id: string): boolean => id.startsWith('poster-wide_');
/** …📒 or a guest book on its ledge? */
export const isGuestBook = (id: string): boolean => id.startsWith('poster-book_');
/** Is it the room's, for everybody to put something in, and take out again what they put in themselves? */
export const isShared = (id: string): boolean => isTrunk(id) || isShelf(id);
export const isShare = (id: string): boolean => id.startsWith('share-');
export const isPay = (id: string): boolean => id.startsWith('pay-');
export const isSwap = (id: string): boolean => id.startsWith('swap-');
/** 🏷️ …or what others paid somebody for goods? */
export const isTill = (id: string): boolean => id.startsWith('sale-');
/** 🚕 …or the fare of a ride? */
export const isFare = (id: string): boolean => id.startsWith('fare-');
/** 📠 …and a fax, that lies in a printer until somebody takes it (faxHere.ts)? */
export const isFax = (id: string): boolean => id.startsWith('fax-');
/** As many lie in the printers of a room. */
export const MOST_FAXES = 12;
/** What players call a piece like that. */
export const nameOf = (id: string): string => (isCan(id) ? 'gas can' : isPlane(id) ? 'paper plane' : isSack(id) ? 'sack' : isPoster(id) ? 'poster' : 'crate');
/** 🧶 Is it a pile of fabric? (Who plays an older version may have put something else in it: then it is a crate, with all that.) */
export const isPile = ({ label, ore }: Pick<Crate, 'label' | 'ore'>): boolean => label.pile === true && !label.holds && oreTotal(ore) === rollsIn(ore).reduce((sum, kind) => sum + ore[kind], 0);
/** How much goes into it. */
export const limitOf = (crate: Pick<Crate, 'id' | 'label' | 'ore'>): number => (isPile(crate) ? PILE_LIMIT : isShelf(crate.id) ? SHELF_LIMIT : CRATE_LIMIT);
/** 🤝 The mat itself, which nothing is ever in. */
export const isMat = (id: string): boolean => id.startsWith('mat-');
/** Is it a piece of furniture, and not a part of one? */
export const isPiece = (id: string): boolean => isCrate(id) || isCan(id) || isSack(id) || isPoster(id);

/** 🧰 What the one in this trunk of this room is called: the same in every player's game, and
 *  another in every other room. (The trunk itself may well be called the same there, and a pack
 *  has all that its player ever used in one list.) */
export const trunkIdOf = (room: string, piece: string): string => `trunk-${hash53(JSON.stringify([room, piece]))}`;
/** 📚 The same for a bookshelf. */
export const shelfIdOf = (room: string, piece: string): string => `shelf-${hash53(JSON.stringify([room, piece]))}`;
/** 🏬 The same for what this room got as its share. */
export const shareIdOf = (room: string): string => `share-${hash53(JSON.stringify([room]))}`;
/** 📮 And for what the player with this key earned in it. */
export const payIdOf = (room: string, key: string): string => `pay-${hash53(JSON.stringify([room, key]))}`;
/** 🏷️ And for what others paid in it for what a player has listed. */
export const tillIdOf = (room: string, { seller, id }: { seller: string; id: string }): string => `sale-${hash53(JSON.stringify([room, seller, id]))}`;
/** 🚕 And for the fare that goes with a driver's offer, aboard their ship. */
export const fareIdOf = (room: string, { who, lift }: { who: string; lift: string }): string => `fare-${hash53(JSON.stringify([room, who, lift]))}`;
/** Whose the room's own are: the room's. */
export const THE_ROOM: Named = { key: 'room', name: 'The room' };

/** 🗄️ The two drawers under a bunk bed: under its foot, where the ladder is, and under its
 *  head. */
export type DrawerNo = 0 | 1;
export const DRAWERS: readonly DrawerNo[] = [0, 1];
/** Which drawer of which bunk bed, as its owner's label says it… (🧰 A trunk has only one, 👩‍🚀 and a SUIT STAND one for each part.) */
export const berthOf = (bunk: string, no: number): string => `${bunk}:${no}`;
/** …which bunk bed that is, and which of its two. */
export const bunkOf = (berth: string): string => berth.slice(0, -2);
export const drawerNoOf = (berth: string): DrawerNo => (berth.endsWith(':0') ? 0 : 1);

/** (There is no tally where there is nothing to it, as for most crates.) */
const counted = (into: Cargo, out: Cargo, tally: number): CrateCount => ({ in: into, out, ...(tally > 0 && { tally }) });
export const noCount = (): CrateCount => counted(noOre(), noOre(), 0);

/** The higher of two counts of one pack, which only ever go up… */
export const mostCount = (a: CrateCount, b: CrateCount): CrateCount => counted(mostOre(a.in, b.in), mostOre(a.out, b.out), Math.max(a.tally ?? 0, b.tally ?? 0));
/** …and two of them together. */
export const moreCount = (a: CrateCount, b: CrateCount): CrateCount => counted(moreOre(a.in, b.in), moreOre(a.out, b.out), (a.tally ?? 0) + (b.tally ?? 0));

/** What is in a crate, by the counts of all packs, and what it owes. */
export function inCrate(counts: readonly CrateCount[]): Pick<Crate, 'ore' | 'owes'> {
  const all = (way: 'in' | 'out'): Cargo => counts.reduce((sum, count) => moreOre(sum, count[way]), noOre());
  const [into, out] = [all('in'), all('out')];
  return { ore: lessOre(into, out), owes: lessOre(out, into) };
}

/** 🛠️ All that something in a box is made of. */
export const madeOf = ({ parts, goods }: NonNullable<CrateLabel['holds']>): Cargo => (goods ? moreOre(asCargo(parts), goods) : asCargo(parts));

/** 🛠️ The machine that is in this crate, if it is the box of one: for as long as all that it is made of is in
 *  there, and nothing else. (A player who was out of touch may have called it off as somebody else finished it, and
 *  used the crate for something. Then it is a crate with that in it. 🔌 And motors are in no box: they lie in it as anything else does.) */
export function boxOf({ label: { holds }, ore }: Pick<Crate, 'label' | 'ore'>): CrateLabel['holds'] | null {
  const parts = holds && !isGadget(holds.kind) && madeOf(holds);
  return parts && oreTotal(lessOre(ore, parts)) + oreTotal(lessOre(parts, ore)) === 0 ? holds : null;
}

/** May the player with this key take out whatever is in it? (🚕 A fare is whose it was until they are there.) */
export function mayOpen({ by, opens, fare }: CrateLabel, key: string): boolean {
  if (fare) return (fare.there ? fare.who.key : by.key) === key;
  return by.key === key || opens === 'all' || opens.some((one) => one.key === key);
}

/** What a player may take out of it: all there is, or `back`, what they put in since they
 *  came to it, as far as it is still there. (Not all they ever put in: that may be long
 *  gone, and what is in there now somebody else's.) 🚀 `more`: so many units beside that, of
 *  whatever kind, out of a company's. */
export function mayTake({ label, ore }: Pick<Crate, 'label' | 'ore'>, key: string, back: Cargo, more = 0): Cargo {
  if (mayOpen(label, key)) return ore;
  return more > 0 ? { ...ore, ...Object.fromEntries(Object.entries(ore).map(([kind, units]) => [kind, Math.min(units, (back[kind as keyof Cargo] ?? 0) + more)])) } : leastOre(ore, back);
}

/** 🧬 Is it something that the player with this key left as they beamed out, and can take back into
 *  their pack? (Others may have put building materials in.) */
export const isLeftBy = ({ id, label, ore }: Pick<Crate, 'id' | 'label' | 'ore'>, key: string): boolean =>
  label.left === true && label.by.key === key && isCrate(id) && kindsIn(ore).some(({ kind }) => ore[kind] > 0);

/** Who may open it from now on, as somebody says so: nobody, everybody, or one more player, if
 *  one more fits on it, or one fewer, who is on it already. */
export function opened(opens: CrateLabel['opens'], who: 'nobody' | 'all' | Named): CrateLabel['opens'] {
  if (who === 'nobody' || who === 'all') return who === 'all' ? who : [];
  const list = opens === 'all' ? [] : opens;
  const rest = list.filter(({ key }) => key !== who.key);
  return rest.length < list.length ? rest : [...rest, who].slice(0, MAX_NAMED);
}

/** The players to pick from who else may open a crate: those who are here first, then
 *  `friends`, each once, without the player themselves. */
export function toPickFrom(here: readonly unknown[], friends: readonly unknown[], me: string): Named[] {
  const all = new Map<string, Named>();
  for (const one of [...here, ...friends].map(asNamed)) if (one && one.key !== me && !all.has(one.key)) all.set(one.key, one);
  return [...all.values()];
}

// ── What others wrote ────────────────────────────────────────────────────────

/** A player as others write them down, or null for anything else. */
export const asNamed = (value: unknown): Named | null => calledUpTo(MAX_NAME, value);
/** …with a name that is no longer than this. */
function calledUpTo(most: number, value: unknown): Named | null {
  const { key, name } = (value ?? {}) as Partial<Record<keyof Named, unknown>>;
  return typeof key === 'string' && /^[\w-]{1,128}$/.test(key) ? { key, name: peerName(name, most, 'Somebody') } : null;
}

const isBerth = (value: unknown): value is string => typeof value === 'string' && /^[^]{1,128}:[0-5]$/.test(value);
const isTurn = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/** Who may open one, out of a room's record: nobody but whose it is where it doesn't say. */
export const asOpens = (value: unknown): CrateLabel['opens'] =>
  (value === 'all' ? value : Array.isArray(value) ? value.slice(0, MAX_NAMED).map(asNamed).filter((one) => one !== null) : []);

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
const isTime = (value: unknown): value is number => Number.isFinite(value);

/** 🛠️ What is in a box. */
function asHolds(value: unknown): CrateLabel['holds'] | null {
  const { kind, parts, broken, counted, goods, knit, garment } = (value ?? {}) as Partial<Record<keyof NonNullable<CrateLabel['holds']>, unknown>>;
  if (typeof kind !== 'string' || !/^[\w-]{1,64}$/.test(kind) || !isMaterials(parts)) return null;
  const [some, drawn, sewn] = [goods === undefined ? null : asOreCount(goods, CRATE_LIMIT), asKnit(knit), garment === undefined ? null : asGarment(garment)];
  const holds: NonNullable<CrateLabel['holds']> = { kind, parts, ...(broken === true && { broken }), ...(counted === true && { counted }), ...(some && { goods: some }), ...(drawn && { knit: drawn }), ...(sewn && { garment: sewn }) };
  const units = oreTotal(madeOf(holds));
  return units > 0 && units <= CRATE_LIMIT ? holds : null;
}

/** 📮 Where one is sent, or null for anything else. */
function asSent(value: unknown): CrateLabel['to'] | null {
  const { station, room, name, at, again, list } = (value ?? {}) as Partial<Record<keyof NonNullable<CrateLabel['to']>, unknown>>;
  return isId(station) && isId(room) && isTime(at) ? { station, room, name: peerName(name, MAX_PLACE, 'a station'), at, ...(isTurn(again) && { again }), ...(isChoice(list) && { list: { on: list.on, at: list.at } }) } : null;
}
const isChoice = (value: unknown): value is { on: boolean; at: number } => typeof (value as { on?: unknown } | null)?.on === 'boolean' && isTime((value as { at?: unknown }).at);

/** …and who got what for bringing it there. */
function asPaid(value: unknown): CrateLabel['paid'] | null {
  const { who, ore } = (value ?? {}) as Partial<Record<keyof NonNullable<CrateLabel['paid']>, unknown>>;
  const [named, got] = [asNamed(who), asOreCount(ore, CRATE_LIMIT)];
  return named && got && oreTotal(got) > 0 ? { who: named, ore: got } : null;
}

/** 🚕 …and whose fare it is, for which ride. */
function asFare(value: unknown): CrateLabel['fare'] | null {
  const { who, lift, at, rode, there } = (value ?? {}) as Partial<Record<keyof NonNullable<CrateLabel['fare']>, unknown>>;
  const driver = asNamed(who);
  return driver && isId(lift) && isId(at) ? { who: driver, lift, at, ...(rode === true && { rode }), ...(there === true && { there }) } : null;
}

/** ✈️ …and from where it was thrown to where, in any module that there can be. */
function asFlew(value: unknown): CrateLabel['flew'] | null {
  const to = (value as { to?: unknown } | null)?.to;
  return isPlaceOnFloor(value) && isPlaceOnFloor(to) ? { x: value.x, z: value.z, to: { x: to.x, z: to.z } } : null;
}
const isPlaceOnFloor = (value: unknown): value is { x: number; z: number } => [(value as { x?: unknown } | null)?.x, (value as { z?: unknown } | null)?.z].every((one) => Number.isFinite(one) && Math.abs(one as number) < 200);

/** A crate's label out of a room's record, or null for anything else. */
export function asCrateLabel(value: unknown): CrateLabel | null {
  const { by, at, opens, berth, turn, to, pays, came, paid, left, co, holds, pile, fare, tag, flew, tray } = (value ?? {}) as Partial<Record<keyof CrateLabel, unknown>>;
  const [owner, sent] = [calledUpTo(co === true ? MAX_COMPANY : MAX_NAME, by), asSent(to)];
  if (!owner || !isTime(at)) return null;
  const [pay, brought, got, boxed, rides, says, thrown] = [sent && asOreCount(pays, CRATE_LIMIT), sent && asNamed(came), sent && asPaid(paid), asHolds(holds), asFare(fare), asTagWords(tag), asFlew(flew)];
  return {
    by: owner, at, opens: co === true ? [] : asOpens(opens), ...(isBerth(berth) && { berth }), ...(isTurn(turn) && { turn }),
    ...(sent && { to: sent }), ...(brought ? { came: brought } : pay && oreTotal(pay) > 0 && { pays: pay }), ...(got && { paid: got }), ...(left === true && { left }), ...(co === true && { co }),
    ...(boxed && { holds: boxed }), ...(pile === true && { pile }), ...(rides && { fare: rides }), ...(says && { tag: says }), ...(thrown && { flew: thrown }), ...(typeof tray === 'string' && tray.length <= 128 && { tray }),
  };
}

/** A pack's count for a crate out of a record, or null for anything else. It has no upper
 *  limit: what a pack puts in and takes out again and again adds up. */
export function asCrateCount(value: unknown): CrateCount | null {
  const count = value as Partial<CrateCount> | null | undefined;
  const [into, out] = [asOreCount(count?.in, Number.MAX_SAFE_INTEGER), asOreCount(count?.out, Number.MAX_SAFE_INTEGER)];
  return into && out ? counted(into, out, Number.isSafeInteger(count?.tally) ? count!.tally! : 0) : null;
}
