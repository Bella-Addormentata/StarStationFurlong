/**
 * 📒 What can be in a recipe book (books.ts): how the author spins a yarn that they found without a recipe (yarnsFound.ts), and what they
 * drew with KNIT-CAD and with SEW-CAD (knitsHere.ts, cutsHere.ts). Dorkmo, 2026-12-31: "Also you could write recipies you have
 * discovered. Then there might be a progress bar based on how high the skill or long the recipe."
 *
 * All of these stay on the computer that they were found or drawn on. Whoever has read the book has them on theirs, too (recipesHere.ts).
 *
 * Pure: no DOM, no docs. Pinned by recipeBook.test.ts.
 */

import { PIECE_NAMES, asCut, piecesOf, type Cut } from './garment';
import { hash53 } from './hash53';
import { KNIT_H, KNIT_W, REPEATS, asPattern, at, isPurl, unpackStitches, yarnNoOf, type Pattern } from './knit';
import { listed } from './ore';
import { STUFFS, asMix, has, mixKey, spun, yarnName, type Mix } from './yarn';

/** One of them: a yarn is what goes into the machine for it. */
export type Thing = { yarn: Mix } | { knit: Pattern } | { cut: Cut };
/** So many are in a book at most. (A knit is some 2 KB, and all of a book goes to each room that it comes to.) */
export const MOST_THINGS = 6;
/** So many are on a stack of paper. */
const A_STACK = 2;
export const paperFor = (things: number): number => Math.max(1, Math.ceil(things / A_STACK));

/** One out of a record that others wrote, or null for anything else. */
export function asThing(value: unknown): Thing | null {
  const { yarn, knit, cut } = (value ?? {}) as { yarn?: unknown; knit?: unknown; cut?: unknown };
  const [mix, pattern, garment] = [asMix(yarn), asPattern(knit), asCut(cut)];
  return mix && spun(mix) ? { yarn: mix } : pattern ? { knit: pattern } : garment ? { cut: garment } : null;
}
/** What a book has in it: each of them once, and one at least. */
export function asThings(value: unknown): Thing[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MOST_THINGS) return null;
  const all = value.map(asThing).filter((one) => one !== null);
  return all.length === value.length && new Set(all.map(thingKey)).size === all.length ? all : null;
}

const cutKeys = new WeakMap<Cut, string>();
/** The same for two that are cut the same. */
export const cutKey = (cut: Cut): string => cutKeys.get(cut) ?? cutKeys.set(cut, layOf(cut)).get(cut)!;
const layOf = ({ shape, lay }: Cut): string => hash53(JSON.stringify([shape, piecesOf(shape).map((id) => lay[id])]));
const knitKeys = new WeakMap<Pattern, string>();
/** The same for two that make the same, whatever they are called and whoever's they are. */
export const thingKey = (thing: Thing): string => ('yarn' in thing ? `yarn:${mixKey(thing.yarn)}` : 'knit' in thing ? `knit:${knitKeys.get(thing.knit) ?? knitKeys.set(thing.knit, hash53(thing.knit.stitches)).get(thing.knit)}` : `cut:${cutKey(thing.cut)}`);

/** How long it takes to write one down, in the game's hours: a drawing takes longer than a line of what goes into a machine. */
export const hoursFor = (thing: Thing): number => ('yarn' in thing ? 1 : 2);

/** 'the knit “Stars”'. */
export const nameOfThing = (thing: Thing): string =>
  ('yarn' in thing ? `${yarnName(spun(thing.yarn)!.yarn)}` : 'knit' in thing ? `the knit “${thing.knit.name}”` : `the garment “${thing.cut.name}”`);
export const thingsWords = (things: readonly Thing[]): string => listed(things.map(nameOfThing));

/** "1 yarn recipe and 2 knits". */
export function countWords(things: readonly Thing[]): string {
  const of = (what: 'yarn' | 'knit' | 'cut', name: string): string[] => {
    const n = things.filter((thing) => what in thing).length;
    return n > 0 ? [`${n} ${name}${n === 1 ? '' : 's'}`] : [];
  };
  return listed([...of('yarn', 'yarn recipe'), ...of('knit', 'knit'), ...of('cut', 'garment')]);
}

/** A knit as a typewriter draws it: a letter for every two stitches in every other row. What repeats all the way is so many wide, since a
 *  line of the page has no room for more. */
const A_LINE = 24;
const INKS = ['.', ':', 'o', '#'] as const;
function typedKnit({ stitches }: Pattern): string[] {
  const all = unpackStitches(stitches)!;
  const rows = Array.from({ length: KNIT_H / 2 }, (_, y) => Array.from({ length: KNIT_W / 2 }, (__, x) => {
    const stitch = all[at(x * 2, y * 2)];
    return isPurl(stitch) && yarnNoOf(stitch) === 0 ? '-' : INKS[yarnNoOf(stitch)];
  }).join(''));
  const repeats = REPEATS.some((n) => rows.every((row) => row.startsWith(row.slice(n / 2))));
  return repeats ? rows.map((row) => row.slice(0, A_LINE)) : rows;
}

/** What the page says of it. */
export function linesOfThing(thing: Thing): string[] {
  if ('yarn' in thing) {
    const { yarn, spools } = spun(thing.yarn)!;
    return [`YARN: ${yarnName(yarn).toUpperCase()}`, `Put ${listed(STUFFS.filter(({ stuff }) => has(thing.yarn, stuff) > 0).map(({ stuff, name }) => `${has(thing.yarn, stuff)} ${name}`))} into a SPINNING MACHINE. That makes ${spools} ${spools === 1 ? 'spool' : 'spools'}.`];
  }
  if ('knit' in thing) return [`KNIT: ${thing.knit.name}, by ${thing.knit.by.name}`, ...typedKnit(thing.knit)];
  const pieces = piecesOf(thing.cut.shape);
  return [`GARMENT: ${thing.cut.name}, by ${thing.cut.by.name}`, `Cut ${pieces.length} pieces at a SEWING BENCH: ${listed(pieces.map((id) => PIECE_NAMES[id]))}.`];
}
