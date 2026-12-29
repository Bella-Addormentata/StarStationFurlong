/**
 * 🏷️ What is for sale at a crate in words: on its panel (cratePanel.ts), on the plate on it
 * (crateBuild.ts), and what a player hears of what others paid them (stall.ts, dealHere.ts).
 *
 * Pure: strings in, HTML out. Pinned by stallPanel.test.ts.
 */

import { CARGO, cargoList, cargoName, type Cargo, type CargoKind } from './cargo';
import type { Offer, Wants } from './dealHere';
import { PANEL_BAD, panelChip, panelChips, panelLine } from './machinePanel';
import { codeOf } from './marketList';
import { oreTotal } from './ore';
import { amountsOf, isPart } from './stall';

/** An offer, and how much of it the player can buy now. */
export interface Deal extends Offer {
  most: number;
}

const infoOf = (kind: CargoKind) => CARGO.find((one) => one.kind === kind)!;
/** "12 iron ore", "1 steel beam". */
const units = (n: number, kind: CargoKind): string => `${n} ${cargoName(infoOf(kind), n)}`;

type Priced = Offer['listing'];
/** "1 copper ore for each 2 iron ore". */
const priceWords = ({ good, price }: Priced): string => `${units(price.pay, price.good)} for each ${price.for === 1 ? cargoName(infoOf(good), 1) : units(price.for, good)}`;
const payOf = ({ price }: Priced, n: number): number => (n / price.for) * price.pay;

/** What there is to read of it, to anybody. */
function offerLines({ listing, left, there }: Offer): string {
  const some = Math.min(left, there);
  const least = listing.least > listing.price.for ? ` No less than ${listing.least} at a time.` : '';
  return panelLine(`🏷️ FOR SALE: ${priceWords(listing)}. ${some} left.${least}`, 'color:#f5c518;');
}

/** Why a player can buy none of it. */
function whyNone({ listing, left, there }: Offer): string {
  const { good, price, least } = listing;
  if (Math.min(left, there) < least) return `Only ${there} of that ${there === 1 ? 'is' : 'are'} here now, and ${least} is the least that you can buy.`;
  const pay = units(payOf(listing, least), price.good);
  const at = (kind: CargoKind): string => (isPart(kind) ? 'in a crate of your own on the floor here' : 'in your pack');
  return `You need ${pay} ${at(price.good)}, and room ${isPart(good) && isPart(price.good) ? 'in such a crate' : at(good)} for ${units(least, good)}.`;
}

const BUY = 'buy:';
/** What a button that buys something stands for, or null for any other. */
export function wantsOf(what: string): Wants | null {
  const [, id, rev, n, good, cost, against] = /^buy:([\w-]{12}):(\d{1,15}):(\d{1,7}) ([a-z]+) for (\d{1,7}) ([a-z]+)$/.exec(what) ?? [];
  return id ? { id, rev: Number(rev), units: Number(n), good, cost: Number(cost), against } : null;
}

/** To buy what is for sale at somebody else's crate; '' where nothing is. (What can be put in is right
 *  below it, and that pays for nothing.) */
export const buying = (deals: readonly Deal[]): string => (deals.length === 0 ? '' : deals.map(dealLines).join('') + panelLine('What you put in below is a present, and pays for nothing.'));

function dealLines(deal: Deal): string {
  const { listing, most } = deal;
  const chips = amountsOf(listing, most).map((n) => panelChip(
    `BUY ${units(n, listing.good).toUpperCase()} FOR ${units(payOf(listing, n), listing.price.good).toUpperCase()}`, `${BUY}${listing.id}:${listing.rev}:${n} ${listing.good} for ${payOf(listing, n)} ${listing.price.good}`, undefined, infoOf(listing.good).css,
  ));
  return offerLines(deal) + (chips.length > 0 ? panelChips(chips) : panelLine(whyNone(deal)));
}

/** What its owner sells of what is in it, to them. */
export const selling = (offers: readonly Offer[], opensToAll: boolean): string => (offers.length === 0 ? '' : offers.map(offerLines).join('')
  + panelLine('Others buy it here without you. To change that, go to MARKET on a computer desk.')
  + (opensToAll ? panelLine('Everybody can open this crate, so nobody has to pay for it.', PANEL_BAD)
    : panelLine('Once a friend of yours can open this crate, it is kept for them, and nobody buys out of it.')));

/** Why nothing was bought. */
export const NOT_SOLD = 'That is not for sale like that any more. Look at the price again.';

/** What the plate on it says of that, with no more than there is room for; '' for nothing. */
export function plateSale(offers: readonly Offer[]): string {
  if (offers.length === 0) return '';
  const { listing: { good, price } } = offers[offers.length - 1];
  return `${price.for === 1 ? '' : `${price.for} `}${codeOf(good)} FOR ${price.pay} ${codeOf(price.good)}${offers.length > 1 ? ', AND MORE' : ''}`;
}

/** What waits for a player of what others paid them here. */
export const paidNews = (waits: Cargo): string => `🏷️ Others bought from your crates here: ${cargoList(waits)} ${oreTotal(waits) === 1 ? 'waits' : 'wait'} for you, on the PACK page of your phone.`;
