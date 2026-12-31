/**
 * 🧵 The yarns that the player found without a recipe, as this browser keeps them: what was in the machine is a recipe of
 * their own from then on, on the screen of every SPINNING MACHINE (spinScreen.ts).
 *
 * Pinned by spinningHere.test.ts.
 */

import { createDrawings } from './keptDrawings';
import { RECIPES, asMix, spun, type Mix, type Recipe, type YarnKind } from './yarn';

export const MOST_FOUND = 36;
const drawings = createDrawings<'mix', Mix>({ key: 'ssf-yarns', field: 'mix', most: MOST_FOUND, as: (value) => {
  const mix = asMix(value);
  return mix && spun(mix) ? mix : null;
} });

/** All of them, the last first. */
export const foundYarns = (): Recipe[] => drawings.all().map(({ mix }) => ({ needs: mix, yarn: spun(mix)!.yarn }));
/** Does the player know this yarn: by a recipe that every machine has, or by one of their own? */
export const isKnownYarn = (yarn: YarnKind, found: readonly Recipe[] = foundYarns()): boolean => [...RECIPES, ...found].some((one) => one.yarn === yarn);

/** 📒 They have read of it in a book (recipesHere.ts). False if there is no room for it: none that they found themselves goes for it. */
export function noteTold(mix: Mix, now = Date.now()): boolean {
  const made = spun(mix);
  return made !== null && (isKnownYarn(made.yarn) || typeof drawings.keep(mix, null, now) === 'object');
}

/** They found that this makes something. True if it is new to them. (Once there are as many as there can be, the first one goes.) */
export function noteFound(mix: Mix, now = Date.now()): boolean {
  const made = spun(mix);
  if (!made || isKnownYarn(made.yarn)) return false;
  if (drawings.keep(mix, null, now) === 'many') {
    drawings.drop(drawings.all().at(-1)!.id);
    drawings.keep(mix, null, now);
  }
  return true;
}
