/**
 * 🏷️ The market: what one listing on its board says, and what every game makes of the entries
 * that are on it (Dorkmo's go of 2026-12-28, step 1 of the plan).
 *
 * A listing is a note its seller signed: what they offer or look for, what they ask for it, from
 * how much on, where it is, and until when. It only tells of a trade. That is made at the crate
 * itself, so a false one can waste somebody's way, and nothing else.
 *
 * All the players' computers keep the one board together (marketBoard.ts), so it has to come out
 * the same for each of them, in whatever order they hear of things:
 *
 *  - An entry is never changed. Whoever changes a listing signs its next revision, and the last
 *    one counts. One that ends it ends it for good, whatever other revisions say: a computer of
 *    the seller's that had not heard of that can't bring it back.
 *  - Which entries go is worked out here (`prune`), from the entries alone: one that was replaced,
 *    more than a seller's share, more than the board has room for, and what was over a day ago.
 *    What a game hasn't heard of yet hardly makes it clear one that the others would keep.
 *  - Going by the time, a game clears nothing unless what two other players signed shows that its
 *    clock is right: the one with a wrong clock would clear it for everybody.
 *  - Later versions of the game may list what this one can't read. It goes by the few things that
 *    are the same in all of them (Entry), passes the rest on, and doesn't show it.
 *
 * All stations share one board for now (Dorkmo, 2026-12-28: "In the future we may have some
 * fragmentation between distantly located stations, but for now we can have a shared board").
 * Each listing says its `region`, the planet, so that there can be one board for each some day.
 *
 * Pure: no DOM, no docs, no network. Pinned by market.test.ts, and with several games by
 * marketRandom.test.ts.
 */

import { CARGO, type ListedCargo } from './cargo';
import { canonicalJson } from './chatSign';
import { FLUIDS, type Fluid } from './gasCan';
import { peerName } from './peerName';

// ── The goods and their short codes ──────────────────────────────────────────

/** What can be traded, by the name it is counted by: ore, ice and building materials (cargo.ts), and
 *  what goes into tanks and cans (gasCan.ts). (🧵 But no yarn: there are thousands of kinds of that. It goes from hand to hand.) */
export type GoodKind = ListedCargo | Fluid;

/** What each is called in short, the same on every screen: the gases as their tanks have it, the
 *  others as short as they can still be read. (No company may have one of these.) */
const CODES: Record<GoodKind, string> = {
  iron: 'FE-ORE', silica: 'SIO2', copper: 'CU-ORE', anorthite: 'ANOR', ice: 'ICE', dryice: 'CO2-ICE', cotton: 'COTTON',
  cobalt: 'CO-ORE', gold: 'AU-ORE', willemite: 'WILLEM',
  beam: 'BEAM', plate: 'PLATE', insulation: 'INSUL', pipe: 'PIPE',
  motor: 'E-MOTOR', board: 'C-BOARD',
  block: 'M-BLOCK', nozzle: 'NOZZLE', bell: 'E-BELL', cylinder: 'GAS-CYL', valve: 'VALVES', ring: 'N-RING',
  panel: 'F-PANEL', squaretube: 'SQ-TUBE', roundtube: 'RD-TUBE', hose: 'F-HOSE',
  hydrogen: 'H2', oxygen: 'O2', water: 'H2O', carbondioxide: 'CO2',
};

export interface Good {
  kind: GoodKind;
  code: string;
  name: string;
  css: string;
}

const good = (kind: GoodKind, name: string, css: string): Good => ({ kind, code: CODES[kind], name, css });

export const GOODS: readonly Good[] = [
  ...CARGO.map(({ kind, many, css }) => good(kind, many, css)),
  ...FLUIDS.map(({ kind, name, css }) => good(kind, name, css)),
];

export const goodOf = (kind: unknown): Good | undefined => GOODS.find((one) => one.kind === kind);

// ── A listing ────────────────────────────────────────────────────────────────

