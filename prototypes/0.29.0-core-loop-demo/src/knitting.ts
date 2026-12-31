/**
 * 🧶 The KNITTING MACHINE: it takes the cotton and what the colours are made of, and knits a piece of fabric out of that,
 * row by row, by itself (Dorkmo 2026-12-29: "Should we have a knitting machine to make fabric?"). What it knits is drawn
 * in KNIT-CAD (crtKnitApp.ts), or one of the patterns that come with the machine; and what colour each of its yarns is,
 * whoever loads the machine chooses (knittingPanel.ts).
 *
 * A roll of fabric is a box as a machine has one (crates.ts `holds`), with its knit written on it: so it goes wherever
 * a crate goes. Laid out it lies there as a rug, under the same name as its box (knittingHere.ts).
 *
 * Pure: no DOM, no docs. Pinned by knitting.test.ts.
 */

import { asNamed, isCrate, type Named } from './crates';
import { KNIT_H, KNIT_W, STARTS, asKnit, packStitches, startWith, takesOf, type Knit, type Pattern } from './knit';
import { lessOre, noOre, oreTotal, type OreCount } from './ore';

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

/** What goes into its box: all that it takes but the CO₂, which is out of the station's tanks. */
export function goodsOf(knit: Pick<Knit, 'yarns' | 'stitches'>): OreCount {
  const { cotton, ores } = takesOf(knit);
  return { ...noOre(), ...ores, cotton };
}

/** Is there enough of that in a pack, and in the tanks? */
export const canKnit = (knit: Pick<Knit, 'yarns' | 'stitches'>, pack: OreCount, co2: number): boolean =>
  oreTotal(lessOre(goodsOf(knit), pack)) === 0 && takesOf(knit).co2 <= co2;

/** The patterns that every machine comes with, for whoever has drawn none. */
const NAMES = { BLANK: 'PLAIN', STRIPES: 'STRIPES', 'FAIR ISLE': 'FAIR ISLE' } as const;
const MAKER: Named = { key: 'pattern', name: 'the machine' };
export const PATTERNS: readonly Pattern[] = STARTS.map((start) => ({ name: NAMES[start], by: MAKER, stitches: packStitches(startWith(start)) }));
export const isPattern = ({ by }: Pick<Pattern, 'by'>): boolean => by.key === MAKER.key;
