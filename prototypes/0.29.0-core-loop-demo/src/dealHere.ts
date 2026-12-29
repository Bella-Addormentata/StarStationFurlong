/**
 * 🏷️ Buying at a crate, 🛢️ or a gas can, without its owner: what is for sale here (stall.ts), the deal
 * itself, and what others paid the player here.
 *
 * The buyer's pack has it down first, what they pay and what they get at once (orePack.ts
 * exchange), and the room's records follow: right after, or on their next visit, should this one be
 * cut off in between (cratesHere.ts settleCrates). So whoever loses their link has either traded or
 * not. What they pay lies in a till here until the seller comes by for it: the crate never
 * overflows, and nobody has to be there.
 *
 * What is for sale is what the seller's signed listings for this room say (stallDoc.ts), less what
 * was sold since. Every game that has the board open hangs up here what it has heard of them, so
 * also that one is over. The seller's own game writes on the board what is left of a listing, once
 * it has seen here that some was sold.
 *
 * Two who lost touch with each other may buy the same units. Both paid for theirs, and what the
 * crate owes then is made up for by what the seller puts in next, as ever (crates.ts).
 *
 * Pinned by dealHere.test.ts, and with several games by dealRandom.test.ts.
 */

import { cargo } from './arms';
import type { Cargo } from './cargo';
import { isCan, isCrate, isTill, tillIdOf } from './crates';
import type { Crate, CrateLabel } from './crates';
import { atOnce, countBy, crateCountOf, crateOf, crates, cratesVisit } from './cratesDoc';
import { inTurn, takeAll } from './cratesHere';
import { roomStateHere } from './croupier';
import { getIdentityPub } from './keypair';
import { GOODS, asListing, costOf, entryKey, isOpen, listingKey, type GoodKind, type Listing, type Signed } from './market';
import { endAsks } from './marketAsks';
import { boardView, endListing, entriesBy, myEntries, myListings, onBoardChange, relistLeft, tellSale, toldOf, wantBoard } from './marketBoard';
import type { Deal } from './marketSales';
import { buildRoomId } from './moduleBuildDoc';
import { lessOre, moreOre, noOre, oreTotal } from './ore';
import { exchange, inArms, packRoom, readPack, type Leg } from './orePack';
import { bayWith } from './racksHere';
import { cargoOf, intoThese, isFor, isStock, keptIn, leftOf, mostOf, outOfThese, roomIn, soldSince, tooMuch, type KeptIn, type Purse } from './stall';
import { dropSold, dropSoldBefore, hang, hangsHere, lastOfEach, noteSold, soldHere, tell as tellStall } from './stallDoc';
import { alongIn, alongOut, noteAtRack, noteGiven } from './warehouseHere';

// ── What is for sale here ────────────────────────────────────────────────────

/** Something that is for sale at the crates and gas cans here. */
export interface Offer {
  listing: Listing;
  /** Units that are still for sale… */
  left: number;
  /** …and that are in the seller's crates here, or cans. */
  there: number;
}

/** The crates here that a player sells this good out of, 🛢️ or the gas cans. */
const stockOf = (key: string, kind: GoodKind): Crate[] => crates().filter((crate) => crate.label.by.key === key && isFor(crate.id, kind) && isStock(crate));
/** How much of it there is in those. */
export const unitsHere = (key: string, kind: GoodKind): number => stockOf(key, kind).reduce((sum, { ore }) => sum + (ore[kind] ?? 0), 0);

/** …what this listing is sold out of: all of them, in the room that it names, 📮 or the one that was sent, once
 *  that has come to where it was sent. */
function outOf({ seller, good, sent, place }: Source): Crate[] {
  if (sent) return stockOf(seller, good).filter(({ label: { to } }) => to?.at === sent);
  return place.room === buildRoomId() ? stockOf(seller, good) : [];
}
/** What of a listing says where it is sold. */
type Source = Pick<Listing, 'seller' | 'good' | 'sent'> & { place: Pick<Listing['place'], 'room'> };

/** Is this for sale in this room? */
export const isSoldHere = (listing: Source): boolean => (listing.sent ? outOf(listing).length > 0 : listing.place.room === buildRoomId());
/** How much there is of it here in what it is sold out of. */
export const thereIs = (listing: Source): number => outOf(listing).reduce((sum, { ore }) => sum + (ore[listing.good] ?? 0), 0);

