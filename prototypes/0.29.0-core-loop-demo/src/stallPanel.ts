/**
 * 🏷️ What is for sale at a crate, 🛢️ or a gas can, in words: on its panel (cratePanel.ts,
 * gasCanPanel.ts), on the plate on it (crateBuild.ts, gasCanBuild.ts), and what a player hears of what
 * others paid them (stall.ts, dealHere.ts).
 *
 * Pure: strings in, HTML out. Pinned by stallPanel.test.ts.
 */

import { CARGO, cargoName, type Cargo } from './cargo';
import { mayOpen, nameOf, type Crate } from './crates';
import type { Offer, Wants } from './dealHere';
import { fluidWords, goodsList } from './gasCan';
import { PANEL_BAD, panelChip, panelChips, panelLine } from './machinePanel';
import { goodOf, type GoodKind, type Listing } from './market';
import { codeOf } from './marketList';
import { oreTotal } from './ore';
import { amountsOf, isFluid, keptIn } from './stall';

/** An offer, how much of it the player can buy now, and what of their own they need to put down here to have
 *  room for any of it (dealHere.ts needsOwn). */
export interface Deal extends Offer {
  most: number;
  needs: 'crate' | 'can' | null;
}

/** "12 iron ore", "1 steel beam", "1,000 oxygen". */
export const unitsWords = (n: number, kind: GoodKind): string => (isFluid(kind) ? fluidWords(kind, n) : `${n} ${cargoName(CARGO.find((one) => one.kind === kind)!, n)}`);

/** "1 copper ore for each 2 iron ore". */
export const priceWords = ({ good, price }: Pick<Listing, 'good' | 'price'>): string =>
  `${unitsWords(price.pay, price.good)} for each ${price.for === 1 && !isFluid(good) ? unitsWords(1, good).slice(2) : unitsWords(price.for, good)}`;
const payOf = ({ price }: Listing, n: number): number => (n / price.for) * price.pay;

const amount = (n: number): string => n.toLocaleString('en-US');

/** What there is to read of it, to anybody. */
function offerLines({ listing, left, there }: Offer): string {
  const least = listing.least > listing.price.for ? ` No less than ${amount(listing.least)} at a time.` : '';
  return panelLine(`🏷️ FOR SALE: ${priceWords(listing)}. ${amount(Math.min(left, there))} left.${least}`, 'color:#f5c518;');
}

/** Why a player can buy none of it. */
function whyNone({ listing, left, there }: Offer): string {
  const { good, price, least } = listing;
  if (Math.min(left, there) < least) return `Only ${amount(there)} of that ${there === 1 ? 'is' : 'are'} here now, and ${amount(least)} is the least that you can buy.`;
  const [gets, pays] = [keptIn(good), keptIn(price.good)];
  const at = (kept: typeof gets): string => (kept === 'pack' ? 'in your pack' : `in a ${OWN[kept]} of your own ${kept === 'can' ? 'here' : 'on the floor here'}`);
  const room = gets === 'pack' || gets !== pays ? at(gets) : gets === 'crate' ? 'in such a crate' : 'in another one';
  return `You need ${unitsWords(payOf(listing, least), price.good)} ${at(pays)}, and room ${room} for ${unitsWords(least, good)}.`;
}
const OWN = { crate: 'crate', can: 'gas can' } as const;

const BUY = 'buy:';
/** What a button that buys something stands for, or null for any other. */
export function wantsOf(what: string): Wants | null {
  const [, id, rev, n, good, cost, against] = /^buy:([\w-]{12}):(\d{1,15}):(\d{1,7}) ([a-z]+) for (\d{1,7}) ([a-z]+)$/.exec(what) ?? [];
  return id ? { id, rev: Number(rev), units: Number(n), good, cost: Number(cost), against } : null;
}

const PUT_DOWN = 'own:';
/** Which of the player's own a button puts down here, or null for any other button. */
export const ownOf = (what: string): 'crate' | 'can' | null => (what === `${PUT_DOWN}crate` ? 'crate' : what === `${PUT_DOWN}can` ? 'can' : null);

/** To buy what is for sale at somebody else's crate, or can; '' where nothing is. (What can be put in is right
 *  below it, and that pays for nothing.) */
export const buying = (deals: readonly Deal[]): string => (deals.length === 0 ? '' : deals.map(dealLines).join('') + panelLine('What you put in below is a present, and pays for nothing.'));

function dealLines(deal: Deal): string {
  const { listing, left, there, most, needs } = deal;
  const chips = amountsOf(listing, most).map((n) => panelChip(
    `BUY ${unitsWords(n, listing.good).toUpperCase()} FOR ${unitsWords(payOf(listing, n), listing.price.good).toUpperCase()}`, `${BUY}${listing.id}:${listing.rev}:${n} ${listing.good} for ${payOf(listing, n)} ${listing.price.good}`, undefined, goodOf(listing.good)!.css,
  ));
  if (chips.length > 0) return offerLines(deal) + panelChips(chips);
  const isThere = Math.min(left, there) >= listing.least;
  return offerLines(deal) + panelLine(whyNone(deal)) + (isThere && needs ? panelChips([panelChip(`PUT DOWN A ${OWN[needs].toUpperCase()} OF YOUR OWN`, `${PUT_DOWN}${needs}`)]) : '');
}

/** What its owner sells of what is in it, to them. */
export function selling(offers: readonly Offer[], { id, label }: Pick<Crate, 'id' | 'label'>): string {
  if (offers.length === 0) return '';
  return offers.map(offerLines).join('') + panelLine('Others buy it here without you. To change that, go to MARKET on a computer desk.')
    + (label.opens === 'all' ? panelLine(`Everybody can open this ${nameOf(id)}, so nobody has to pay for it.`, PANEL_BAD)
      : panelLine(`Once a friend of yours can open this ${nameOf(id)}, it is kept for them, and nobody buys out of it.`));
}

/** What the player has to know of what is for sale there: to change it if it is theirs, or to buy it. (Whoever may
 *  open it takes what they like.) */
export const saleLines = (crate: Pick<Crate, 'id' | 'label'>, deals: readonly Deal[], me: string): string =>
  (crate.label.by.key === me ? selling(deals, crate) : mayOpen(crate.label, me) ? '' : buying(deals));

/** Why nothing was bought. */
export const NOT_SOLD = 'That is not for sale like that any more. Look at the price again.';

/** What the plate on it says of that, with no more than there is room for; '' for nothing. */
export function plateSale(offers: readonly Offer[]): string {
  if (offers.length === 0) return '';
  const { listing: { good, price } } = offers[offers.length - 1];
  return `${price.for === 1 ? '' : `${amount(price.for)} `}${codeOf(good)} FOR ${amount(price.pay)} ${codeOf(price.good)}${offers.length > 1 ? ', AND MORE' : ''}`;
}

/** What waits for a player of what others paid them here. */
export const paidNews = (waits: Cargo): string => `🏷️ Others bought from you here: ${goodsList(waits)} ${oreTotal(waits) === 1 ? 'waits' : 'wait'} for you, on the PACK page of your phone.`;
