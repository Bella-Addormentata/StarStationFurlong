/**
 * ⛏️ Ore — what players dig out of the rocks of the Silent Ring and the moon
 * (oreRocks.ts), carry in their pack (orePack.ts) and make building materials
 * from (workshop.ts). 🧊 Ice is counted with them, as it comes out of the same
 * rocks into the same pack, but it is no ore: nothing is built from it, it
 * melts into a module's water (water.ts). 🌫️ So is CO₂ ice, which turns into the CO₂
 * of a module's tanks (co2IceHere.ts). 🧶 And so is cotton, which grows on a plant rack
 * (plants.ts) and goes into the same pack: a knitting machine makes fabric of it (knit.ts).
 * 🌟 Three of them are rare: a rock with one of those in it comes about once a week, and only
 * players dig them (oreRocks.ts rareOn). Yarn is dyed with them, in colours that nothing else gives.
 * 🧵 Yarn is counted with them, too, spool by spool: a SPINNING MACHINE makes it (yarn.ts), and there are thousands of
 * kinds of it. So those are not in the list, and are no more in a count than there are any of: `kindsIn` has all that is
 * in one. 🧶 And rolls of fabric, of which there are as many kinds as anybody draws (rolls.ts), 📖 and paper, pages and books, of
 * which there are as many as anybody writes (books.ts).
 *
 * Kept apart from the building materials themselves (moduleBuild.ts): those
 * are counted in a room's own records, whose reader refuses a kind it does not
 * know, so a new kind there would hide a room's stock from older games.
 *
 * Pure: no DOM, no docs.
 */

import { isBook, isPages, isPrint, printInfo, type PrintKind } from './bookKinds';
import type { DigSite } from './stations';
import { isRoll, rollInfo, type RollKind } from './rollKinds';
import { isYarn, yarnInfo, type YarnKind } from './yarn';

/** 🌟 What there is only now and then. */
export type RareKind = 'cobalt' | 'gold' | 'willemite';
/** What there is in the rocks… */
export type DugKind = 'iron' | 'silica' | 'copper' | 'anorthite' | 'ice' | 'dryice' | RareKind;
/** …and all that goes into a pack, and is in the list. */
export type ListedKind = DugKind | 'cotton';
/** 🧵 And yarn, 🧶 rolls of fabric, 📖 and paper, pages and books. */
export type MadeKind = YarnKind | RollKind | PrintKind;
export const isMade = (kind: unknown): kind is MadeKind => isYarn(kind) || isRoll(kind) || isPrint(kind);
export type OreKind = ListedKind | MadeKind;

/** A count of each ore, 🧵 and of what yarn, fabric and paper there is. */
export type OreCount = Record<ListedKind, number> & { [yarn: YarnKind]: number } & { [roll: RollKind]: number } & { [print: PrintKind]: number };
/** …or of some of that. */
export type SomeOre = Partial<Record<ListedKind, number>> & { [yarn: YarnKind]: number } & { [roll: RollKind]: number } & { [print: PrintKind]: number };

export interface OreInfo {
  kind: OreKind;
  name: string;
  /** What more than one of them are called, if not the same. */
  many?: string;
  /** Its seams and crystals, and its name on a screen. */
  color: number;
  css: string;
  /** Where it is dug: nowhere, for what grows. */
  site?: DigSite;
  rare?: true;
}

export const ORES: ReadonlyArray<OreInfo & { kind: ListedKind }> = [
  { kind: 'iron', name: 'iron ore', color: 0xff7a2e, css: '#ff9a52', site: 'ring' },
  { kind: 'silica', name: 'silica', color: 0x9fe8ff, css: '#aeeaff', site: 'ring' },
  { kind: 'copper', name: 'copper ore', color: 0x2fd08c, css: '#5fdca6', site: 'ring' },
  { kind: 'anorthite', name: 'anorthite', color: 0xb48cff, css: '#cdb4ff', site: 'moon' },
  { kind: 'ice', name: 'ice', color: 0x6fb4ff, css: '#f2faff', site: 'ring' },
  // Frozen CO₂, as there is in comets.
  { kind: 'dryice', name: 'CO₂ ice', color: 0x9a8cc4, css: '#bdb2e0', site: 'ring' },
  { kind: 'cotton', name: 'cotton', color: 0xf6f1e4, css: '#efe6d2' },
  // The bloom on cobalt ore is crimson; willemite is a stone of zinc that glows green.
  { kind: 'cobalt', name: 'cobalt ore', color: 0xe0407f, css: '#ff86b4', site: 'ring', rare: true },
  { kind: 'gold', name: 'gold', color: 0xffcf3f, css: '#ffdf70', site: 'ring', rare: true },
  { kind: 'willemite', name: 'willemite', color: 0x4dff6a, css: '#8dff9c', site: 'moon', rare: true },
];