/** Units of this one that were ever sold here. */
export const soldEver = (listing: Pick<Listing, 'seller' | 'id'>): number => countBy(tillIdOf(buildRoomId(), listing), () => true).tally ?? 0;

/** The last word on what these players have listed, as far as anybody here knows. */
const lastHere = (sellers: ReadonlySet<string>): Signed[] => [...lastOfEach(hangsHere(sellers)).values()];

function offerOf(entry: Signed, now: number): Offer | null {
  const listing = isOpen(entry) && entry.until > now ? asListing(entry) : null;
  if (!listing || listing.side !== 'sell' || tooMuch(listing) || !isSoldHere(listing)) return null;
  return { listing, left: leftOf(listing, soldEver(listing)), there: thereIs(listing) };
}

/** What is for sale of whoever's crate this is, or can, of what is in it: what they listed last comes last. */
export function offersAt(crate: Pick<Crate, 'id' | 'label' | 'ore' | 'stands'>, now = Date.now()): Offer[] {
  if (!isStock(crate)) return [];
  const isOutOf = (listing: Listing): boolean => !listing.sent || outOf(listing).some(({ id }) => id === crate.id);
  return lastHere(new Set([crate.label.by.key])).map((entry) => offerOf(entry, now))
    .filter((offer) => offer !== null)
    .filter(({ left, listing }) => left > 0 && isFor(crate.id, listing.good) && (crate.ore[listing.good] ?? 0) > 0 && isOutOf(listing))
    .sort((one, other) => one.listing.from - other.listing.from);
}

/** How many units of what is listed there are left to buy here, if anybody here knows. */
export function leftHere({ seller, id }: Pick<Listing, 'seller' | 'id'>, now = Date.now()): number | null {
  const last = lastHere(new Set([seller])).find((entry) => entry.id === id);
  return last ? (isOpen(last) ? offerOf(last, now)?.left ?? null : 0) : null;
}

// ── Buying ───────────────────────────────────────────────────────────────────

/** The player's own crates that building materials can go into as they buy them, or come out of, 🛢️ or
 *  their gas cans for what goes into tanks: such as they would sell out of. (Not in a rack: the room may
 *  ask for a share of what goes into those, warehouseHere.ts.) */
const ownFor = (kind: GoodKind): Crate[] => stockOf(getIdentityPub(), kind).filter(({ id }) => !bayWith(id));
const roomInOwn = (kind: GoodKind): number => ownFor(kind).reduce((sum, one) => sum + roomIn(one, kind), 0);

/** What the player has to pay with for this, and what they have room for. `ship`: units that the ship
 *  around it can still carry. (What goes into a pack is not aboard it any more, and what comes out of
 *  one is. What goes from one crate into another was aboard before.) */
function purseFor({ good, price }: Listing, ship: number): Purse {
  const [pack, gets, pays] = [readPack(), keptIn(good), keptIn(price.good)];
  const free = gets === 'pack' ? 0 : roomInOwn(good);
  return {
    has: pays === 'pack' ? (pack as Cargo)[price.good] ?? 0 : ownFor(price.good).reduce((sum, { ore }) => sum + (ore[price.good] ?? 0), 0),
    fits(units, paid) {
      const [toShip, toPack] = [pays === 'pack' ? paid : 0, gets === 'pack' ? units : 0];
      // (What they pay out of a crate leaves room for what they get. A gas can takes something else only once it is empty.)
      return toShip - toPack <= ship && toPack - toShip <= packRoom(pack) && (gets === 'pack' || units <= free + (gets === 'crate' && pays === 'crate' ? paid : 0));
    },
  };
}

/** How many units of it the player can buy now, at the most. */
export const canBuy = (offer: Offer, ship: number): number => (offer.listing.seller === getIdentityPub() ? 0 : mostOf(offer.listing, offer.left, offer.there, purseFor(offer.listing, ship)));

/** Of what they would need one here, or another one, to have room for the least of it that they can buy: a crate
 *  of their own, 🛢️ or a gas can; null for neither. */
export function needsOwn({ listing: { good, least } }: Offer): Exclude<KeptIn, 'pack'> | null {
  const kept = keptIn(good);
  return kept !== 'pack' && roomInOwn(good) < least ? kept : null;
}

