/**
 * 📮 Something that is for sale is sent somewhere, and its price goes along (step 4 of the market).
 *
 * A crate that goes somewhere is not for sale on the way (stall.ts isStock). So whoever sends one of theirs
 * takes what is in it off their listings for this room, and lists it where it goes: out of this one crate,
 * once that has arrived (market.ts `sent`). As ever, that listing is good by their signature alone: whoever
 * brings the crate can change nothing about it, and the seller doesn't have to be there. What others pay
 * waits for them where they bought it.
 *
 * It may go to somebody who asked for it (marketAsks.ts), or to any stop of a ferry. Should its owner no
 * longer send it, it is for sale where it stands.
 *
 * 🛢️ The same goes for a gas can. Pinned by deliverHere.test.ts.
 */

import type { Crate, Place } from './crates';
import { crateOf } from './cratesDoc';
import { isMine, sendTo } from './cratesHere';
import { isSoldHere, soldEver } from './dealHere';
import { goesTo } from './freight';
import { LONGEST, termsIn, type Listing, type Terms } from './market';
import { asksFor } from './marketAsks';
import { endListing, listOnBoard, myListings, relistLeft } from './marketBoard';
import { sendingTo, spotAt, spotHere } from './marketWay';
import { isFor, isStock, leftOf, tooMuch } from './stall';

/** Somebody who asks for something that is in a crate of the player's here, and where that would go. */
export interface Asked {
  ask: Listing;
  of: Listing;
  place: Place;
}

/** What the player sells here of what is in this one of theirs: as they listed it last, which the room may not have
 *  heard of yet. */
const soldOf = (crate: Crate, now?: number): Listing[] => (isMine(crate) && isStock(crate)
  ? myListings(now).filter((one) => one.side === 'sell' && !one.sent && isSoldHere(one) && isFor(crate.id, one.good) && (crate.ore[one.good] ?? 0) > 0 && !tooMuch(one)) : []);

/** Those who do, the first to ask first. */
export const askedAt = (crate: Crate): Asked[] =>
  asksFor(soldOf(crate)).map((one) => ({ ...one, place: sendingTo(one.ask) })).sort((one, other) => one.ask.from - other.ask.from);

/** What the player has listed of what is in this one, for where it goes. */
export const goesFor = ({ label: { to } }: Pick<Crate, 'label'>): Listing[] => (to ? myListings().filter(({ sent }) => sent === to.at) : []);

const DAY = 24 * 60 * 60_000;

/** Send the player's own crate there, with what it is for sale for, or, with null, no longer. Why that price
 *  doesn't go along, if so, or ''. */
export function sendWithPrice(id: string, place: Place | null, now = Date.now()): string {
  const crate = crateOf(id);
  if (!crate || !isMine(crate)) return '';
  // (One that is on its way is for sale nowhere but there.)
  const [bound, asked] = [goesFor(crate), askedAt(crate).find((one) => one.place.room === place?.room)?.ask];
  const sells = (bound.length > 0 ? bound : soldOf(crate, now)).map((listing) => ({ listing, left: leftOf(listing, soldEver(listing)) }));
  const went = goesTo(crate.label)?.room;
  sendTo(id, place, now);
  const { label } = crateOf(id)!;
  if (goesTo(label)?.room === went) return '';
  const spot = place ? at(place, asked) : spotHere();
  let why = '';
  for (const { listing, left } of sells) {
    const { price, least, good } = listing;
    const units = Math.floor(Math.min(left, crate.ore[good] ?? 0) / price.for) * price.for;
    if (listing.sent) endListing(listing.id, 'back');
    else if (units > 0) lessOf(listing, units);
    if (units < 1 || !spot) continue;
    const { sent: _, ...terms } = termsIn(listing);
    const listed = listOnBoard({ ...terms, units, least: Math.min(least, units), ...spot, ...(place && { sent: label.to!.at }) }, LONGEST / DAY);
    if (!listed.ok) why = listed.error;
  }
  return why;
}

/** Where it goes, as a listing says it: 📮 for who asked, the station by the name that their game has for it. */
function at(place: Place, asked: Listing | undefined): Pick<Terms, 'region' | 'place'> {
  const spot = spotAt(place);
  if (!asked) return spot;
  const { station, roomName } = asked.place;
  return { region: asked.region, place: { ...spot.place, station: station || spot.place.station, roomName: spot.place.roomName || (asked.place.room === place.room ? roomName : '') } };
}

/** So many units fewer are for sale of this one here; or it is over, if that was all that goes at a time. */
function lessOf(listing: Listing, units: number): void {
  const ever = soldEver(listing);
  const rest = leftOf(listing, ever) - units;
  if (rest >= listing.least) relistLeft(listing, rest, ever);
  else endListing(listing.id, 'back');
}
