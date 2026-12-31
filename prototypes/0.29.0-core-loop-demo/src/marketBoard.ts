/**
 * 📋 The market's board: the one record that all listings are on, kept and passed on by the
 * computers of everybody who has it open.
 *
 * It works as the lobby chat does (chatRooms.ts): a shared document that belongs to nobody and
 * needs no server, held by the player's node (openRecord.ts). Its key ships with the game, so a
 * player who knows nobody finds the others that have it open through the DHT. The listings are
 * entries signed by their sellers in the document's 'entries' map, and what comes of them is worked
 * out in market.ts, the same way in every game.
 *
 * Anybody can write into the board, or delete something from it. So what a player lists is kept on
 * their own computer as well: while they have the board open, their game puts back what is missing
 * there. (A listing they take back stays on it as a note that it is over, so that no other copy of
 * it comes back.)
 *
 * What goods went for is on it as well, in the document's 'sales' map: a line for each sale, signed by
 * the seller's game (marketSales.ts). Nobody puts those back.
 *
 * Players who are BLOCKed (chatRooms.ts) have nothing on this player's board.
 *
 * Pinned by marketBoard.test.ts, and with several games by marketRandom.test.ts.
 */

import { sha512 } from '@noble/hashes/sha512';
import { bytesToHex } from '@noble/hashes/utils';
import type * as Y from 'yjs';
import { listBlocked } from './chatRooms';
import { getIdentityPub, signIdentity } from './keypair';
import {
  LONGEST, MOST_A_WEEK, MOST_OPEN, aboutOf, asEntry, asListing, endingEntry, entryBytes, entryKey, isOpen, isTooFar, listingEntry, newListingId, playerName, readBoard, signed,
  termsIn, termsProblem,
  type Board, type Entry, type GoodKind, type Listing, type Signed, type Terms,
} from './market';
import type { RoomMemberHint } from './network/protocol';
import { MOST_SALES, asSale, pairIn, pairOf, saleBytes, saleKey, salesToDrop, soldAgainst, type Deal, type Sale } from './marketSales';
import { openRecord, type OpenRecord, type Resolve } from './openRecord';
import { isSignedBy, signedOnce } from './signedOnce';

const DAY = 24 * 60 * 60_000;

/** What the board of a region is called, and the key its node goes by. */
function boardOf(region: string): { id: string; nodeKeyB64: string } {
  const made = (what: string): Uint8Array => sha512(new TextEncoder().encode(`ssf-market-${what}:v1|${region}`)).subarray(0, 32);
  return { id: `market-${bytesToHex(made('board')).slice(0, 32)}`, nodeKeyB64: btoa(String.fromCharCode(...made('key'))) };
}
/** One board for all of them, for now (market.ts). */
const BOARD = boardOf('all');
export const BOARD_ID = BOARD.id;
const ENTRIES = 'entries';
const SALES = 'sales';

// ── What this player listed ──────────────────────────────────────────────────

const STORE_KEY = 'ssf-market-mine';
/** Where the browser keeps nothing: for this session only. */
let memory: Signed[] | null = null;

/** The last entry of each listing that was signed on this computer, as far as it is kept. */
function stored(): Signed[] {
  if (memory) return memory;
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage.getItem(STORE_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.map((raw) => asEntry(entryKey((raw ?? {}) as Entry), raw)).filter((entry) => entry !== null) : [];
  } catch {
    return [];
  }
}

/** Of these entries of one player's, the last of each listing: all they have open, and the last
 *  few that are over. */
const lastOf = (entries: readonly Signed[], seller: string): Signed[] => {
  const unique = new Map(entries.map((entry) => [entryKey(entry), entry]));
  return readBoard([...unique.values()], seller, Date.now()).mine;
};

/** All of this player's own listings, the last entry of each: what they signed here, and what is on
 *  the board, as they may play on two computers. */
export function myEntries(): Signed[] {
  const me = getIdentityPub();
  const there = session?.map ? look(session, Date.now()).mine : [];
  return lastOf([...stored(), ...there].filter(({ seller }) => seller === me), me);
}

/** …of these, what they have for sale now, or look for. */
export const myListings = (now = Date.now()): Listing[] => myEntries().filter((entry) => isOpen(entry) && entry.until > now).flatMap((entry) => asListing(entry) ?? []);

