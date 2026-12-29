/**
 * 📮 BRING IT TO ME: a buyer who is far away asks the seller of a listing to send it to them (step 4 of the
 * market).
 *
 * What they ask is a listing itself: it is wanted, at the price that the seller asks, where the buyer is, and
 * says whom they ask (market.ts `asks`). So it needs nothing of its own on the board: it is
 * signed, ends by itself, and is taken back in MINE like any other, and whoever else has the same goods can
 * bring it as well.
 *
 * The seller hears of it, and sends a crate there, or a gas can, from its panel (deliverHere.ts). With that a
 * listing of what is in it stands on the board, for where it goes. By that everybody can tell that the seller
 * agreed, and nobody has to write so.
 *
 * Nobody owes anybody anything until the goods are there: the buyer pays at the crate, as at any other, and
 * whoever is there can buy it too.
 *
 * Pinned by deliverHere.test.ts, with several games.
 */

import { LONGEST, listingKey, type Listing, type Spot } from './market';
import { boardView, endListing, listOnBoard, myListings, type ListResult } from './marketBoard';
import { payFor, placeName } from './marketList';
import { spotHere } from './marketWay';
import { unitsWords } from './stallPanel';

/** Does the first of these ask for the second to be sent, for what that costs? (It names no listing: one that goes
 *  somewhere, or no longer does, is listed anew, and those who asked for it still wait.) */
export const isAskFor = (ask: Listing, { side, seller, good, price, place }: Listing): boolean =>
  side === 'sell' && ask.asks === seller && ask.seller !== seller && ask.good === good && ask.place.room !== place.room
  && ask.price.good === price.good && ask.price.pay === price.pay && ask.price.for === price.for;

const isSamePlace = (one: Spot, other: Spot): boolean => one.room === other.room || (one.station !== '' && one.station === other.station);

/** Of these listings, the one by which the seller has sent there what this asks for: it is on its way, or there. */
export const sentFor = (ask: Listing, listings: readonly Listing[]): Listing | undefined =>
  listings.find((one) => one.sent !== undefined && ask.asks === one.seller && one.good === ask.good && isSamePlace(one.place, ask.place));

/** What others ask the player to send them of these listings of theirs, as long as they haven't. */
export function asksFor(mine: readonly Listing[]): Array<{ ask: Listing; of: Listing }> {
  const asks = boardView()?.listings.filter((one) => one.asks !== undefined) ?? [];
  const sent = asks.length > 0 ? myListings() : [];
  return mine.flatMap((of) => asks.filter((ask) => isAskFor(ask, of) && !sentFor(ask, sent)).map((ask) => ({ ask, of })));
}

/** What the player asks the seller of this listing for, if they do. */
export const myAskFor = (listing: Listing): Listing | undefined => myListings().find((ask) => isAskFor(ask, listing));

/** Ask the seller of this listing to send so many units of it to where the player is. */
export function askFor({ seller, good, price }: Listing, units: number): ListResult {
  const here = spotHere();
  if (!here) return { ok: false, error: 'IT NEEDS A PLACE.' };
  return listOnBoard({ side: 'want', good, units, price: { ...price }, least: price.for, ...here, asks: seller }, LONGEST / DAY);
}
const DAY = 24 * 60 * 60_000;

/** They bought that good of that seller by now: they no longer ask for it. */
export function endAsks({ seller, good }: Pick<Listing, 'seller' | 'good'>): void {
  for (const ask of myListings()) if (ask.asks === seller && ask.good === good) endListing(ask.id, 'sold');
}

// ── Once a second ────────────────────────────────────────────────────────────

/** What a player hears of that. */
export type AskNews =
  /** Somebody asks them to send this of theirs, or so many do. */
  | { kind: 'asked'; ask: Listing; of: Listing }
  | { kind: 'many'; asks: number }
  /** The seller has sent what they asked for, or it is here, in this room. */
  | { kind: 'sent' | 'here'; ask: Listing; of: Listing };

export function askWords(news: AskNews): string {
  if (news.kind === 'many') return `📮 You are asked to send ${news.asks} things that you have for sale. MINE says who asks and where it goes, in MARKET on a computer desk.`;
  const { kind, ask, of } = news;
  const [what, where] = [unitsWords(ask.units, ask.good), placeName(ask.place)];
  if (kind === 'asked') return `📮 ${ask.name} asks you to send ${what} to ${where}, for ${unitsWords(payFor(ask), ask.price.good)}. You do that at what it is in, in ${of.place.roomName}.`;
  return `📮 ${of.name} has sent what you asked for: ${unitsWords(of.units, of.good)}. ${kind === 'here' ? 'It is here, and you can buy it now.' : `It is on its way to ${where}, or there already.`}`;
}

/** Which of these they heard of… */
const told = new Set<string>();
/** …and when they last heard of somebody who asks: who else does in this time is told together, as anybody may
 *  ask for as much as they like. */
let askedAt = -Infinity;
const ASKS_MS = 60_000;

/** Looked at once a second (main.ts tendBuilds): what is new of that, each thing once for as long as the game runs.
 *  `isHere`: is that for sale in this room (dealHere.ts isSoldHere)? */
export function tendAsks(isHere: (listing: Listing) => boolean, now = Date.now()): AskNews[] {
  const all = boardView(now)?.listings;
  if (!all || !all.some((one) => one.asks !== undefined)) return [];
  const mine = myListings(now);
  const isNew = (kind: string, ask: Listing): boolean => {
    const key = `${kind}:${listingKey(ask)}`;
    return !told.has(key) && !!told.add(key);
  };
  const came = mine.flatMap((ask): AskNews[] => {
    const of = ask.asks ? sentFor(ask, all) : undefined;
    const kind = of && isHere(of) ? 'here' : 'sent';
    return of && isNew(kind, ask) ? [{ kind, ask, of }] : [];
  });
  if (Math.abs(now - askedAt) < ASKS_MS) return came;
  const asked = asksFor(mine.filter(({ side, sent }) => side === 'sell' && !sent)).filter(({ ask }) => isNew('asked', ask));
  if (asked.length > 0) askedAt = now;
  return [...(asked.length > 1 ? [{ kind: 'many' as const, asks: asked.length }] : asked.map((one) => ({ kind: 'asked' as const, ...one }))), ...came];
}
