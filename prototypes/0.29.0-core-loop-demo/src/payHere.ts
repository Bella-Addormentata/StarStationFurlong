/**
 * 📮 What a player earns in this room by bringing a crate to where it goes (freight.ts).
 *
 * As they set it down, that goes on out of it into a crate of their own in this room that nobody
 * ever sees (crates.ts payIdOf), and out of there into their pack, as much as there is room for: all
 * in one go, so whoever is cut off right then has either set it down and got that, or neither.
 * What doesn't fit waits for them there. They hear of it whenever they come by, and take it on
 * the PACK page of their phone.
 *
 * Pinned by payHere.test.ts, and with several games by armsRandom.test.ts.
 */

import { payIdOf } from './crates';
import type { Crate } from './crates';
import { crateCountOf, crateOf, cratesVisit } from './cratesDoc';
import { me, takeAll, thatFits } from './cratesHere';
import type { OutOf } from './cratesHere';
import { roomStateHere } from './croupier';
import { getIdentityPub } from './keypair';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, noOre, oreTotal } from './ore';
import type { OreCount } from './ore';
import { packRoom } from './orePack';
import type { Onward } from './orePack';

/** All that the player earned here and has not taken yet. */
export function earned(): Crate {
  const id = payIdOf(buildRoomId(), getIdentityPub());
  return crateOf(id) ?? { id, label: { by: me(), at: 0, opens: [] }, ore: noOre(), owes: noOre(), stands: true };
}

/** What is counted along as they get this `pay` for a crate that they set down: what they `got`
 *  into their pack, and the `rest` that waits. (What they took twice before, at two computers that
 *  had not heard of each other, goes off it.) */
export function payAlong(pay: OreCount): { along: Onward; got: OreCount; rest: OreCount } {
  const { id, label, owes } = earned();
  const there = lessOre(pay, owes);
  const got = thatFits(there, packRoom());
  return { along: { id, label, ore: pay, fits: got, known: (pack) => crateCountOf(id, pack) }, got, rest: lessOre(there, got) };
}

/** Take out what waits, as much as fits into the pack. */
export const takePay = (): Promise<OutOf | 'coming' | 'unsaved'> => takeAll(earned().id, () => true);

/** On which visit the player heard of it. */
let told = -1;

/** Looked at once a second (main.ts tendBuilds): what waits for them here, once a visit. (Of what
 *  they earn on this one they hear as they do.) */
export function tendPay(): OreCount | null {
  if (!roomStateHere() || told === cratesVisit()) return null;
  told = cratesVisit();
  const { ore } = earned();
  return oreTotal(ore) > 0 ? ore : null;
}
