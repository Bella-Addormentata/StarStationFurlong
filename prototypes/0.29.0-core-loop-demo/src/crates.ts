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
 * records go (sacksHere.ts), and so is 🗄️ a drawer under a bunk bed (drawersHere.ts).
 *
 * Pure: no DOM, no docs. Pinned by crates.test.ts.
 */

import type { Cargo } from './cargo';
import { asOreCount, leastOre, lessOre, moreOre, mostOre, noOre } from './ore';
import { peerName } from './peerName';

/** Units a crate holds: a whole pack. */
export const CRATE_LIMIT = 50;
/** Most crates that stand in one room. */
export const MAX_CRATES = 24;
/** Most players named on one. */
export const MAX_NAMED = 8;
/** Most units taken for real in all the crates of a room together, whatever others wrote. */
export const MOST_CRATED = 1_000_000;
/** As long as a player's name may be (identity.ts). */
const MAX_NAME = 24;

/** A player, by their identity key, with the name they had. */
export interface Named {
  key: string;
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
  /** 🗄️ Which drawer it is, for one that its owner has under a bunk bed (berthOf)… */
  berth?: string;
  /** …and what each of the others had put in there as they last heard of it, by their keys
   *  (drawersHere.ts). */
  seen?: Readonly<Record<string, Cargo>>;
}

/** All that one pack's player ever put into a crate, and all that they took out. */
export interface CrateCount {
  in: Cargo;
  out: Cargo;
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

/** By what it is called: is it a crate, 🎁 a sack, or 🗄️ a drawer? */
export const isCrate = (id: string): boolean => id.startsWith('crate-');
export const isSack = (id: string): boolean => id.startsWith('sack-');
export const isDrawer = (id: string): boolean => id.startsWith('drawer-');

/** 🗄️ The two drawers under a bunk bed: under its foot, where the ladder is, and under its
 *  head. */
export type DrawerNo = 0 | 1;
export const DRAWERS: readonly DrawerNo[] = [0, 1];
/** Which drawer of which bunk bed, as its owner's label says it… */
export const berthOf = (bunk: string, no: DrawerNo): string => `${bunk}:${no}`;
/** …which bunk bed that is, and which of its two. */
export const bunkOf = (berth: string): string => berth.slice(0, -2);
export const drawerNoOf = (berth: string): DrawerNo => (berth.endsWith(':0') ? 0 : 1);

export const noCount = (): CrateCount => ({ in: noOre(), out: noOre() });

/** The higher of two counts of one pack, which only ever go up. */
export const mostCount = (a: CrateCount, b: CrateCount): CrateCount => ({ in: mostOre(a.in, b.in), out: mostOre(a.out, b.out) });

/** What is in a crate, by the counts of all packs, and what it owes. */
export function inCrate(counts: readonly CrateCount[]): Pick<Crate, 'ore' | 'owes'> {
  const all = (way: 'in' | 'out'): Cargo => counts.reduce((sum, count) => moreOre(sum, count[way]), noOre());
  const [into, out] = [all('in'), all('out')];
  return { ore: lessOre(into, out), owes: lessOre(out, into) };
}

/** May the player with this key take out whatever is in it? */
export function mayOpen({ by, opens }: CrateLabel, key: string): boolean {
  return by.key === key || opens === 'all' || opens.some((one) => one.key === key);
}

/** What a player may take out of it: all there is, or `back`, what they put in since they
 *  came to it, as far as it is still there. (Not all they ever put in: that may be long
 *  gone, and what is in there now somebody else's.) */
export function mayTake({ label, ore }: Pick<Crate, 'label' | 'ore'>, key: string, back: Cargo): Cargo {
  return mayOpen(label, key) ? ore : leastOre(ore, back);
}

/** The label with a player's name put on it, if one more fits, or taken off if it is
 *  there. */
export function named(opens: CrateLabel['opens'], who: Named): readonly Named[] {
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
export function asNamed(value: unknown): Named | null {
  const { key, name } = (value ?? {}) as Partial<Record<keyof Named, unknown>>;
  return typeof key === 'string' && /^[\w-]{1,128}$/.test(key) ? { key, name: peerName(name, MAX_NAME, 'Somebody') } : null;
}

const isBerth = (value: unknown): value is string => typeof value === 'string' && /^[^]{1,128}:[01]$/.test(value);

/** A crate's label out of a room's record, or null for anything else. One that doesn't say
 *  who may open it is for its owner alone. */
export function asCrateLabel(value: unknown): CrateLabel | null {
  const { by, at, opens, berth, seen } = (value ?? {}) as Partial<Record<keyof CrateLabel, unknown>>;
  const owner = asNamed(by);
  if (!owner || typeof at !== 'number' || !Number.isFinite(at)) return null;
  const list = Array.isArray(opens) ? opens.slice(0, MAX_NAMED).map(asNamed).filter((one) => one !== null) : [];
  return { by: owner, at, opens: opens === 'all' ? 'all' : list, ...(isBerth(berth) && { berth }), ...(seen instanceof Object && { seen: asSeen(seen) }) };
}

const asSeen = (value: object): CrateLabel['seen'] => Object.fromEntries(Object.entries(value).flatMap(([key, ore]) => {
  const put = asOreCount(ore, Number.MAX_SAFE_INTEGER);
  return put ? [[key, put]] : [];
}));

/** A pack's count for a crate out of a record, or null for anything else. It has no upper
 *  limit: what a pack puts in and takes out again and again adds up. */
export function asCrateCount(value: unknown): CrateCount | null {
  const count = value as Partial<CrateCount> | null | undefined;
  const [into, out] = [asOreCount(count?.in, Number.MAX_SAFE_INTEGER), asOreCount(count?.out, Number.MAX_SAFE_INTEGER)];
  return into && out ? { in: into, out } : null;
}
