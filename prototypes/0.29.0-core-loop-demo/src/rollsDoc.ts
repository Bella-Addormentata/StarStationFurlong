/**
 * 🧶 `rolls` in a room's doc: what is on each kind of roll that ever was in it (rolls.ts).
 *
 *   `<kind>` → the knit that is on such a roll (knit.ts)
 *
 * Written by whoever brings one, and by all others who know it, if it isn't there yet: it says the same whoever writes it, as the
 * kind is made out of it. Once there are very many, those are taken out that lie nowhere here.
 *
 * Pinned by rollsDoc.test.ts.
 */

import type * as Y from 'yjs';
import type { Cargo } from './cargo';
import { rollsIn } from './ore';
import { isRoll, type RollKind } from './rollKinds';
import { knitOn, learnRoll } from './rolls';

const map = (doc: Y.Doc): Y.Map<unknown> => doc.getMap('rolls');

/** Hear of all the rolls that this room knows of. */
export function hearRollsOf(doc: Y.Doc): void {
  for (const kind of map(doc).keys()) if (!isRoll(kind) || !knitOn(kind)) learnRoll(kind, map(doc).get(kind));
}

/** This room is to know what is on these. */
export function tellRollsTo(doc: Y.Doc, kinds: readonly RollKind[]): void {
  for (const kind of kinds) {
    const knit = map(doc).has(kind) ? null : knitOn(kind);
    if (knit) map(doc).set(kind, knit);
  }
}
/** …and on all of those in here. */
export const tellOfRollsIn = (doc: Y.Doc, ...cargo: Cargo[]): void => tellRollsTo(doc, rollsIn(...cargo));

/** So many a room keeps in any case: about 1 MB. (Whoever flies ferries for it leaves a room alone that holds more than 4 MB,
 *  ssf-p2p-node ferry_keeper.rs.) */
export const ROLLS_KEPT = 300;
/** Those that other players here have in their paws may be among the ones that lie nowhere: with a few of them it is left alone, or
 *  one game would write down each second what another one takes out. */
const FEW = 20;
/** It has more than that: forget what is on those that are not `here`. (Who has one with them keeps that themselves.) */
export function forgetRolls(doc: Y.Doc, here: readonly RollKind[]): void {
  if (map(doc).size <= ROLLS_KEPT) return;
  const inUse = new Set<string>(here);
  const nowhere = [...map(doc).keys()].filter((kind) => !inUse.has(kind));
  if (nowhere.length > FEW) for (const kind of nowhere) map(doc).delete(kind);
}
