/**
 * 📒 What of a recipe book (recipeBook.ts) the player has on this computer: the yarns that they found themselves, on the MY OWN list of every
 * SPINNING MACHINE (yarnsFound.ts), and the drawings in KNIT-CAD and SEW-CAD (knitsHere.ts, cutsHere.ts). As they have read a book, all
 * that is in it is there, too.
 *
 * Pinned by recipesHere.test.ts.
 */

import { getIdentityPub } from './keypair';
import { cutKey, thingKey, thingsWords, type Thing } from './recipeBook';
import { keepCut, keptCuts } from './cutsHere';
import { keepKnit, keptKnits } from './knitsHere';
import { spun } from './yarn';
import { foundYarns, isKnownYarn, noteFound } from './yarnsFound';

/** What the player can write down: the yarns that they found, and what they drew themselves. (What a friend has drawn is for that friend
 *  to print.) The same drawing under two names is here once. */
export function ownThings(me = getIdentityPub()): Thing[] {
  const all: Thing[] = [
    ...foundYarns().map(({ needs }) => ({ yarn: needs })),
    ...keptKnits().filter(({ knit }) => knit.by.key === me).map(({ knit }) => ({ knit })),
    ...keptCuts().filter(({ cut }) => cut.by.key === me).map(({ cut }) => ({ cut })),
  ];
  const seen = new Set<string>();
  return all.filter((thing) => !seen.has(thingKey(thing)) && seen.add(thingKey(thing)));
}

/** Can they make that one already? */
export function hasThing(thing: Thing): boolean {
  if ('yarn' in thing) return isKnownYarn(spun(thing.yarn)!.yarn);
  if ('knit' in thing) return keptKnits().some(({ knit }) => knit.stitches === thing.knit.stitches);
  const key = cutKey(thing.cut);
  return keptCuts().some(({ cut }) => cutKey(cut) === key);
}

/** They have read of all these: what is new to them now, and what there was no room for. (For a yarn there always is: yarnsFound.ts.) */
export function learnThings(things: readonly Thing[], now = Date.now()): { got: Thing[]; full: Thing[] } {
  const [got, full]: [Thing[], Thing[]] = [[], []];
  for (const thing of things) {
    if (hasThing(thing)) continue;
    const kept = 'yarn' in thing ? noteFound(thing.yarn, now) && hasThing(thing) : typeof ('knit' in thing ? keepKnit(thing.knit, null, now, true) : keepCut(thing.cut, null, now, true)) === 'object';
    (kept ? got : full).push(thing);
  }
  return { got, full };
}

const PLACES = [['yarn', 'under MY OWN at every SPINNING MACHINE'], ['knit', 'in KNIT-CAD and at every KNITTING MACHINE'], ['cut', 'in SEW-CAD and at every SEWING BENCH']] as const;
/** What came of that, in a sentence or two. (There are names in it that other players gave.) */
export function learntWords({ got, full }: { got: readonly Thing[]; full: readonly Thing[] }): string {
  const says = PLACES.flatMap(([what, where]) => {
    const some = got.filter((thing) => what in thing);
    return some.length > 0 ? [`${thingsWords(some)} ${some.length === 1 ? 'is' : 'are'} now ${where}.`] : [];
  });
  if (got.length + full.length === 0) says.push('You knew all that is in it.');
  if (full.length > 0) says.push(`There was no room for ${thingsWords(full)}. Delete one of yours under OPEN in KNIT-CAD or SEW-CAD, and read it again.`);
  return says.map((line) => line.charAt(0).toUpperCase() + line.slice(1)).join(' ');
}