/** What they pressed: which revision of which listing, how many units of what, and what they were told
 *  that these cost. */
export interface Wants {
  id: string;
  rev: number;
  units: number;
  good: string;
  cost: number;
  against: string;
}

export type Bought = { got: Cargo; paid: Cargo } | 'gone' | 'coming' | 'unsaved';

/** Buy so much of what is for sale at this crate, or can, for what it says there: all of that or nothing.
 *  'gone': somebody else was first, or the seller has changed it, or it is too much for the player. `still`:
 *  are they at the crate even as their turn comes? */
export async function buyAt(crateId: string, { id, rev, units, ...told }: Wants, ship: () => number, still = (): boolean => true, now = Date.now()): Promise<Bought> {
  return inTurn((): Bought => {
    if (!still()) return 'gone';
    tendStall(now);
    const crate = crateOf(crateId);
    const offer = crate && offersAt(crate, now).find(({ listing }) => listing.id === id && listing.rev === rev);
    const cost = offer ? costOf(offer.listing, units) : null;
    if (!crate || !offer || cost === null || units > canBuy(offer, ship())) return 'gone';
    if (told.cost !== cost || told.good !== offer.listing.good || told.against !== offer.listing.price.good) return 'gone';
    const legs = legsOf(crate, offer.listing, units, cost);
    if (!legs) return 'gone';
    const done = exchange(legs, buildRoomId());
    if (!done) return 'unsaved';
    endAsks(offer.listing);
    atOnce(() => {
      for (const { id: from, way, what } of legs) {
        const bay = way === 'out' ? bayWith(from) : null;
        if (bay) noteAtRack(bay, { did: 'out', crate: from, what });
      }
      noteGiven(done.pack, done.all);
      noteSold(offer.listing, { good: offer.listing.good, units, against: offer.listing.price.good, cost, at: now });
    });
    return { got: cargoOf(offer.listing.good, units), paid: cargoOf(offer.listing.price.good, cost) };
  });
}

type Move = Pick<Leg, 'id' | 'label' | 'way' | 'what' | 'along'>;

/** All that moves then: the goods out of the seller's crates, this one first, and what is paid into
 *  the till, where they are counted. What never is in a pack comes out of the player's own crates, 🛢️ or
 *  cans, or goes into them. */
function legsOf(crate: Crate, listing: Listing, units: number, cost: number): Leg[] | null {
  const { good, price, seller, name, id, from } = listing;
  const theirs = [crate, ...outOf(listing).filter((other) => other.id !== crate.id)];
  const goods = outOfThese(theirs, good, units);
  const pays = keptIn(price.good) === 'pack' ? [] : outOfThese(ownFor(price.good), price.good, cost);
  if (!goods || !pays) return null;
  // (There is room for the goods where the pay came out.)
  const after = ownFor(good).map((one) => ({ ...one, ore: lessOre(one.ore, cargoOf(price.good, pays.find(({ of }) => of.id === one.id)?.units ?? 0)) }));
  const puts = keptIn(good) === 'pack' ? [] : intoThese(after, good, units);
  if (!puts) return null;
  const till: { id: string; label: CrateLabel } = { id: tillIdOf(buildRoomId(), { seller, id }), label: { by: { key: seller, name }, at: from, opens: [] } };
  const out = (kind: GoodKind) => ({ of, units: n }: { of: Crate; units: number }): Move => ({ ...of, way: 'out', what: cargoOf(kind, n), ...(!isCan(of.id) && { along: alongOut(of.id, cargoOf(kind, n)) }) });
  const moves: Move[] = [
    ...goods.map(out(good)), ...pays.map(out(price.good)),
    ...puts.map((put): Move => putIn(put, good)),
    { ...till, way: 'in', what: cargoOf(price.good, cost), along: { settles: units } },
  ];
  return moves.map(({ id: of, label, way, what, along }) => ({ id: of, label, way, what, along, known: (pack) => crateCountOf(of, pack) }));
}

const putIn = ({ of, units }: { of: Crate; units: number }, kind: GoodKind): Move =>
  ({ ...of, way: 'in', what: cargoOf(kind, units), ...(!isCan(of.id) && { along: alongIn(of, cargoOf(kind, units), null) }) });

// ── What others paid the player here ─────────────────────────────────────────