/** ⛏️ Those of them that are dug. */
export const DUG = ORES.filter((ore): ore is OreInfo & { kind: DugKind; site: DigSite } => ore.site !== undefined);
/** 🌟 Those that are rare, ⚙️ and those that robots dig: the others. */
export const RARE = DUG.filter((ore): ore is (typeof DUG)[number] & { kind: RareKind } => ore.rare === true);
export const MINED = DUG.filter((ore) => !ore.rare);
/** 🧵 The kinds of yarn that there are any of in these counts, by their names. */
export const spoolsIn = (...counts: OreCount[]): YarnKind[] =>
  [...new Set(counts.flatMap((ore) => Object.keys(ore).filter((kind): kind is YarnKind => isYarn(kind) && ore[kind] > 0)))].sort((a, b) => (yarnInfo(a).name < yarnInfo(b).name ? -1 : 1));
/** 🧶 The same for rolls of fabric. */
export const rollsIn = (...counts: OreCount[]): RollKind[] =>
  [...new Set(counts.flatMap((ore) => Object.keys(ore).filter((kind): kind is RollKind => isRoll(kind) && ore[kind] > 0)))].sort((a, b) => (`${rollInfo(a).name} ${a}` < `${rollInfo(b).name} ${b}` ? -1 : 1));
/** 📖 And for paper, pages and books, in this order. */
export const printsIn = (...counts: OreCount[]): PrintKind[] =>
  [...new Set(counts.flatMap((ore) => Object.keys(ore).filter((kind): kind is PrintKind => isPrint(kind) && ore[kind] > 0)))].map((kind) => [`${isBook(kind) ? 2 : isPages(kind) ? 1 : 0} ${printInfo(kind).name} ${kind}`, kind] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1)).map(([, kind]) => kind);
/** All of these that are not in the list. */
export const madeIn = (...counts: OreCount[]): MadeKind[] => [...spoolsIn(...counts), ...rollsIn(...counts), ...printsIn(...counts)];
/** All that can be in such counts, one after the other: what is in the list, and what yarn, fabric and paper there is of it. */
export const kindsIn = (...counts: OreCount[]): readonly OreInfo[] => [...ORES, ...madeIn(...counts).map(oreInfo)];
/** So many of a kind, in words. */
export const oreName = ({ name, many = name }: OreInfo, units: number): string => (units === 1 ? name : many);

/** 🧊 Is it ice, of water or of CO₂, and no ore? Robots dig it only when told to. */
export const isIce = (kind: OreKind): kind is 'ice' | 'dryice' => kind === 'ice' || kind === 'dryice';

export const isRare = (kind: OreKind): kind is RareKind => RARE.some((ore) => ore.kind === kind);

export function oreInfo(kind: DugKind): (typeof DUG)[number];
export function oreInfo(kind: OreKind): OreInfo;
export function oreInfo(kind: OreKind): OreInfo {
  return ORES.find((o) => o.kind === kind) ?? (isRoll(kind) ? rollInfo(kind) : isPrint(kind) ? printInfo(kind) : yarnInfo(kind as YarnKind));
}

export function noOre(): OreCount {
  return { iron: 0, silica: 0, copper: 0, anorthite: 0, ice: 0, dryice: 0, cotton: 0, cobalt: 0, gold: 0, willemite: 0 };
}

/** A count of just these. */
export function oreOf(some: SomeOre): OreCount {
  return { ...noOre(), ...some };
}

/** One count out of whatever `of` says for each kind, 🧵 and for each of those in `made`. */
export function eachOre(of: (kind: OreKind) => number, made: readonly MadeKind[] = []): OreCount {
  const out = noOre();
  for (const kind of [...ORES.map((ore) => ore.kind), ...made]) out[kind] = of(kind);
  return out;
}