const DAY = 24 * 60 * 60_000;
/** Open listings one player may have at a time. */
export const MOST_OPEN = 20;
/** How long one stands at most, without being signed again. */
export const LONGEST = 7 * DAY;
/** Units in one listing, and asked for it, at most. */
export const MOST_UNITS = 1_000_000;
/** As long as a player's name may be here, and a station's or a room's. (In characters: some of them
 *  count twice in a text's length.) */
const MAX_NAME = 32;
const MAX_PLACE = 64;
const MAX_ID = 200;

/** What is asked: `pay` units of a good `for` so many of what is listed. */
export interface Price {
  good: GoodKind;
  pay: number;
  for: number;
}

/** Where it is, or where to bring it: the room, and the station by its welcome room (its id is
 *  another one in every game). Names and ids only, never a pass. */
export interface Spot {
  room: string;
  roomName: string;
  station: string;
  stationName: string;
}

/** What the seller decides. */
export interface Terms {
  /** They offer it, or look for it. */
  side: 'sell' | 'want';
  good: GoodKind;
  units: number;
  price: Price;
  /** The least of it that anybody can take: all the units, unless the seller lets it go in parts. */
  least: number;
  region: string;
  place: Spot;
  /** 📮 For something that is sent there (deliverHere.ts): it is sold out of the one crate, or gas can, that was
   *  sent there at that time, by the seller's clock (crates.ts CrateLabel `to`), and only once that has arrived.
   *  (What a crate is called changes from room to room.) */
  sent?: number;
  /** 📮 For something that is wanted: they ask this player, who sells that somewhere else, to send it to them
   *  (an identity key, as `seller` is; marketAsks.ts). */
  asks?: string;
}

/** Where something is, or goes. */
export type Where = Pick<Terms, 'region' | 'place'>;