/** The tills with something in them for the player. */
const tillsHere = (): Crate[] => crates().filter(({ id, label, ore }) => isTill(id) && label.by.key === getIdentityPub() && oreTotal(ore) > 0);

/** All that waits in there. */
export const paidHere = (): Cargo => tillsHere().reduce<Cargo>((sum, { ore }) => moreOre(sum, ore), noOre());

/** What the player took out of their tills: into the pack, or into crates and gas cans, and what is still in
 *  there. */
export interface Fetched {
  took: Cargo;
  rest: Cargo;
}

/** Take out what waits for them: ore and ice into the pack, as much as fits, building materials into their own
 *  crates here, 🛢️ and what goes into tanks into their gas cans. */
export async function fetchPaid(): Promise<Fetched | 'coming' | 'unsaved'> {
  let took: Cargo = noOre();
  for (const { id } of tillsHere()) {
    const out = await takeAll(id, () => true);
    if (typeof out === 'string') return out;
    const others = await inTurn(() => othersOutOf(id));
    if (typeof others === 'string') return others;
    took = [out.took, others].reduce<Cargo>((sum, one) => moreOre(sum, one), took);
  }
  return { took, rest: paidHere() };
}

function othersOutOf(id: string): Cargo | 'unsaved' {
  let took: Cargo = noOre();
  const till = crateOf(id);
  for (const { kind } of GOODS) {
    const some = keptIn(kind) === 'pack' ? 0 : Math.min(till?.ore[kind] ?? 0, roomInOwn(kind));
    const puts = some > 0 ? intoThese(ownFor(kind), kind, some) : null;
    if (!puts) continue;
    const legs: Leg[] = [
      { id, label: till!.label, way: 'out', what: cargoOf(kind, some), known: (pack) => crateCountOf(id, pack) },
      ...puts.map((put): Leg => ({ ...putIn(put, kind), known: (pack) => crateCountOf(put.of.id, pack) })),
    ];
    const done = exchange(legs, buildRoomId());
    if (!done) return 'unsaved';
    atOnce(() => noteGiven(done.pack, done.all));
    took = moreOre(took, cargoOf(kind, some));
  }
  return took;
}

// ── Once a second ────────────────────────────────────────────────────────────

/** The board has changed since this was looked at… */
let isNews = true;
onBoardChange(() => { isNews = true; });
/** …which is at least this often, and whenever other crates stand here, or 📮 one has come to where it was sent. */
const AGAIN_MS = 15_000;
let lookedAt = { visit: -1, at: -Infinity, stands: '' };
const standsHere = (): string => crates().filter(({ id, stands }) => stands && (isCrate(id) || isCan(id))).map(({ id, label }) => (label.came ? `${id}+` : id)).join();
/** How many of those that hang here have not seen their last day. */
let inTime = 0;
/** One that has hangs here for so long yet: nobody can buy it any more, but the clock of whoever comes in
 *  may be wrong by days, and others would miss it. */
const HANGS_ON_MS = 30 * 24 * 60 * 60_000;

/** Hang up here what is new of the listings for this room, and take down what is over; and have what is
 *  left of the player's own on the board, once some of it was sold here. */
export function tendStall(now = Date.now()): void {
  if (!roomStateHere() || buildRoomId() === '') return;
  const stands = standsHere();
  if (isNews || lookedAt.visit !== cratesVisit() || lookedAt.stands !== stands || Math.abs(now - lookedAt.at) > AGAIN_MS) {
    isNews = false;
    lookedAt = { visit: cratesVisit(), at: now, stands };
    hangUp(now);
  }
  settleSold(now);
  endSent(now);
  tellSold(now);
}

/** 📮 The player's own that have come to where they were sent, and stood here a moment ago. */
let came: Array<{ id: string; sent: number }> = [];

/** 📮 The player picks up something of theirs that had come to where it was for sale: nobody can tell any more
 *  that it was sent there, and with that its price is over. */
function endSent(now: number): void {
  const held = cargo(inArms())?.id;
  const taken = came.find(({ id }) => id === held);
  if (taken) for (const { id, sent } of myListings(now)) if (sent === taken.sent) endListing(id, 'back');
  came = crates().flatMap(({ id, label: { by, to, came: who }, stands }) => (stands && to && who && by.key === getIdentityPub() ? [{ id, sent: to.at }] : []));
}