/** Two counts made one, kind by kind, those this version doesn't know too. */
function joined(a: OreCount, b: OreCount, join: (a: number, b: number) => number): OreCount {
  const out = { ...a };
  for (const [kind, n] of Object.entries(b) as Array<[OreKind, number]>) out[kind] = join(out[kind] ?? 0, n);
  return out;
}

/** The higher of two counts for each kind. */
export function mostOre(a: OreCount, b: OreCount): OreCount {
  return joined(a, b, Math.max);
}

/** Two counts together. */
export function moreOre(a: OreCount, b: OreCount): OreCount {
  return joined(a, b, (n, more) => n + more);
}

/** What one count has over another: none of a kind the other has more of. */
export function lessOre(a: OreCount, b: OreCount): OreCount {
  return joined(a, b, (n, less) => Math.max(0, n - less));
}

/** The lower of two counts for each kind. */
export function leastOre(a: OreCount, b: OreCount): OreCount {
  return lessOre(a, lessOre(a, b));
}

/** Units in all, whatever the kind. */
export function oreTotal(ore: OreCount): number {
  return Object.values(ore).reduce((sum, n) => sum + n, 0);
}

/** "a, b and c". */
export function listed(parts: readonly string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** The same words at the start of a sentence. */
export const upper = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** "12 iron ore", "5 silica" and so on, of each kind that there is any of. */
export const orePiles = (ore: OreCount): string[] => kindsIn(ore).filter((o) => ore[o.kind] > 0).map((o) => `${ore[o.kind]} ${oreName(o, ore[o.kind])}`);

/** "12 iron ore, 5 silica and 3 copper ore"; '' for none at all. */
export function oreList(ore: OreCount): string {
  return listed(orePiles(ore));
}
/** …and how much there is of what nobody here can say the name of: ore that only a later version
 *  of the game knows. */
export function oreAndMore(ore: OreCount): string {
  const more = oreTotal(ore) - kindsIn(ore).reduce((sum, { kind }) => sum + ore[kind], 0);
  return [oreList(ore), more > 0 ? `${more} ${more === 1 ? 'unit' : 'units'} of something that your game does not know yet` : ''].filter(Boolean).join(' and ');
}

/** The lumps that `ore` comes to in a heap, where `most` of them are all that `limit` units
 *  come to: of every kind as many as there is of it, mixed. (Nobody can draw an ore that only
 *  a later version knows.) */
export function lumpsOf(ore: OreCount, most: number, limit: number): OreKind[] {
  const kinds = kindsIn(ore);
  const total = kinds.reduce((sum, { kind }) => sum + ore[kind], 0);
  const shares = kinds.map(({ kind }) => ({ kind, share: ore[kind] / total, lumps: 0 }));
  return Array.from({ length: Math.min(most, Math.ceil((total * most) / limit)) }, (_, i) => {
    // The kind that is furthest behind its share so far.
    const behind = (s: (typeof shares)[number]): number => s.share * (i + 1) - s.lumps;
    const next = shares.reduce((a, b) => (behind(b) > behind(a) ? b : a));
    next.lumps += 1;
    return next.kind;
  });
}

/** What there is to dig at a site on any day: "iron ore, silica and copper ore". */
export function oresAt(site: DigSite): string {
  return listed(MINED.filter((o) => o.site === site).map((o) => o.name));
}

/** Most of one ore a count may say. */
const MAX_COUNT = 1_000_000;
/** Most kinds in it: far more than there are of all that goes into a crate (cargo.ts), 🧵 but for yarn. A tally of what went
 *  in and out of one may have a great many kinds of that, some day. */
const MOST_KINDS = 500;

/** A count of ore out of a record: whole numbers up to `most`, none for a kind it
 *  leaves out, and null for anything else. A kind this version doesn't know stays in
 *  it, so that a later one's ore isn't lost when this one writes; not what every
 *  object has anyway (`constructor`). */
export function asOreCount(value: unknown, most = MAX_COUNT): OreCount | null {
  if (typeof value !== 'object' || value === null) return null;
  const counts = Object.entries(value).slice(0, MOST_KINDS)
    .filter(([kind, n]) => /^[a-z]{1,16}$/.test(kind) && !(kind in {}) && typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= most);
  return { ...noOre(), ...Object.fromEntries(counts) };
}
