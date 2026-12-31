/**
 * 🧶 Which knit is on a roll of fabric (rollKinds.ts): all that this game has seen so far.
 *
 * A roll goes from pack to crate to pack as a mere name, and its knit goes along beside it: every room has the knits of the
 * rolls that were ever in it (rollsDoc.ts), and a browser those of the rolls that its player has with them (rollsKept.ts).
 * The name is made out of the knit, so nobody can write down another one for it, and it doesn't matter who says so.
 *
 * Pure: no DOM, no docs. Pinned by rolls.test.ts.
 */

import { hash53 } from './hash53';
import { asKnit, countsOf, type Knit } from './knit';
import { goodsOf } from './knitting';
import type { OreCount } from './ore';
import { callRoll, isRoll, rollInfo, type RollKind } from './rollKinds';
import { yarnLook } from './yarn';

const known = new Map<RollKind, Knit>();
/** What some knits are called, that were asked for before. */
const names = new WeakMap<Knit, RollKind>();

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
function nameFor({ name, by, stitches, yarns }: Knit): RollKind {
  let [left, word] = [Number.parseInt(hash53(JSON.stringify([name, by.key, by.name, stitches, yarns])), 16), ''];
  for (let i = 0; i < 12; i++) [left, word] = [Math.floor(left / 26), LETTERS[left % 26] + word];
  return `roll${word}`;
}

/** A roll of this, as it is counted. */
export function rollOf(knit: Knit): RollKind {
  const had = names.get(knit);
  if (had) return had;
  // (As everybody reads it who gets to know it.)
  const as = asKnit(knit) ?? knit;
  const kind = nameFor(as);
  names.set(knit, kind);
  if (!known.has(kind)) learn(kind, as);
  return kind;
}

function learn(kind: RollKind, knit: Knit): void {
  known.set(kind, knit);
  const counts = countsOf(knit.stitches);
  callRoll(kind, knit.name, yarnLook(knit.yarns[counts.indexOf(Math.max(...counts))]).color);
}

/** Somebody has written down that this is what is on it. Whether it is. */
export function learnRoll(kind: unknown, value: unknown): kind is RollKind {
  if (!isRoll(kind)) return false;
  if (known.has(kind)) return true;
  const knit = asKnit(value);
  if (!knit || nameFor(knit) !== kind) return false;
  learn(kind, knit);
  return true;
}

/** What is on a roll, or null for one that nobody has told this game of. */
export const knitOn = (kind: RollKind): Knit | null => known.get(kind) ?? null;
/** What a roll is made of, or null for the same. */
export function madeOfRoll(kind: RollKind): OreCount | null {
  const knit = knitOn(kind);
  return knit && goodsOf(knit);
}

/** The colours of the yarns on a roll, the one that there is most of first. */
export function colorsOf(kind: RollKind): number[] {
  const knit = knitOn(kind);
  if (!knit) return [rollInfo(kind).color];
  const counts = countsOf(knit.stitches);
  return [0, 1, 2, 3].filter((no) => counts[no] > 0).sort((a, b) => counts[b] - counts[a]).map((no) => yarnLook(knit.yarns[no]).color);
}