/** The board hears what it went for from the seller's game, whenever that is here. (Of a few at a time: to
 *  sign one takes a moment. What is dated ahead was bought now.) */
function tellSold(now: number): void {
  const sold = soldHere(getIdentityPub());
  if (sold.length === 0) return;
  wantBoard(now);
  const done: string[] = [];
  for (const { key, id, no, deal } of sold.slice(0, TOLD_AT_ONCE)) {
    const told = deal && toldOf(id, deal.against);
    if (deal && !told) continue; // (The board isn't open yet.)
    if (deal && isSale(id, deal, told!)) tellSale(id, no, { ...deal, at: Math.min(deal.at, now) });
    done.push(key);
  }
  dropSold(done);
}

const TOLD_AT_ONCE = 20;

/** Is that a sale of theirs? Anybody can write into the room, and what is told has the player's own
 *  signature: so it can't be more in all than their till says, and is of the goods that they listed. */
function isSale(id: string, { good, units, against, cost }: Deal, told: { units: number; cost: number }): boolean {
  const till = countBy(tillIdOf(buildRoomId(), { seller: getIdentityPub(), id }), () => true);
  const listing = lastHere(new Set([getIdentityPub()])).map(asListing).find((one) => one?.id === id);
  return told.units + units <= (till.tally ?? 0) && told.cost + cost <= (till.in[against] ?? 0) && (!listing || listing.good === good);
}

function hangUp(now: number): void {
  const isForHere = (entry: Signed): boolean => {
    const listing = isOpen(entry) && entry.until > now ? asListing(entry) : null;
    return !!listing && isSoldHere(listing);
  };
  // Whoever has a crate here may have something for sale here, or has sold it.
  const sellers = new Set(crates().filter(({ id, stands }) => (isCrate(id) || isCan(id) || isTill(id)) && stands).map(({ label }) => label.by.key));
  const here = hangsHere(sellers);
  const known = new Set(here.map(listingKey));
  const heard = [...(sellers.has(getIdentityPub()) ? myEntries() : []), ...entriesBy(sellers)];
  // The last word on each of all, and of those what is for here. (Whatever it says, where one hangs already.)
  // (Two of a seller's computers may have signed the same revision: then it goes by the board.)
  const last = new Map([...lastOfEach([...heard, ...here])].filter(([key, entry]) => known.has(key) || isForHere(entry)));
  const isLate = (entry: Signed, by = 0): boolean => entry.until + by <= now;
  hang([...last.values()], here.filter((entry) => entryKey(last.get(listingKey(entry))!) !== entryKey(entry) || isLate(entry, HANGS_ON_MS)));
  // (By a clock that others agree with: nobody puts those back.)
  if (boardView()?.rightClock) dropSoldBefore(now - HANGS_ON_MS);
  const had = inTime;
  inTime = here.filter((entry) => !isLate(entry)).length;
  if (inTime < had) tellStall();
}

function settleSold(now: number): void {
  const me = getIdentityPub();
  if (!crates().some(({ id, label }) => isTill(id) && label.by.key === me)) return;
  for (const entry of lastHere(new Set([me]))) {
    // (📮 Whether or not what was sent here is still here.)
    const listing = isOpen(entry) && entry.until > now ? asListing(entry) : null;
    const ever = listing?.side === 'sell' ? soldEver(listing) : 0;
    if (!listing || soldSince(listing, ever) === 0) continue;
    const left = leftOf(listing, ever);
    if (left === 0) endListing(listing.id, 'sold', listing.rev);
    else relistLeft(listing, left, ever);
  }
}

/** On which visit the player heard of what was paid, and how much that had been by then. */
let told = { visit: -1, paid: 0 };

/** Looked at once a second (main.ts tendBuilds): what waits for them here of what others paid, once a
 *  visit, and whenever more comes in. */
export function tendPaid(): Cargo | null {
  if (!roomStateHere()) return null;
  if (told.visit !== cratesVisit()) told = { visit: cratesVisit(), paid: 0 };
  const [waits, tills] = [paidHere(), crates().filter(({ id, label }) => isTill(id) && label.by.key === getIdentityPub())];
  const paid = tills.reduce((sum, { id }) => sum + oreTotal(countBy(id, () => true).in), 0);
  const isMore = paid > told.paid;
  told.paid = paid;
  return isMore && oreTotal(waits) > 0 ? waits : null;
}