/** Does the player have anything on the board now, or a note that something of theirs is over, which
 *  others may still have to hear? */
export const hasListed = (now = Date.now()): boolean => myEntries().some(({ until }) => until > now);

/** Keep them, and those of other players on this computer. */
function keep(mine: readonly Signed[]): void {
  const me = getIdentityPub();
  const all = [...stored().filter(({ seller }) => seller !== me), ...mine];
  if (!memory) {
    try {
      const text = JSON.stringify(all);
      if (globalThis.localStorage.getItem(STORE_KEY) !== text) globalThis.localStorage.setItem(STORE_KEY, text);
      return;
    } catch {
      /* this session only */
    }
  }
  memory = all;
}

// ── The open board ───────────────────────────────────────────────────────────

export interface MarketDeps {
  resolve: Resolve;
  myName: () => string;
  /** Computers to dial, that may have it open: friends, contacts and the mesh. */
  hints: () => RoomMemberHint[];
}

/** How the board's document is reached: through the player's node, or (tests) anything else that
 *  hands one back. */
export type BoardTransport = () => Promise<Pick<OpenRecord, 'doc' | 'close'> & { lost?: Promise<void> }>;

let deps: MarketDeps | null = null;
let transport: BoardTransport | null = null;

export function initMarketBoard(given: MarketDeps): void {
  deps = given;
}

export function setBoardTransport(given: BoardTransport | null): void {
  transport = given;
}

/** So many computers are dialed at most, as in a chat room. */
const HINTS_MAX = 6;

const viaNode: BoardTransport = () => {
  if (!deps) return Promise.reject(new Error('THE MARKET IS NOT SET UP'));
  return openRecord(deps.resolve, { ...BOARD, hints: deps.hints().slice(0, HINTS_MAX), commons: true });
};

export type BoardState = 'idle' | 'connecting' | 'live' | 'offline';

interface Session {
  state: BoardState;
  error: string;
  open: Awaited<ReturnType<BoardTransport>> | null;
  map: Y.Map<unknown> | null;
  /** What goods went for, and whether it has changed since it was tidied. */
  sales: Y.Map<unknown> | null;
  newSales: boolean;
  /** What was found under each key, and the entry it is, or null for none. */
  read: Map<string, { raw: unknown; entry: Signed | null }>;
  /** The keys that are still to be looked at. */
  unread: Set<string>;
  reading: boolean;
  /** All that was there when it was opened has been looked at. */
  whole: boolean;
  view: Board | null;
  viewAt: number;
  /** That without those who are BLOCKed. */
  shown: { of: Board; without: string; board: Board } | null;
  /** Which of its own entries this game put there, and when it last put one back. */
  putAt: Map<string, number>;
  stop: () => void;
}

let session: Session | null = null;
let opening: Promise<void> | null = null;

/** How long a view holds, as listings end by themselves. */
const VIEW_TTL_MS = 30_000;
/** How often what is over is cleared away, and what is missing put back, where nothing changes. */
const TEND_EVERY_MS = 15_000;
/** One that keeps vanishing is put back at once, and then this often. */
const PUT_BACK_EVERY_MS = 10 * 60_000;
/** The page is let go on after so long, and told of what there is by then every so often. */
const SLICE_MS = 8;
const TELL_EVERY_MS = 300;

const listeners = new Set<() => void>();
/** Told of any change: what is on the board, or its link. */
export function onBoardChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
function tell(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (e) {
      console.error('[marketBoard] listener threw:', e);
    }
  }
}

export const boardState = (): BoardState => session?.state ?? 'idle';
export const boardError = (): string => session?.error ?? '';
/** How many entries are still to be looked at: what there is to see is not all yet. */
export const boardUnread = (): number => session?.unread.size ?? 0;
/** What it says of itself while it has nothing to show, or not all of it yet; or ''. */
export function boardWords(): string {
  const state = boardState();
  if (state === 'offline') return `NO LINK TO THE BOARD: ${boardError()}. IT IS TRIED AGAIN EVERY MINUTE.`;
  if (state !== 'live') return 'LOOKING FOR THE BOARD...';
  return boardUnread() > 0 ? 'READING THE BOARD...' : '';
}

/** Open the board, or do nothing where it is. (Where it can't be, it is `offline`, until this is
 *  called again.) */
