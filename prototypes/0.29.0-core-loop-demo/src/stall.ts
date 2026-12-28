/**
 * 🏷️ The stall: what is for sale out of the crates that stand in a room, and who may take how much
 * of it for what (step 3 of the market).
 *
 * A listing (market.ts) is the seller's signed word that anybody who comes to the room it names may
 * take so much of a good out of the crates that the seller has there, for that price. So nobody
 * has to write a price on a crate, and nobody but the seller can change one: the entry itself hangs
 * in the room (stallDoc.ts), where whoever comes in finds it, also without the board.
 *
 * What is paid goes into a till, which is a crate that nobody ever sees: one for each revision of a
 * listing (crates.ts tillIdOf). How much was sold is worked out from what ever went into it, so
 * no game has to keep a count of that, and two who buy at the same time are both counted.
 *
 * Ore and ice go through the pack. Building materials never do: they go from crate to crate, and
 * whoever buys them, or pays with them, needs one of their own in the room.
 *
 * Pure: no DOM, no docs. Pinned by stall.test.ts, and with several games by dealRandom.test.ts.
 */

import { CARGO, type Cargo, type CargoKind } from './cargo';
import { CRATE_LIMIT } from './crates';
import { costOf, type GoodKind, type Terms } from './market';
import { noOre, oreTotal } from './ore';
import { PACK_LIMIT } from './orePack';

export const isCargo = (kind: GoodKind): kind is CargoKind => CARGO.some((one) => one.kind === kind);
/** Is it a building material, which nobody ever has in their pack? */
export const isPart = (kind: CargoKind): boolean => CARGO.some((one) => one.kind === kind && one.part !== undefined);

/** Units that one player can carry off, or bring, at a time: a pack, or a crate, full. */
export const MOST_AT_ONCE = Math.min(PACK_LIMIT, CRATE_LIMIT);

type Asked = Pick<Terms, 'side' | 'good' | 'units' | 'price' | 'least'>;

/** Can it be bought at the crate, without the seller? What goes into tanks can't, nor what somebody
 *  only looks for. */
export const isAtCrate = ({ side, good, price }: Pick<Terms, 'side' | 'good' | 'price'>): boolean => side === 'sell' && isCargo(good) && isCargo(price.good);

/** Can anybody carry the least of it that there is to take, and what it costs? */
export const canCarry = (terms: Asked): boolean => terms.least <= MOST_AT_ONCE && (costOf(terms, terms.least) ?? Infinity) <= MOST_AT_ONCE;

/** How many units were sold, by all that was ever paid for them. */
export const soldFor = ({ price }: Pick<Terms, 'price'>, paid: number): number => Math.floor(paid / price.pay) * price.for;

/** How many are still for sale of a listing, once so much was paid. None, where that is less than the
 *  seller lets go. */
export function leftOf(listing: Asked, paid: number): number {
  const left = listing.units - soldFor(listing, paid);
  return left >= listing.least ? left : 0;
}

/** What the buyer has to pay with, and whether they can carry off what they buy. */
export interface Purse {
  /** Units of what is asked that they have at hand. */
  has: number;
  /** Is there room for so many units of the good, once they have paid so many for them? */
  fits(units: number, paid: number): boolean;
}

/** So many units a player can buy at the most: whole lots, as many as are for sale, are there, and as
 *  they can pay for and carry off. 0 for less than the seller lets go. */
export function mostOf(listing: Asked, left: number, there: number, { has, fits }: Purse): number {
  const { price, least } = listing;
  for (let lots = Math.floor(Math.min(left, there) / price.for); lots > 0 && lots * price.for >= least; lots--) {
    const [units, pay] = [lots * price.for, lots * price.pay];
    if (pay <= has && fits(units, pay)) return units;
  }
  return 0;
}

/** The amounts to pick from up to so many: the least, some more, and all of that. */
export function amountsOf({ price, least }: Asked, most: number): number[] {
  if (most < least || most < 1) return [];
  const some = Math.ceil(10 / price.for) * price.for;
  return [...new Set([least, some, most])].filter((units) => units >= least && units <= most).sort((one, other) => one - other);
}

/** So many units of one kind, as a count of cargo. */
export const cargoOf = (kind: CargoKind, units: number): Cargo => ({ ...noOre(), [kind]: units });

/** Take so many units of a kind out of these crates, out of the first of them first: how many out of
 *  which; null if there aren't that many. */
export function outOfThese<T extends { ore: Cargo }>(crates: readonly T[], kind: CargoKind, units: number): Array<{ of: T; units: number }> | null {
  return spread(crates, ({ ore }) => ore[kind] ?? 0, units);
}

/** …and put so many into these, as far as there is room in each. */
export function intoThese<T extends { ore: Cargo }>(crates: readonly T[], units: number): Array<{ of: T; units: number }> | null {
  return spread(crates, ({ ore }) => Math.max(0, CRATE_LIMIT - oreTotal(ore)), units);
}

function spread<T>(crates: readonly T[], most: (one: T) => number, units: number): Array<{ of: T; units: number }> | null {
  let left = units;
  const all = crates.flatMap((of) => {
    const some = Math.min(left, most(of));
    left -= some;
    return some > 0 ? [{ of, units: some }] : [];
  });
  return left === 0 ? all : null;
}
