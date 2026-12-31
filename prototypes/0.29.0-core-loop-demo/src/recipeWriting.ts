/**
 * 📒 The recipe book that the player writes with TYPE on the desk computer (crtTypeApp.ts), as this browser keeps it for each player: what
 * they have picked for it out of what they found and drew (recipesHere.ts), and how long they were at each of these. What is written down
 * once is written, so it can go into another book later without any more work.
 *
 * Pinned by recipeWriting.test.ts.
 */

import { MAX_TITLE, msForThing, plainTitle } from './books';
import { storageOf } from './playersHere';
import { MOST_THINGS, thingKey, type Thing } from './recipeBook';
import { ownThings } from './recipesHere';

const KEY = 'ssf-recipe-book';

interface Kept {
  title?: string;
  /** What is in it, by thingKey. */
  picks: string[];
  /** How long they have been at each, ms. */
  ms: Record<string, number>;
}

function kept(): Kept {
  try {
    const { title, picks, ms } = (JSON.parse(storageOf().getItem(KEY) ?? 'null') ?? {}) as Partial<Record<keyof Kept, unknown>>;
    return {
      ...(typeof title === 'string' && title ? { title: title.slice(0, MAX_TITLE) } : {}),
      picks: (Array.isArray(picks) ? picks : []).filter((one): one is string => typeof one === 'string').slice(0, MOST_THINGS),
      ms: Object.fromEntries(Object.entries((ms ?? {}) as object).filter((one): one is [string, number] => Number.isFinite(one[1]) && one[1] > 0)),
    };
  } catch {
    return { picks: [], ms: {} };
  }
}
/** (What is about a drawing that is no more is forgotten.) */
function keep(is: Kept, own: readonly Thing[]): boolean {
  const there = new Set(own.map(thingKey));
  const ms = Object.fromEntries(Object.entries(is.ms).filter(([key]) => there.has(key)));
  try {
    storageOf().setItem(KEY, JSON.stringify({ ...is, picks: is.picks.filter((key) => there.has(key)), ms }));
    return true;
  } catch (err) {
    console.warn('[type] could not be kept:', err);
    return false;
  }
}

export interface RecipeDraft {
  what: 'recipes';
  title: string;
  /** Has it a title of the player's own? */
  named: boolean;
  /** What is in it, in the order in which they have picked it. */
  things: Thing[];
  /** How much of all that is written, 0 to 1, and how long the rest takes, ms. */
  part: number;
  left: number;
}
const leftOf = (thing: Thing, ms: Kept['ms']): number => Math.max(0, Math.round(msForThing(thing) - (ms[thingKey(thing)] ?? 0)));

export function recipeDraft(own = ownThings()): RecipeDraft {
  const { title, picks, ms } = kept();
  const things = picks.flatMap((key) => own.find((thing) => thingKey(thing) === key) ?? []);
  const [whole, left] = [things.reduce((sum, thing) => sum + msForThing(thing), 0), things.reduce((sum, thing) => sum + leftOf(thing, ms), 0)];
  return { what: 'recipes', title: title ?? plainTitle({ what: 'recipes' }), named: title !== undefined, things, part: whole > 0 ? 1 - left / whole : 0, left };
}
export const isWrittenDown = ({ things, left }: Pick<RecipeDraft, 'things' | 'left'>): boolean => things.length > 0 && left === 0;

/** How much of that one is written, 0 to 1. */
export const partOfThing = (thing: Thing): number => 1 - leftOf(thing, kept().ms) / msForThing(thing);

/** Put it into the book, or take it out of that. False if that is full. */
export function pickThing(key: string, own = ownThings()): boolean {
  const is = kept();
  const there = is.picks.filter((one) => own.some((thing) => thingKey(thing) === one));
  if (there.includes(key)) return keep({ ...is, picks: there.filter((one) => one !== key) }, own);
  return there.length < MOST_THINGS && keep({ ...is, picks: [...there, key] }, own);
}

/** They were at it for so long: one after the other gets written. True once that has finished it. Null: it could not be kept. */
export function writeDown(ms: number, own = ownThings()): boolean | null {
  const [is, { things, left }] = [kept(), recipeDraft(own)];
  if (left === 0) return false;
  let more = Math.max(0, ms);
  for (const thing of things) {
    const now = Math.min(more, leftOf(thing, is.ms));
    if (now > 0) is.ms[thingKey(thing)] = (is.ms[thingKey(thing)] ?? 0) + now;
    more -= now;
  }
  return keep(is, own) ? recipeDraft(own).left === 0 : null;
}

/** It is called that from now on: nothing is what it is called without. */
export function callRecipes(title: string, own = ownThings()): void {
  const { title: _, ...rest } = kept();
  const plain = title.trim().slice(0, MAX_TITLE);
  keep({ ...rest, ...(plain ? { title: plain } : {}) }, own);
}