export function openBoard(): Promise<void> {
  if (session?.state === 'live') return Promise.resolve();
  if (opening) return opening;
  const s: Session = {
    state: 'connecting', error: '', open: null, map: null, sales: null, newSales: true, read: new Map(), unread: new Set(), reading: false, whole: false,
    view: null, viewAt: 0, shown: null, putAt: new Map(), stop: () => {},
  };
  session = s;
  tell();
  const mine = (transport ?? viaNode)().then((open) => {
    // Closed while it opened: the link is nobody's now.
    if (session !== s) return void open.close();
    const map = open.doc.getMap<unknown>(ENTRIES);
    const heard = (event: Y.YMapEvent<unknown>): void => read(s, event.keysChanged);
    map.observe(heard);
    const sales = open.doc.getMap<unknown>(SALES);
    const sold = (): void => {
      s.newSales = true;
      tell();
    };
    sales.observe(sold);
    const timer = setInterval(() => tend(s), TEND_EVERY_MS);
    Object.assign(s, { state: 'live', open, map, sales });
    s.stop = () => {
      clearInterval(timer);
      map.unobserve(heard);
      sales.unobserve(sold);
      void open.close();
    };
    void open.lost?.then(() => fail(s, 'LINK LOST'));
    read(s, map.keys());
  }).catch((e: unknown) => fail(s, String((e as Error)?.message ?? e ?? 'NO LINK').toUpperCase().slice(0, 80))).finally(() => {
    if (opening === mine) opening = null;
    tell();
  });
  opening = mine;
  return mine;
}

function fail(s: Session, error: string): void {
  if (session !== s) return;
  s.stop();
  session = { ...s, state: 'offline', error, open: null, map: null, sales: null, view: null, read: new Map(), unread: new Set(), whole: false, stop: () => {} };
  tell();
}

/** So long after the link was lost, or none was found, it is tried again. */
const TRY_AGAIN_MS = 60_000;
let triedAt = -Infinity;

/** Somebody looks at the board, or has something on it: have it open from now on, for as long as the
 *  game runs, as the lobby chat is. (The more computers have it, the more of them find it.) */
export function wantBoard(now = Date.now()): void {
  const state = boardState();
  if (state !== 'idle' && (state !== 'offline' || Math.abs(now - triedAt) < TRY_AGAIN_MS)) return;
  triedAt = now;
  void openBoard();
}

export function closeBoard(): void {
  session?.stop();
  session = null;
  opening = null;
  tell();
}

/** What there is on the board, or null until it is open. */
export function boardView(now = Date.now()): Board | null {
  const s = session;
  if (!s?.map) return null;
  const [of, blocked] = [look(s, now), new Set(listBlocked())];
  const without = [...blocked].join();
  // (The same one again while nothing changed, as those who show it go by that.)
  if (s.shown?.of !== of || s.shown.without !== without) {
    const shown = <T extends { seller: string }>(all: readonly T[]): T[] => all.filter(({ seller }) => !blocked.has(seller));
    s.shown = { of, without, board: blocked.size ? { ...of, listings: shown(of.listings), jobs: shown(of.jobs), homes: shown(of.homes), shares: shown(of.shares), rides: shown(of.rides) } : of };
  }
  return s.shown.board;
}

/** …and the shares that players sell there who are BLOCKed. (The same offers can come to this game in another way:
 *  sharesOutside.ts.) */
export function sharesOfBlocked(now = Date.now()): Signed[] {
  const blocked = new Set(listBlocked());
  return session?.map && blocked.size ? look(session, now).shares.filter(({ seller }) => blocked.has(seller)) : [];
}

/** What the board has of these players' listings, each entry as it was signed, and checked: also ones
 *  that others have replaced. For the rooms that they are in (stallDoc.ts). */
export const entriesBy = (sellers: ReadonlySet<string>): Signed[] => (session?.map ? entriesOf(session).filter(({ seller }) => sellers.has(seller)) : []);

const entriesOf = (s: Session): Signed[] => [...s.read.values()].flatMap(({ entry }) => entry ?? []);

function look(s: Session, now: number): Board {
  if (!s.view || Math.abs(now - s.viewAt) > VIEW_TTL_MS) {
    s.view = readBoard(entriesOf(s), getIdentityPub(), now);
    s.viewAt = now;
  }
  return s.view;
}

