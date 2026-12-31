/**
 * 🧶 The KNITTING MACHINE: it knits a piece of fabric out of yarn, row by row, by itself (Dorkmo 2026-12-29: "Should we have a
 * knitting machine to make fabric?"). What it knits is drawn in KNIT-CAD (crtKnitApp.ts), or one of the patterns that come
 * with the machine; and which yarns that is of goes by the spools that players have put on it, in four places with numbers
 * (knittingHere.ts).
 *
 * A roll of fabric is a box as a machine has one (crates.ts `holds`), with its knit written on it: so it goes wherever
 * a crate goes. Laid out it lies there as a rug, under the same name as its box (knittingHere.ts).
 *
 * Pure: no DOM, no docs. Pinned by knitting.test.ts.
 */

import { asNamed, isCrate, type Named } from './crates';
import { FABRIC_TAKES, KNIT_H, KNIT_W, STARTS, asKnit, countsOf, dyed, packStitches, startWith, takesOf, type Knit, type Loaded, type Pattern, type Yarns } from './knit';
import { lessOre, noOre, oreTotal, type OreCount } from './ore';
import { plain } from './yarn';

/** One row of 48 takes so long, ms: 4 minutes for a piece. */
export const ROW_MS = 5_000;
export const KNIT_MS = KNIT_H * ROW_MS;

/** How big a piece is as a rug, m. */
export const RUG_SIZE = { w: 2, d: (2 * KNIT_H) / KNIT_W } as const;

/** What a machine knits, as the room's record has it. */
export interface Knitting {
  /** Who has it made. */
  by: Named;
  /** Since when. */
  at: number;
  /** The crate that is its box: what it is made of is in there from the start. */
  box: string;
  knit: Knit;
}

/** One as others write it, or null for anything else. */
export function asKnitting(value: unknown): Knitting | null {
  const { by, at, box, knit } = (value ?? {}) as Partial<Record<keyof Knitting, unknown>>;
  const [who, what] = [asNamed(by), asKnit(knit)];
  return who && what && Number.isFinite(at) && typeof box === 'string' && isCrate(box) && box.length <= 64 ? { by: who, at: at as number, box, knit: what } : null;
}

/** How many of its rows are done, with part of one. (Whoever began may have a clock that is ahead.) */
export const rowsDone = ({ at }: Pick<Knitting, 'at'>, now: number): number => Math.min(KNIT_H, Math.max(0, (now - at) / ROW_MS));
export const isKnitted = (one: Pick<Knitting, 'at'>, now: number): boolean => rowsDone(one, now) >= KNIT_H;

/** What goes into its box: so many spools of each yarn that is in it. */
export function goodsOf(knit: Pick<Knit, 'yarns' | 'stitches'>): OreCount {
  const goods = noOre();
  takesOf(knit).forEach((n, no) => { if (n > 0) goods[knit.yarns[no]] = (goods[knit.yarns[no]] ?? 0) + n; });
  return goods;
}

/** 🧵 A pattern in the yarns that are on a machine; null where one that is in it is missing. (Of one that isn't in it nobody
 *  can tell what it would have been.) */
export function knitOf(pattern: Pattern, on: Loaded): Knit | null {
  const yarns = countsOf(pattern.stitches).map((n, no) => (n > 0 ? on[no] : plain('white')));
  return yarns.includes(null) ? null : dyed(pattern, yarns as unknown as Yarns);
}
/** Is there enough of that on it? */
export const canKnit = (knit: Knit | null, on: OreCount): boolean => knit !== null && oreTotal(lessOre(goodsOf(knit), on)) === 0;

/** Spools of a kind that a machine has room for: enough for two rolls. */
export const MOST_ON = 2 * FABRIC_TAKES;

/** The patterns that every machine comes with, for whoever has drawn none. */
const NAMES = { BLANK: 'PLAIN', STRIPES: 'STRIPES', 'FAIR ISLE': 'FAIR ISLE' } as const;
const MAKER: Named = { key: 'pattern', name: 'the machine' };
export const PATTERNS: readonly Pattern[] = STARTS.map((start) => ({ name: NAMES[start], by: MAKER, stitches: packStitches(startWith(start)) }));
export const isPattern = ({ by }: Pick<Pattern, 'by'>): boolean => by.key === MAKER.key;
