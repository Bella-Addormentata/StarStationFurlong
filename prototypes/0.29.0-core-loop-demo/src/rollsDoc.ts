/**
 * 🧶 `rolls` in a room's doc: what is on each kind of roll that ever was in it (rolls.ts, toldGoods.ts).
 *
 *   `<kind>` → the knit that is on such a roll (knit.ts)
 *
 * Pinned by rollsDoc.test.ts.
 */

import type * as Y from 'yjs';
import type { Cargo } from './cargo';
import { rollsIn } from './ore';
import { isRoll } from './rollKinds';
import { knitOn, learnRoll } from './rolls';
import { toldInRoom } from './toldGoods';

/** So many a room keeps in any case: about 1 MB. (Whoever flies ferries for it leaves a room alone that holds more than 4 MB,
 *  ssf-p2p-node ferry_keeper.rs.) */
export const ROLLS_KEPT = 300;

export const { hear: hearRollsOf, tell: tellRollsTo, forget: forgetRolls } = toldInRoom({ under: 'rolls', most: ROLLS_KEPT, isOne: isRoll, known: knitOn, learn: learnRoll });
/** The room is to know what is on all the rolls in here. */
export const tellOfRollsIn = (doc: Y.Doc, ...cargo: Cargo[]): void => tellRollsTo(doc, rollsIn(...cargo));