/** Look at what is under these keys, a few at a time: a full board takes some seconds. */
function read(s: Session, keys: Iterable<string>): void {
  for (const key of keys) s.unread.add(key);
  if (s.reading) return;
  s.reading = true;
  void readOn(s).finally(() => {
    s.reading = false;
    if (session !== s) return;
    // Something may have come in just now.
    if (s.unread.size) return read(s, []);
    s.whole = true;
    tend(s);
  });
}

async function readOn(s: Session): Promise<void> {
  let since = performance.now();
  let told = since;
  for (const key of s.unread) {
    const raw = s.map?.get(key);
    // (There may be nothing under a key and the key there all the same: that is junk as well.)
    if (!s.map?.has(key)) {
      if (s.read.delete(key)) s.view = null;
    } else if (!s.read.has(key) || s.read.get(key)!.raw !== raw) {
      const entry = asEntry(key, raw);
      const good = entry !== null && (await isSigned(entry));
      // (It may have been written over meanwhile, and is unread again then.)
      s.read.set(key, { raw, entry: good ? entry : null });
      s.view = null;
    }
    if (s.map?.get(key) === raw) s.unread.delete(key);
    if (performance.now() - since > SLICE_MS) {
      if (since - told > TELL_EVERY_MS) {
        tell();
        told = since;
      }
      await new Promise((next) => setTimeout(next));
      since = performance.now();
    }
    if (session !== s) return;
  }
  tell();
}

/** Did its seller sign this? */
export const isSigned = (entry: Signed): Promise<boolean> => isSignedBy(entry.seller, entryBytes(entry), entry.sig);

/** Clear away what is over, and put back what is missing of this player's own; once all is read, as
 *  what was found under a key may be something else by now. */
function tend(s: Session): void {
  if (session !== s || !s.open || !s.map || s.unread.size) return;
  const now = Date.now();
  const board = look(s, now);
  const mine = myEntries();
  keep(mine);
  const late = untold();
  if (late.length) {
    for (const sale of late) put(sale);
    keepUntold([]);
  }
  if (s.newSales && s.sales) {
    s.newSales = false;
    const over = salesToDrop(s.sales.entries(), now, board.rightClock, (key, raw) => {
      const isSure = signedSales.at(key, raw) !== null;
      if (!isSure) s.newSales = true; // (Then it is looked at again.)
      return isSure;
    });
    if (over.length) s.open.doc.transact(() => { for (const key of over) s.sales!.delete(key); });
  }

  // (Not what others would clear away again for its date.)
  const back = mine.filter((entry) => !s.map!.has(entryKey(entry)) && entry.until > now && !isTooFar(entry, now)
    && now - (s.putAt.get(entryKey(entry)) ?? 0) > PUT_BACK_EVERY_MS);
  const clear = [...board.prune, ...[...s.read].filter(([, { entry }]) => !entry).map(([key]) => key)];
  if (!back.length && !clear.length) return;
  s.open.doc.transact(() => {
    for (const entry of back) {
      s.putAt.set(entryKey(entry), s.putAt.has(entryKey(entry)) ? now : 0);
      s.map!.set(entryKey(entry), entry);
    }
    for (const key of clear) s.map!.delete(key);
  });
}

// ── What goods went for ──────────────────────────────────────────────────────

const signedSales = signedOnce({
  map: () => session?.sales ?? null, read: asSale, isGood: async (sale: Sale) => isSignedBy(sale.seller, saleBytes(sale), sale.sig), done: tell,
});

/** Tell everybody what so much of a listing of this player's went for, if that makes sense: now, or as
 *  soon as the board is open. */
export function tellSale(id: string, no: string, deal: Deal): void {
  const told = { seller: getIdentityPub(), id, no, ...deal };
  const sale = asSale(saleKey(told), { ...told, sig: signIdentity(saleBytes(told)) });
  if (!sale) return;
  if (session?.sales) put(sale);
  else keepUntold([...untold(), sale].slice(-MOST_SALES));
}

function put(sale: Sale): void {
  signedSales.known(sale);
  session!.sales!.set(saleKey(sale), sale);
}

const UNTOLD_KEY = 'ssf-market-untold';

