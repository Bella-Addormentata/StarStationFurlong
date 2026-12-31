/**
 * 🧶 What is on the rolls of fabric that the player has with them (rolls.ts), as this browser keeps it beside their pack
 * (orePack.ts, toldGoods.ts).
 *
 * Pinned by rollsKept.test.ts.
 */

import { isRoll } from './rollKinds';
import { knitOn, learnRoll } from './rolls';
import { toldHere } from './toldGoods';

/** (Most of them that are kept are some 200 KB. As many as a pack holds are among them in any case.) */
export const { keep: keepRolls, hearOf: hearOfRolls } = toldHere({
  key: 'ssf-rolls', most: 120, named: /"roll[a-z]{12}"/g, isOne: isRoll, known: knitOn, learn: learnRoll,
});
