/**
 * 🏷️ The stall: what is for sale out of the crates and gas cans that stand in a room, and who may
 * take how much of it for what (steps 3 and 4 of the market).
 *
 * A listing (market.ts) is the seller's signed word that anybody who comes to the room it names may
 * take so much of a good out of the crates that the seller has there, 🛢️ or out of their gas cans, for
 * that price. So nobody has to write a price on a crate, and nobody but the seller can change one: the
 * entry itself hangs in the room (stallDoc.ts), where whoever comes in finds it, also without the board.
 *
 * What is paid goes into a till, which is a crate that nobody ever sees: one for each listing
 * (crates.ts tillIdOf). Along with that, each buyer counts there how many units they got for it (the
 * till's `tally`), so two who buy at the same time are both counted, by whichever revision they
 * bought. A revision says how many were sold before it, as far as its seller had heard, and
 * whatever was sold beyond that comes off its units.
 *
 * Ore and ice go through the pack. Building materials never do: they go from crate to crate, and
 * whoever buys them, or pays with them, needs one of their own in the room. 🛢️ Nor do gases and water:
 * those are poured from gas can to gas can.
 *
 * Pure: no DOM, no docs. Pinned by stall.test.ts, and with several games by dealRandom.test.ts.
 */

import { CARGO, type Cargo } from './cargo';
import { CRATE_LIMIT, boxOf, isCan, isCrate, type Crate } from './crates';
import { goesTo } from './freight';
import { FLUIDS, fluidInfo, roomFor, type Fluid } from './gasCan';
import { costOf, type GoodKind, type Listing, type Terms } from './market';
import { noOre, oreTotal } from './ore';
import { PACK_LIMIT } from './orePack';

/** What a player has a good in: their pack, or, as nobody ever has that in there, crates of their own
 *  in the room for building materials, 🔌 motors and control boards, 🛢️ and gas cans for what goes into tanks. */
export type KeptIn = 'pack' | 'crate' | 'can';
export const keptIn = (kind: GoodKind): KeptIn => (isFluid(kind) ? 'can' : CARGO.some((one) => one.kind === kind && (one.part !== undefined || one.gadget)) ? 'crate' : 'pack');
export const isFluid = (kind: GoodKind): kind is Fluid => FLUIDS.some((one) => one.kind === kind);

/** Is a good sold out of something that is called this, or bought into it? */
export const isFor = (id: string, kind: GoodKind): boolean => (isFluid(kind) ? isCan(id) : isCrate(id));

/** Units of a good that one player can carry off, or bring, at a time: a pack, a crate or a gas can, full. */
export const mostAtOnce = (kind: GoodKind): number => (isFluid(kind) ? fluidInfo(kind).holds : Math.min(PACK_LIMIT, CRATE_LIMIT));

type Asked = Pick<Terms, 'side' | 'good' | 'units' | 'price' | 'least'>;

/** Of which of the two nobody can carry as much at a time as the least that there is to take, or as that
 *  costs; null for neither. */
export function tooMuch(terms: Asked): GoodKind | null {
  if (terms.least > mostAtOnce(terms.good)) return terms.good;
  return (costOf(terms, terms.least) ?? Infinity) > mostAtOnce(terms.price.good) ? terms.price.good : null;
}

/** Is what its owner sells here taken out of this crate, 🛢️ or gas can? Not if it is to be brought
 *  somewhere, nor if it is there for somebody: for the friends who can open it, or with what its owner left
 *  as they beamed out. 🛠️ Nor is what a machine in its box is made of. */
export const isStock = ({ id, label, stands, ore }: Pick<Crate, 'id' | 'label' | 'stands' | 'ore'>): boolean =>
  (isCrate(id) || isCan(id)) && stands && !goesTo(label) && !boxOf({ label, ore }) && label.pile !== true && label.left !== true && (label.opens === 'all' || label.opens.length === 0);

/** How many units were sold that this revision doesn't know of, of so many that ever were. */
export const soldSince = ({ sold }: Pick<Listing, 'sold'>, ever: number): number => Math.max(0, ever - sold);

/** How many are still for sale of a listing, once so many ever were sold: whole lots, as some may have
 *  been sold by what it said before, in others. None, where that is less than the seller lets go. */
export function leftOf(listing: Asked & Pick<Listing, 'sold'>, ever: number): number {
  const [all, lot] = [listing.units - soldSince(listing, ever), listing.price.for];
  const left = Math.floor(all / lot) * lot;
  return left >= listing.least ? left : 0;
}

/** What the buyer has to pay with, and whether they can carry off what they buy. */
export interface Purse {
  /** Units of what is asked that they have at hand. */
  has: number;
  /** Is there room for so many units of the good, once they have paid so many for them? (Where there is,
   *  there is for fewer of both.) */
  fits(units: number, paid: number): boolean;
}

/** So many units a player can buy at the most: whole lots, as many as are for sale, are there, and as
 *  they can pay for and carry off. 0 for less than the seller lets go. */
export function mostOf(listing: Asked, left: number, there: number, { has, fits }: Purse): number {
  const { price, least } = listing;
  let [lots, tooMany] = [0, Math.min(Math.floor(Math.min(left, there) / price.for), Math.floor(has / price.pay)) + 1];
  while (tooMany - lots > 1) {
    const some = Math.floor((lots + tooMany) / 2);
    if (fits(some * price.for, some * price.pay)) lots = some;
    else tooMany = some;
  }
  return lots * price.for >= least ? lots * price.for : 0;
}

/** The amounts to pick from up to so many: the least, some more, and all of that. */
export function amountsOf({ good, price, least }: Asked, most: number): number[] {
  if (most < least || most < 1) return [];
  const some = Math.ceil(mostAtOnce(good) / 5 / price.for) * price.for;
  return [...new Set([least, some, most])].filter((units) => units >= least && units <= most).sort((one, other) => one - other);
}

/** So many units of one kind, as a count of cargo. */
export const cargoOf = (kind: GoodKind, units: number): Cargo => ({ ...noOre(), [kind]: units });

/** Take so many units of a kind out of these crates, 🛢️ or gas cans, out of the first of them first: how
 *  many out of which; null if there aren't that many. */
export function outOfThese<T extends { ore: Cargo }>(crates: readonly T[], kind: GoodKind, units: number): Array<{ of: T; units: number }> | null {
  return spread(crates, ({ ore }) => ore[kind] ?? 0, units);
}

type Inside = Pick<Crate, 'ore' | 'owes'>;
/** How many units of a kind there is room for in one of those that it goes into. */
export const roomIn = (one: Inside, kind: GoodKind): number => (isFluid(kind) ? roomFor(one, kind) : Math.max(0, CRATE_LIMIT - oreTotal(one.ore)));

/** …and put so many into these, as far as there is room in each. */
export function intoThese<T extends Inside>(crates: readonly T[], kind: GoodKind, units: number): Array<{ of: T; units: number }> | null {
  return spread(crates, (one) => roomIn(one, kind), units);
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