/** The sales that this computer has still to tell. (Where the browser keeps nothing, none.) */
function untold(): Sale[] {
  try {
    const kept: unknown = JSON.parse(globalThis.localStorage.getItem(UNTOLD_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.map((raw) => asSale(saleKey((raw ?? {}) as Sale), raw)).filter((sale) => sale !== null) : [];
  } catch {
    return [];
  }
}

function keepUntold(sales: readonly Sale[]): void {
  try {
    if (sales.length) globalThis.localStorage.setItem(UNTOLD_KEY, JSON.stringify(sales));
    else globalThis.localStorage.removeItem(UNTOLD_KEY);
  } catch {
    /* then nobody hears of them */
  }
}

/** How much of this listing of the player's is on the board as sold, and for how much of this good in all;
 *  null while that isn't known. */
export function toldOf(id: string, against: GoodKind): { units: number; cost: number } | null {
  const map = session?.sales;
  if (!map) return null;
  const all = [...map.keys()].filter((key) => key.includes(`:${getIdentityPub()}:${id}:`)).map((key) => signedSales.at(key, map.get(key)));
  return all.reduce<{ units: number; cost: number } | null>((sum, sale) => sum && sale && { units: sum.units + sale.units, cost: sum.cost + (sale.against === against ? sale.cost : 0) }, { units: 0, cost: 0 });
}

/** What went for each other of these two goods, as far as it was looked at by now, but for sales of who
 *  is BLOCKed. */
export function salesOf(one: GoodKind, other: GoodKind): Sale[] {
  const pair = pairOf(one, other);
  return linesOf((key) => pairIn(key) === pair, (key, raw) => signedSales.at(key, raw));
}

/** The goods that this one went for, the most often first: also by lines that weren't looked at yet. */
export const wentFor = (good: GoodKind): GoodKind[] => soldAgainst(linesOf((key) => pairIn(key).split('/').includes(good), asSale), good, Date.now());

function linesOf(isOne: (key: string) => boolean, read: (key: string, raw: unknown) => Sale | null): Sale[] {
  const blocked = new Set(listBlocked());
  return [...(session?.sales?.keys() ?? [])].filter(isOne).flatMap((key) => read(key, session!.sales!.get(key)) ?? []).filter(({ seller }) => !blocked.has(seller));
}

// ── Listing something ────────────────────────────────────────────────────────

export type ListResult = { ok: true; id: string } | { ok: false; error: string };

/** Sign this as the player's last word on a listing, and put it on the board: at once, however much
 *  there is still to be read, as they may close it the next moment; or once it is open. */
function sign(entry: Signed): ListResult {
  const me = getIdentityPub();
  keep(lastOf([...myEntries(), entry], me));
  session?.putAt.set(entryKey(entry), 0);
  session?.map?.set(entryKey(entry), entry);
  tell();
  return { ok: true, id: entry.id };
}

const untilIn = (days: number): number | null => (Number.isFinite(days) && days > 0 && days * DAY <= LONGEST ? Math.floor(Date.now() + days * DAY) : null);

function signTerms(terms: Terms, days: number, last?: Signed): ListResult {
  const until = untilIn(days);
  const error = until === null ? `A LISTING STAYS UP FOR ${LONGEST / DAY} DAYS AT MOST.` : termsProblem(terms);
  if (until === null || error) return { ok: false, error: error! };
  const others = myEntries().filter((entry) => aboutOf(entry) === 'listing' && entry.until > Date.now() && entry.id !== last?.id);
  if (others.filter(isOpen).length >= MOST_OPEN) return { ok: false, error: `YOU HAVE ${MOST_OPEN} LISTINGS UP. TAKE ONE BACK FIRST.` };
  if (others.length >= MOST_A_WEEK) return { ok: false, error: `YOU LISTED ${MOST_A_WEEK} THINGS IN A WEEK. TRY AGAIN TOMORROW.` };
  // (Who changes it may not have heard of all that was sold of it: that still counts then.)
  const head = { seller: getIdentityPub(), id: last?.id ?? newListingId(), rev: (last?.rev ?? 0) + 1, from: Date.now(), until, sold: (last && asListing(last)?.sold) ?? 0 };
  return sign(listingEntry(head, deps?.myName() ?? 'Clone', terms, signIdentity));
}

/** List something for so many days. */
export const listOnBoard = (terms: Terms, days: number): ListResult => signTerms(terms, days);

/** …change this revision of it, or let it stand for so many days from now on… (Only once the board is
 *  read: they may have changed it at another computer, and what is signed here has to come after that.) */
export function relist({ id, rev }: Pick<Listing, 'id' | 'rev'>, terms: Terms, days: number): ListResult {
  if (!session?.whole) return { ok: false, error: 'THE BOARD IS NOT OPEN YET.' };
  const last = myEntries().find((entry) => entry.id === id);
  if (!last || !isOpen(last)) return { ok: false, error: 'THAT LISTING IS OVER.' };
  // (Some of it was sold meanwhile, perhaps, and the seller goes by what it was before.)
  if (last.rev !== rev) return { ok: false, error: 'IT IS NOT WHAT IT WAS A MOMENT AGO. LOOK AT IT AGAIN.' };
  // (What was sold of it is counted in its room, in units of that good.)
  const was = asListing(last);
  if (was && (was.place.room !== terms.place.room || was.good !== terms.good || was.sent !== terms.sent)) return { ok: false, error: 'IT STAYS WHAT IT IS, AND WHERE. LIST ANYTHING ELSE ANEW.' };
  if (last.until > Date.now()) return signTerms(terms, days, last);
  // Its day has come, so it is listed anew: who knows how much was sold of the old one by then.
  const result = signTerms(terms, days);
  if (result.ok) endListing(id, 'back');
  return result;
}

/** …or have only so many units on this revision of it, once so many were `sold` by now: until the same
 *  day as before. */
export function relistLeft({ id, rev }: Pick<Listing, 'id' | 'rev'>, units: number, sold: number): ListResult {
  if (!session?.whole) return { ok: false, error: 'THE BOARD IS NOT OPEN YET.' };
  const last = myEntries().find((entry) => entry.id === id);
  const listing = last && asListing(last);
  if (!last || !listing || last.rev !== rev || last.until <= Date.now()) return { ok: false, error: 'THAT LISTING IS OVER.' };
  const terms: Terms = { ...termsIn(listing), units };
  const error = termsProblem(terms);
  if (error) return { ok: false, error };
  const from = Math.min(Math.max(Date.now(), last.from), last.until - 1);
  return sign(listingEntry({ seller: last.seller, id, rev: rev + 1, from, until: last.until, sold }, listing.name, terms, signIdentity));
}

/** …and end it, as it was sold, or as they take it back. `rev`: only if that is still the last of it, which
 *  nobody knows before the board is read. */
export function endListing(id: string, how: 'sold' | 'back', rev?: number): ListResult {
  if (rev !== undefined && !session?.whole) return { ok: false, error: 'THE BOARD IS NOT OPEN YET.' };
  const last = myEntries().find((entry) => entry.id === id);
  return last && isOpen(last) && (rev === undefined || last.rev === rev) ? sign(endingEntry(last, how, Date.now(), signIdentity)) : { ok: false, error: 'THAT LISTING IS OVER.' };
}

/** So far may the clocks of two who sign one after the other be apart. */
const CLOCKS_APART = 60 * 60_000;

/** 📋 Sign something that is no listing as the player's word, for as long as an entry can stand (marketJobs.ts):
 *  what is `in` it, and in place of which entry of theirs, if not of none. It comes `after` whatever was signed
 *  at that time, by whichever clock. `state`: it is over with that. */
export function tellBoard(about: Record<string, unknown>, { last, after = 0, state = 'open', until = Infinity }: { last?: Pick<Entry, 'id' | 'rev' | 'from'>; after?: number; state?: string; until?: number } = {}): void {
  const now = Date.now();
  // (Whoever has a clock that is far ahead has the last word, for as long as that is.)
  const from = Math.max(now, Math.min(after + 1, now + CLOCKS_APART), (last?.from ?? 0) + 1);
  sign(signed({
    v: 1, seller: getIdentityPub(), id: last?.id ?? newListingId(), rev: (last?.rev ?? 0) + 1, from, until: Math.max(from + 1, Math.min(from + LONGEST, until)), state, name: playerName(deps?.myName() ?? 'Clone'), ...about,
  }, signIdentity));
}

export type { Listing };

// ── Tests ────────────────────────────────────────────────────────────────────

export function resetMarketBoardForTest(): void {
  closeBoard();
  deps = null;
  transport = null;
  memory = null;
  triedAt = -Infinity;
}