export interface Listing extends Terms {
  seller: string;
  /** What the seller was called. */
  name: string;
  id: string;
  rev: number;
  from: number;
  until: number;
  /** Units that were sold of it before this revision, as far as its seller had heard: any more than
   *  that come off `units` (stall.ts). (An entry says so only where there were any.) */
  sold: number;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** `pay` units of this good for each `each` of what is listed, in the smallest whole numbers that
 *  say so. */
export function priceOf(good: GoodKind, pay: number, each: number): Price {
  const by = gcd(pay, each);
  return { good, pay: pay / by, for: each / by };
}

/** What somebody pays who takes this many of the listed units; null where they can't take just
 *  those: they come in whole lots, as nobody can pay half a unit. */
export function costOf({ price, units, least }: Pick<Terms, 'price' | 'units' | 'least'>, take: number): number | null {
  return Number.isSafeInteger(take) && take >= least && take <= units && take % price.for === 0 ? (take / price.for) * price.pay : null;
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= MOST_UNITS;
const isText = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most;
/** An object with these fields and no others: any more may mean that it isn't what it looks like. */
export const hasJust = (value: unknown, fields: readonly string[]): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === fields.length && fields.every((field) => field in value);

/** What is wrong with these terms, for whoever sets them, or null. Every reader goes by the same. */
export function termsProblem(terms: unknown): string | null {
  const { sent, asks, ...all } = Object(terms) as Record<string, unknown>;
  if (!hasJust(all, TERMS)) return 'THAT CANNOT BE LISTED.';
  const { side, good, units, price, least, region, place } = all;
  if (side !== 'sell' && side !== 'want') return 'THAT CANNOT BE LISTED.';
  if (sent !== undefined && !(side === 'sell' && Number.isSafeInteger(sent) && (sent as number) >= 1)) return 'THAT CANNOT BE LISTED.';
  if (asks !== undefined && !(side === 'want' && typeof asks === 'string' && KEY.test(asks))) return 'THAT CANNOT BE LISTED.';
  if (!hasJust(price, ['good', 'pay', 'for']) || !goodOf(good) || !goodOf(price.good)) return 'PICK WHAT TO TRADE FOR WHAT.';
  if (good === price.good) return 'ASK FOR SOMETHING ELSE THAN YOU GIVE.';
  if (![units, price.pay, price.for, least].every(isCount)) return `WHOLE UNITS ONLY, UP TO ${MOST_UNITS.toLocaleString('en-US')}.`;
  const [most, pay, lot, from] = [units, price.pay, price.for, least] as number[];
  if (gcd(pay, lot) !== 1) return 'THAT CANNOT BE LISTED.';
  if (most % lot !== 0 || from % lot !== 0) return `AT THAT PRICE IT GOES IN LOTS OF ${lot}.`;
  if (from > most) return 'THE LEAST CANNOT BE MORE THAN ALL OF IT.';
  if ((most / lot) * pay > MOST_UNITS) return 'THAT IS TOO MUCH FOR ONE LISTING.';
  return saysWhere({ region, place }) ? null : 'IT NEEDS A PLACE.';
}
/** Is that a place, as an entry says it? */
export function saysWhere(at: { region: unknown; place: unknown }): at is Where {
  const { region, place } = at;
  return isText(region, MAX_PLACE) && region !== '' && hasJust(place, ['room', 'roomName', 'station', 'stationName']) && place.room !== ''
    && [place.room, place.station].every((id) => isText(id, MAX_ID)) && [place.roomName, place.stationName].every((name) => isText(name, 2 * MAX_PLACE));
}
const TERMS = ['side', 'good', 'units', 'price', 'least', 'region', 'place'] as const;

/** A place in an entry about something else than goods (marketJobs.ts, marketHomes.ts), or null for none. */
export const asWhere = (value: unknown): Where | null => (hasJust(value, ['region', 'place']) && saysWhere(value as { region: unknown; place: unknown })
  ? { region: value.region as string, place: named(value.place as Spot) } : null);
export const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;

// ── An entry on the board ────────────────────────────────────────────────────

/** An entry's size, as JSON, at most: a listing takes some 500 characters, and a later one may have
 *  a Chia offer in it, of 1,300 as a rule. */
export const ENTRY_MAX = 4_000;

/** What every version of the game reads of an entry, whatever else it says. */
export interface Entry {
  /** The seller's identity key, and which of their listings it is. */
  seller: string;
  id: string;
  /** Which revision of it. */
  rev: number;
  /** Signed then, by the seller's clock, and good until then. */
  from: number;
  until: number;
  /** 'open', or how it ended: any other word ends it for good. */
  state: string;
  sig: string;
}

/** Which entry something is by. */
export type Head = Pick<Entry, 'id' | 'rev' | 'from' | 'until'>;
export const headOf = ({ id, rev, from, until }: Entry): Head => ({ id, rev, from, until });

/** An entry with all that is in it. */
export type Signed = Entry & Readonly<Record<string, unknown>>;

const KEY = /^[A-Za-z0-9_-]{43}$/;
const ID = /^[A-Za-z0-9_-]{12}$/;

/** A name for a new listing, that no other of its seller's has. */
export function newListingId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

export const isOpen = ({ state }: Pick<Entry, 'state'>): boolean => state === 'open';
/** What an entry is about: a listing, or 📋 something that is to be brought somewhere, or what became of that
 *  (marketJobs.ts), or 🏠 a module that a company sells (marketHomes.ts), or 📜 shares of one (marketShares.ts), or
 *  🚕 a ride that somebody asks for, or offers (marketRides.ts). */
export const aboutOf = (entry: Signed): 'listing' | (typeof KINDS)[number] => KINDS.find((kind) => kind in entry) ?? 'listing';
const KINDS = ['job', 'brings', 'home', 'shares', 'ride', 'lift'] as const;
export const listingKey = ({ seller, id }: Pick<Entry, 'seller' | 'id'>): string => `${seller}:${id}`;
/** Where an entry is filed: each revision has a place of its own, and so has the end, which would
 *  be lost otherwise where another computer of the seller's made the same revision open. */
export const entryKey = (entry: Pick<Entry, 'seller' | 'id' | 'rev' | 'state'>): string => `${listingKey(entry)}:${isOpen(entry) ? entry.rev : 'over'}`;

/** What is filed under `key`, if it is an entry at all. Its signature is still to be checked.
 *  (Only the text that is signed counts, for the checks here too. A document can carry more than
 *  that has, such as a field that is undefined, by which somebody else could spoil an entry whose
 *  signature still holds.) */
export function asEntry(key: string, raw: unknown): Signed | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  let entry: Record<string, unknown>;
  try {
    const text = canonicalJson(raw);
    if (text.length > ENTRY_MAX) return null;
    entry = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const { seller, id, rev, from, until, state, sig } = entry;
  if (!isText(seller, 43) || !KEY.test(seller) || !isText(id, 12) || !ID.test(id)) return null;
  if (![rev, from, until].every((n) => Number.isSafeInteger(n) && (n as number) >= 1)) return null;
  if ((until as number) <= (from as number) || (until as number) > (from as number) + LONGEST) return null;
  if (!isText(state, 12) || !isText(sig, 100)) return null;
  return key === entryKey(entry as Signed) ? (entry as Signed) : null;
}

/** What an entry's signature covers: all that is in it. */
export function entryBytes(entry: object): Uint8Array {
  const { sig: _, ...rest } = entry as Record<string, unknown>;
  return new TextEncoder().encode(canonicalJson(['ssf-market-entry:v1', rest]));
}

export type Signer = (bytes: Uint8Array) => string;

export const signed = (entry: Omit<Entry, 'sig'> & Record<string, unknown>, sign: Signer): Signed => ({ ...entry, sig: sign(entryBytes(entry)) });

/** The names of a place, as short lines. */
export const named = (place: Spot): Spot => ({
  ...place, roomName: peerName(place.roomName, MAX_PLACE, 'a room'), stationName: peerName(place.stationName, MAX_PLACE, 'a station'),
});
export const playerName = (name: string): string => peerName(name, MAX_NAME, 'Clone');
/** Is that text, no longer than a player's name can be? */
export const isName = (value: unknown): value is string => isText(value, 2 * MAX_NAME);

/** The entry that lists this. */
export function listingEntry(head: Pick<Entry, 'seller' | 'id' | 'rev' | 'from' | 'until'> & { sold?: number }, name: string, terms: Terms, sign: Signer): Signed {
  const { seller, id, rev, from, until, sold = 0 } = head;
  return signed({ v: 1, seller, id, rev, from, until, ...(sold > 0 && { sold }), state: 'open', name: playerName(name), ...terms, place: named(terms.place) }, sign);
}

/** The entry that ends a listing for good. It stands as long as an entry can, and so for longer than
 *  anything that was signed before it. */
export function endingEntry({ seller, id, rev }: Entry, how: 'sold' | 'back', now: number, sign: Signer): Signed {
  return signed({ v: 1, seller, id, rev: rev + 1, from: now, until: now + LONGEST, state: how }, sign);
}

const LISTED = ['v', 'seller', 'id', 'rev', 'from', 'until', 'state', 'sig', 'name', ...TERMS];

/** The listing in an entry, or null for one that this version of the game can't read. */
export function asListing(entry: Signed): Listing | null {
  const { sold = 0, sent, asks, ...rest } = entry;
  if (!hasJust(rest, LISTED) || entry.v !== 1 || !isOpen(entry) || !isName(entry.name)) return null;
  const about = { ...(sent !== undefined && { sent }), ...(asks !== undefined && { asks }) } as Pick<Terms, 'sent' | 'asks'>;
  const terms = { ...Object.fromEntries(TERMS.map((field) => [field, entry[field]])), ...about };
  if (termsProblem(terms) !== null || !Number.isSafeInteger(sold) || (sold as number) < 0) return null;
  const { side, good, units, price, least, region, place } = terms as unknown as Terms;
  const { seller, id, rev, from, until, name } = entry;
  return {
    seller, id, rev, from, until, sold: sold as number, name: playerName(name), side, good, units, price: { ...price }, least, region,
    place: named(place), ...about,
  };
}

/** What a listing says, without whose it is. */
export const termsIn = ({ seller: _seller, name: _name, id: _id, rev: _rev, from: _from, until: _until, sold: _sold, ...terms }: Listing): Terms => terms;

// ── The board ────────────────────────────────────────────────────────────────

/** What one player lists in a week at most (LONGEST): so long a note stands that something ended,
 *  and as many of those one player has room for. If one went before that, somebody could put the
 *  listing back. */
export const MOST_A_WEEK = 100;
/** 🚕 Rides that one player asks for at a time: it is one as a rule, and one more for each other computer of theirs that
 *  hasn't heard of it; and offers of one driver that are open. */
const MOST_RIDES = 3;
export const MOST_LIFTS = 5;
/** Open listings there are on the whole board at most, and notes of ended ones. (Beyond that many
 *  there should be a board for each region.) */
export const MOST_LISTED = 2_000;
/** Any more than that are not shown, and cleared away once there are half as many again: a game may
 *  have heard of a new one before it hears that others have ended. */
const spare = (most: number): number => most * 1.5;
/** What is over stays that long, and so far may two clocks be apart. */
const GRACE = DAY;
/** So many other players have to have signed something within that of this clock's time, for it to
 *  pass for right: one of them may have a clock that is wrong by the same days. */
const AGREE = 2;
/** What is dated further ahead than that would be there for ever, and is cleared away. (A clock that
 *  is slow finds old entries that agree with it, and must not take all newer ones for dated ahead:
 *  so this is far longer than anything is left there that is over.) */
const TOO_FAR = 60 * DAY;
/** Does anybody whose clock is right clear this away for its date? */
export const isTooFar = (entry: Entry, now: number): boolean => entry.from > now + TOO_FAR;

export interface Board {
  /** What there is to see, the newest first. */
  listings: Listing[];
  /** 📋 …and of what is to be brought somewhere, and what became of that (marketJobs.ts). */
  jobs: Signed[];
  /** 🏠 …and of modules that companies sell (marketHomes.ts). */
  homes: Signed[];
  /** 📜 …and of shares of companies (marketShares.ts). */
  shares: Signed[];
  /** 🚕 …and of rides that players ask for, and that others offer them (marketRides.ts). */
  rides: Signed[];
  /** The last entry of each of this player's own listings, the ended ones too. */
  mine: Signed[];
  /** The entries that any game may clear away, by where they are filed. */
  prune: string[];
  /** Others agree with this game's clock. */
  rightClock: boolean;
}

/** Those that stand longest first, and in the same order in every game. (So whatever ended by itself
 *  never takes the place of something that is still open.) */
const byEnd = (one: Entry, other: Entry): number => other.until - one.until || (entryKey(one) < entryKey(other) ? -1 : 1);

/** By the luck of their signatures, and in the same order in every game: not by a date, with which
 *  one that stands ahead of its time would come before all others. (Whoever makes keys by the
 *  thousand still crowds out the rest. A key costs nothing, and nothing here tells who somebody is.) */
const byLuck = (one: Entry, other: Entry): number => (one.sig < other.sig ? -1 : 1);

/** Does the first of these two entries of one listing count, and not the other? The last revision
 *  does, and before any that is open the end. */
export const outdoes = (entry: Entry, other: Entry): boolean => (isOpen(entry) !== isOpen(other) ? isOpen(other) : entry.rev > other.rev);

/** So many of each kind count of one player at a time: of those that are open, and of those that are over. */
const SHARES = [
  { of: (entry: Signed) => aboutOf(entry) === 'listing' && isOpen(entry), share: MOST_OPEN },
  { of: (entry: Signed) => aboutOf(entry) === 'listing' && !isOpen(entry), share: MOST_A_WEEK },
  { of: (entry: Signed) => aboutOf(entry) === 'job' && isOpen(entry), share: MOST_OPEN },
  { of: (entry: Signed) => aboutOf(entry) === 'job' && !isOpen(entry), share: MOST_A_WEEK },
  { of: (entry: Signed) => aboutOf(entry) === 'brings', share: MOST_A_WEEK },
  { of: (entry: Signed) => aboutOf(entry) === 'home', share: MOST_OPEN },
  { of: (entry: Signed) => aboutOf(entry) === 'shares', share: MOST_OPEN },
  { of: (entry: Signed) => aboutOf(entry) === 'ride' && isOpen(entry), share: MOST_RIDES },
  { of: (entry: Signed) => aboutOf(entry) === 'ride' && !isOpen(entry), share: MOST_A_WEEK },
  { of: (entry: Signed) => aboutOf(entry) === 'lift' && isOpen(entry), share: MOST_LIFTS },
  { of: (entry: Signed) => aboutOf(entry) === 'lift' && !isOpen(entry), share: MOST_A_WEEK },
];

/** What everybody makes of these entries, whose signatures were checked. `me` is who looks, by a
 *  clock that says `now`. */
export function readBoard(entries: Iterable<Signed>, me: string, now: number): Board {
  const prune: string[] = [];
  const drop = (entry: Entry): void => { prune.push(entryKey(entry)); };

  const last = new Map<string, Signed>();
  const agree = new Set<string>();
  for (const entry of entries) {
    if (entry.seller !== me && Math.abs(entry.from - now) <= GRACE) agree.add(entry.seller);
    const other = last.get(listingKey(entry));
    const counts = !other || outdoes(entry, other);
    if (counts) last.set(listingKey(entry), entry);
    const gone = counts ? other : entry;
    if (gone) drop(gone);
  }
  const rightClock = agree.size >= AGREE;
  const isPast = (entry: Entry): boolean => rightClock && (entry.until + GRACE < now || isTooFar(entry, now));
  // What is dated ahead is not shown yet, and takes no place from what is.
  const isEarly = (entry: Entry): boolean => rightClock && entry.from > now + GRACE;
  const byDate = (one: Entry, other: Entry): number => Number(isEarly(one)) - Number(isEarly(other));

  const board: Signed[] = [];
  for (const { of, share } of SHARES) {
    const counts = new Map<string, number>();
    const ranked = [...last.values()].filter(of).sort((one, other) => byDate(one, other) || byEnd(one, other)).map((entry) => {
      // How many of its seller's come before it.
      const rank = counts.get(entry.seller) ?? 0;
      counts.set(entry.seller, rank + 1);
      return { entry, rank };
    });
    const kept = ranked.filter(({ entry, rank }) => {
      const stays = rank < spare(share) && !isPast(entry);
      if (!stays) drop(entry);
      return stays && rank < share;
    });
    // Where there are too many, everybody's first go before anybody's second.
    kept.sort((one, other) => byDate(one.entry, other.entry) || one.rank - other.rank || byLuck(one.entry, other.entry));
    if (rightClock) kept.slice(spare(MOST_LISTED)).forEach(({ entry }) => drop(entry));
    board.push(...kept.slice(0, MOST_LISTED).map(({ entry }) => entry));
  }

  board.sort((one, other) => other.from - one.from || byEnd(one, other));
  const [listed, jobs, homes, shares, rides] = Array.from({ length: 5 }, () => [] as Signed[]);
  const lists = { listing: listed, job: jobs, brings: jobs, home: homes, shares, ride: rides, lift: rides };
  for (const entry of board) if (entry.until > now && entry.from <= now + GRACE) lists[aboutOf(entry)].push(entry);
  return {
    listings: listed.map(asListing).filter((listing) => listing !== null), jobs, homes, shares, rides,
    mine: board.filter(({ seller }) => seller === me),
    prune,
    rightClock,
  };
}
