/**
 * 📚 The books of companies (companyBook.ts) that this game knows: where they are kept, how they get
 * around, and which company the room the player is in belongs to, or is lent to.
 *
 * Nobody keeps a book for the others. Whoever has to do with a company keeps a copy of its book on
 * their own computer, and the lines get from one copy to the next in two ways:
 *
 *  - through its own rooms and those that are lent to it: they lie in the map `company` of the room's doc, so that
 *    whoever comes by reads them, and leaves what they know;
 *  - through a shared record of the company's own, as the market's board is one (openRecord.ts): while
 *    two who are in the same company play, one hears at once what the other one signs, wherever they are.
 *
 * Somebody who gets shares for the first time doesn't know of the company yet. So its book also lies for a
 * while in any other room where one who is in it meets another one, or was after them; and there is a link
 * to send, which says no more than which company it is.
 *
 * Anybody in a room can write into it, or delete something from it. So every line is signed, what is not
 * signed as it says goes, and what is missing is put back.
 *
 * Whose a company's own room is, its deed asks here (roomDeed.ts): who keeps it for the company, and to whom
 * it was sold. So the book stays in a room that was sold, for those who come there and don't have it.
 *
 * Which company a room is lent to is its owner's own word: a line in that company's book that names the
 * room and the line of its deed that makes it theirs. Before there were books, anybody could write a
 * company into a room's data and be as good as its owner (#142).
 *
 * Pinned by companyBooks.test.ts and companyRandom.test.ts.
 */

import { sha512 } from '@noble/hashes/sha512';
import { bytesToHex } from '@noble/hashes/utils';
import type * as Y from 'yjs';
import { unitsWords } from './cargo';
import {
  ASKED_FOR, BIDS_FOR, BIDS_LATE, CLOSED_AFTER, NEEDS, asLine, byTime, isClosed, isIn, isKnownKind, isSelling, isTheirs, isWritten, keeperOf, lineBytes, lineId, managerOf, mayDo, readBook, rightsWords, signLine, turnAt,
  canBeDecided, canStillSay, isEverybodys, type Ask, type Company, type Lets, type Line, type Right, type Sale, type Written,
} from './companyBook';
import { answersOf, tendChain, type Books } from './companyChain';
import { ON_ITS_WAY } from './companyOnChia';
import { getIdentityPub, signIdentity } from './keypair';
import type { RoomMemberHint } from './network/protocol';
import { openRecord, type OpenRecord, type Resolve } from './openRecord';
import { paysOn } from './pay';
import { storageOf } from './playersHere';
import { deedLineId, deedThen, type Deed, type DeedLine } from './roomDeed';
import { companyWordChanged, deedIn, keptDeed, setCompanyWord } from './roomDeedDoc';
import { isSignedBy, signedOnce, type SignedOnce } from './signedOnce';

/** Where the lines lie in a room's doc, and in a company's own record, by their ids. */
export const COMPANY_MAP = 'company';

const DAY = 24 * 60 * 60_000;
/** What a book says changes by itself, as time goes by. */
const READ_AGAIN_MS = 5_000;
/** A line that keeps vanishing from somewhere is put back at once, and then this often. */
const PUT_BACK_EVERY_MS = 5 * 60_000;
/** What doesn't count goes from a room once the book has moved on by this much, by the dates in it. */
const STALE_AFTER = ASKED_FOR + 10 * DAY;
/** So long after the last word in it, a book lies in a room for others to take along. */
const LEFT_FOR = 30 * DAY;

const listeners = new Set<() => void>();
/** Told of any change of a book, and of which room the player is in. */
export function onBooksChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function tell(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (e) {
      console.error('[companyBooks] listener threw:', e);
    }
  }
}

// ── What this game has heard ─────────────────────────────────────────────────

const STORE_KEY = 'ssf-company-books'; // [[line, …], …], each book in the order it was heard
const KEPT_MAX = 30;
const storage = storageOf();

interface Book {
  /** In the order this game heard of them: of two that give the same share away, the first one counts. */
  lines: Map<string, Line>;
  read?: { at: number; company: Company | null };
  /** …and what it said at some other times. */
  then?: { at: number; of: Map<number, Company | null> };
}
let books: Map<string, Book> | null = null;

function stored(): Line[][] {
  try {
    const all: unknown = JSON.parse(storage.getItem(STORE_KEY) ?? '[]');
    return Array.isArray(all) ? all.map((lines) => (Array.isArray(lines) ? lines.flatMap((raw) => asLine(raw) ?? []) : [])) : [];
  } catch {
    return [];
  }
}
/** Everything heard so far, with what is kept on this computer in front. */
function known(): Map<string, Book> {
  if (!books) {
    books = new Map();
    for (const lines of stored()) for (const line of lines) put(books, lineId(line), line);
  }
  return books;
}
/** Is it new? */
function put(into: Map<string, Book>, id: string, line: Line): boolean {
  const co = line.k === 'made' ? id : line.co;
  const book: Book = into.get(co) ?? { lines: new Map() };
  if (book.lines.has(id)) return false;
  into.set(co, book);
  book.lines.set(id, line);
  delete book.read;
  delete book.then;
  return true;
}

/** What this game keeps of a book, and passes on: the lines that count, and what the player said of a wallet of theirs, which
 *  counts only once it is looked up. */
function keptOf({ id, counts }: Company): [string, Line][] {
  const me = getIdentityPub();
  return [...known().get(id)!.lines].filter(([one, line]) => counts.has(one) || (line.k === 'speaks' && line.by === me));
}
/** Keep the books that the player has to do with. (Another window of the game may have written there
 *  meanwhile: what it knows is taken in first.) */
function keep(): void {
  for (const lines of stored()) for (const line of lines) put(known(), lineId(line), line);
  const mine = [...myCompanies(), ...watched()].slice(0, KEPT_MAX).map((company) => keptOf(company).map(([, line]) => line));
  try {
    const text = JSON.stringify(mine);
    if (storage.getItem(STORE_KEY) !== text) storage.setItem(STORE_KEY, text);
  } catch {
    /* full, or off: for this session only */
  }
}

const heardOf = (id: string, line: Line): Line | undefined => known().get(line.k === 'made' ? id : line.co)?.lines.get(id);

/** That the shares are on Chia comes first: a game that hears of it and of other gifts at once goes by Chia. */
const isMoved = (line: unknown): number => ((line as { k?: unknown } | null)?.k === 'moved' ? 1 : 0);
const movedFirst = ([, a]: readonly [string, unknown], [, b]: readonly [string, unknown]): number => isMoved(b) - isMoved(a);

/** These lines are signed as they say. */
function hear(lines: readonly [id: string, line: Line][]): void {
  const fresh = lines.filter(([id, line]) => !heardOf(id, line));
  if (!fresh.length) return;
  for (const [id, line] of fresh.sort((a, b) => movedFirst(a, b) || byTime(a, b))) put(known(), id, line);
  companyWordChanged();
  keep();
  for (const place of places) spread(place);
  tell();
}

/** What the book of a company says now; null where this game doesn't know it. */
export function companyBook(co: string, now = Date.now()): Company | null {
  const book = known().get(co);
  if (!book) return null;
  if (!book.read || Math.abs(now - book.read.at) > READ_AGAIN_MS) book.read = { at: now, company: readBook(co, book.lines, now, undefined, answersOf(co)) };
  return book.read.company;
}
/** So many times are kept of one book at a time, and for so long: by then a line may count that was too far ahead. */
const THEN_MAX = 500;
const THEN_FOR = 10 * 60_000;
/** What it said at that time, by the dates of all that this game has heard since. */
function companyThen(co: string, at: number, now = Date.now()): Company | null {
  const book = known().get(co);
  if (!book) return null;
  if (!book.then || book.then.of.size >= THEN_MAX || Math.abs(now - book.then.at) > THEN_FOR) book.then = { at: now, of: new Map() };
  const { of } = book.then;
  if (!of.has(at)) of.set(at, readBook(co, book.lines, now, at, answersOf(co)));
  return of.get(at)!;
}
/** A line of a deed from further ahead than this says nothing yet. */
const AHEAD_MS = 60 * 60_000;
setCompanyWord({
  keeper(co, from) {
    const company = companyBook(co);
    return company && keeperOf(company, from, Date.now());
  },
  isUnread: (co) => companyBook(co)?.unread === true,
  sold(co, by, { ask, to, at }) {
    const company = companyBook(co);
    if (company && at! > Date.now() + AHEAD_MS) return 0;
    const how = company && isTheirs(company, ask!, by, to, at!);
    if (how || !company?.unread) return how;
    // It may have been decided on Chia, where this game can't look: if there was time for that, and those who said yes had
    // enough shares when it looked last. (Anybody can write that something is asked, and that they have it now.)
    const { lines } = known().get(co)!;
    const asked = lines.get(ask!);
    if ((asked?.k !== 'close' && asked?.k !== 'sell') || asked.of.length || at! < asked.at + (asked.k === 'close' ? CLOSED_AFTER : BIDS_FOR + BIDS_LATE)) return 0;
    const said = new Set([asked.by]);
    for (const line of lines.values()) if (line.k === 'yes' && line.to === ask && !line.of.length) said.add(line.by);
    if ([...said].reduce((sum, who) => sum + (company.shares.get(who) ?? 0), 0) < NEEDS[asked.k]) return 0;
    const isFor = asked.k === 'close' ? asked.who === to : asked.deed === by && [...lines.values()].some((line) => line.k === 'bid' && line.to === ask && line.by === to);
    return isFor ? null : 0;
  },
});

const allCompanies = (): Company[] => [...known().keys()].flatMap((co) => companyBook(co) ?? []);

/** When something was signed in it last. */
const lastWord = ({ id, counts }: Company): number => Math.max(...[...counts].map((line) => known().get(id)!.lines.get(line)!.at));

const isRecent = (company: Company): boolean => lastWord(company) > Date.now() - LEFT_FOR;

/** The companies that the player has to do with: a share, something to manage or that they may do, a module
 *  that they lent, or something that they signed lately, which the others may not have heard of yet. First
 *  those in whose book the player signed something, as anybody can found a company and give them a share; the
 *  ones where something happened last in front. */
export function myCompanies(): Company[] {
  const me = getIdentityPub();
  const signed = ({ id, counts }: Company): boolean => [...counts].some((line) => known().get(id)!.lines.get(line)!.by === me);
  return allCompanies().map((company) => ({ company, mine: signed(company), last: lastWord(company) }))
    .filter(({ company, mine }) => isIn(company, me) || company.lent.some(({ by, on }) => on && by === me) || (mine && isRecent(company)))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || b.last - a.last)
    .map(({ company }) => company);
}

/** Sign it, and pass it on. What it is called, or why it wasn't signed. */
export function sign<L extends Line>(written: Written<L>): { id: string } | { error: string } {
  if (!isWritten(written)) return written;
  const line = signLine(written.line, signIdentity);
  if (!asLine(line)) return { error: 'That is more than one line of its book can take.' };
  const id = lineId(line);
  hear([[id, line]]);
  return { id };
}

// ── Where the lines lie ──────────────────────────────────────────────────────

interface Place {
  map: Y.Map<unknown>;
  once: SignedOnce<Line>;
  /** The companies whose books belong here, as far as this game knows. */
  whose: () => readonly string[];
  putAt: Map<string, number>;
  close: () => void;
}
const places = new Set<Place>();

const asPair = (id: string, line: Line | null): [string, Line][] => (line ? [[id, line]] : []);

function openPlace(map: Y.Map<unknown>, whose: Place['whose']): Place {
  const look = (): void => {
    if (!places.has(place)) return;
    // (…also where some of them are checked before others: they are in the order in which they are asked for.)
    hear([...map].sort(movedFirst).flatMap(([key, raw]) => asPair(key, place.once.at(key, raw))));
    spread(place);
  };
  const place: Place = {
    map,
    once: signedOnce({
      map: () => (places.has(place) ? map : null),
      read: (key, raw) => {
        const line = asLine(raw);
        return line && lineId(line) === key ? line : null;
      },
      // (The books lie in many places. What this game knows already was looked at once.)
      isGood: async (line) => heardOf(lineId(line), line)?.sig === line.sig || isSignedBy(line.by, lineBytes(line), line.sig),
      done: look,
    }),
    whose,
    putAt: new Map(),
    close: () => {
      places.delete(place);
      map.unobserve(look);
    },
  };
  places.add(place);
  map.observe(look);
  look();
  return place;
}

/** Put there what is missing, and clear away what no longer counts. */
function spread({ map, whose, putAt, once }: Place): void {
  if (isGone(map.doc)) return;
  const now = Date.now();
  const missing: [string, Line][] = [];
  const stale: string[] = [];
  for (const co of whose()) {
    const company = companyBook(co);
    if (!company) continue;
    const { lines } = known().get(co)!;
    const newest = lastWord(company);
    for (const [id, line] of keptOf(company)) if (!map.has(id) && Math.abs(now - (putAt.get(id) ?? -Infinity)) > PUT_BACK_EVERY_MS) missing.push([id, line]);
    if (company.unread) continue; // (others can tell what counts)
    for (const [id, line] of lines) if (map.has(id) && !company.counts.has(id) && isKnownKind(line) && line.at < newest - STALE_AFTER) stale.push(id);
  }
  if (!missing.length && !stale.length) return;
  map.doc!.transact(() => {
    for (const [id, line] of missing) {
      once.known(line);
      putAt.set(id, now);
      map.set(id, line);
    }
    for (const id of stale) map.delete(id);
  });
}

// ── The room the player is in ────────────────────────────────────────────────

let room: { doc: Y.Doc; id: string; place: Place } | null = null;

export function bindCompanyRoom(doc: Y.Doc, id: string): void {
  room?.place.close();
  room = null;
  const place = openPlace(doc.getMap(COMPANY_MAP), () => {
    const lent = wordOn(doc, id)?.company.id; // also that they took it back
    const deed = deedIn(doc, id);
    const own = new Set([...(lent ? [lent] : []), ...(deed?.lines ?? []).flatMap(({ k, co }) => (k === 'corp' && co ? [co] : [])), ...(deed?.co ? [deed.co.id] : [])]);
    if (deed?.owner) clearAway(doc, own); // (not before the deed is here, which says what own is)
    return [...own, ...toLeave(doc).filter((co) => !own.has(co))];
  });
  room = { doc, id, place };
  tell();
}

/** The player's companies in which something happened lately, and that another one is in who was in this room. */
function toLeave(doc: Y.Doc): string[] {
  const me = getIdentityPub();
  const others = [...doc.getMap('players').values()].flatMap((raw) => {
    const key = (raw as { keyB64?: unknown } | null)?.keyB64;
    return typeof key === 'string' && key !== me ? [key] : [];
  });
  return others.length ? myCompanies().filter((company) => isRecent(company) && others.some((key) => isIn(company, key))).map(({ id }) => id) : [];
}
/** What lies here only to be taken along goes after a while. */
function clearAway(doc: Y.Doc, own: ReadonlySet<string>): void {
  const map = doc.getMap(COMPANY_MAP);
  const old = allCompanies().filter((company) => !own.has(company.id) && map.has(company.id) && !isRecent(company));
  if (old.length) doc.transact(() => old.forEach(({ id }) => [...known().get(id)!.lines.keys()].forEach((line) => map.delete(line))));
}

/** The company that a room belongs to by its deed; or else the last word of who has that deed on which company
 *  it is lent to. */
function wordOn(doc: Y.Doc, id: string): { company: Company; on: boolean; at: number } | undefined {
  const deed = deedIn(doc, id);
  if (!deed?.owner) return undefined;
  if (deed.co) return { company: companyBook(deed.co.id)!, on: true, at: deed.since };
  return allCompanies()
    .flatMap((company) => company.lent.filter((one) => one.room === id && one.by === deed.owner && one.deed === deed.head).map(({ on, at }) => ({ company, on, at })))
    .sort((a, b) => b.at - a.at)[0];
}
/** The company that a room belongs to, or is lent to. */
export function companyOfRoom(doc: Y.Doc, id: string): Company | null {
  const word = wordOn(doc, id);
  return word?.on ? word.company : null;
}
/** Does it belong to a company, by its deed as this game heard of it last? */
export const isCompanys = (id: string): boolean => keptDeed(id)?.co !== undefined;
/** …and one that is on the player's list, wherever they are now: by their own word, as nobody else can lend it. */
export function lentTo(id: string): Company | null {
  const co = keptDeed(id)?.co;
  if (co) return companyBook(co.id);
  const me = getIdentityPub();
  const word = allCompanies()
    .flatMap((company) => company.lent.filter((one) => one.room === id && one.by === me).map(({ on, at }) => ({ company, on, at })))
    .sort((a, b) => b.at - a.at)[0];
  return word?.on ? word.company : null;
}
const isGone = (doc: Y.Doc | null): boolean => (doc as { isDestroyed?: boolean } | null)?.isDestroyed === true;
/** The room the player is in. */
export const roomHere = (): { doc: Y.Doc; id: string } | null => (room && !isGone(room.doc) ? { doc: room.doc, id: room.id } : null);
export const companyHere = (): Company | null => (room && !isGone(room.doc) ? companyOfRoom(room.doc, room.id) : null);
const deedHere = (): Deed | null => (room && !isGone(room.doc) ? deedIn(room.doc, room.id) : null);
/** Is that one its own, or only lent to it? */
export const isOwnHere = (): boolean => deedHere()?.co !== undefined;

/** May the player do this in the room of this doc, since a manager of the company it is lent to lets them? */
export function letIn(doc: Y.Doc, id: string, right: Right): boolean {
  const company = companyOfRoom(doc, id);
  return company !== null && mayDo(company, getIdentityPub(), right, Date.now());
}
export const letHere = (right: Right): boolean => room !== null && !isGone(room.doc) && letIn(room.doc, room.id, right);

/** Could they build in the room of this doc at that time, or can they now? By its deed, and by the book of the company
 *  that it was lent to, or belonged to, as far as this game knows them. Since when, or null for no. `need`: with
 *  'deed' it has to be the one who has that, or keeps it for a company. */
export function couldSince(doc: Y.Doc, id: string, who: string, need: 'build' | 'deed', at?: number): number | null {
  const deed = deedIn(doc, id);
  const had = deed && deedThen(deed, at ?? Infinity); // (whoever has it now does so by any clock)
  if (!had) return null;
  const time = at ?? Date.now();
  const bookOf = (co: string): Company | null => (at === undefined ? companyBook(co) : companyThen(co, time));
  const since = (company: Company): number => managerOf(company, who, time)?.from ?? company.may.get(who)?.at ?? 0;
  let company: Company | null = null;
  let from = had.since;
  if (had.co !== undefined) company = bookOf(had.co);
  else {
    if (had.to === who) return from;
    const lendings = [...known()].filter(([, { lines }]) => [...lines.values()].some((line) => line.k === 'lent' && line.room === id)).flatMap(([co]) => {
      const its = bookOf(co);
      return (its?.lent ?? []).filter((one) => one.room === id && one.by === had.to && one.deed === had.head).map((lending) => ({ its, lending }));
    });
    const last = lendings.sort((a, b) => b.lending.at - a.lending.at)[0];
    if (last?.lending.on) [company, from] = [last.its, last.lending.at];
  }
  if (!company) return null;
  const isKeeper = had.co !== undefined && keeperOf(company, had.to, time) === who;
  return isKeeper || (need === 'build' && mayDo(company, who, need, time)) ? Math.max(from, since(company)) : null;
}

const handsOver = ({ lines }: Deed): DeedLine[] => lines.filter(({ k }) => k !== 'ends');
/** The companies that a room ever belonged to, or was lent to, as far as this game knows, and when it was lent. */
function everOf(deed: Deed, id: string): { company: Company; lent: number[] }[] {
  const hands = handsOver(deed);
  const heads = new Map(hands.map((line) => [deedLineId(line), line.to]));
  const own = new Set(hands.map(({ co }) => co));
  return [...known()].flatMap(([co, { lines }]) => {
    // (Anybody can say that they lend it: that counts of whoever had it.)
    const lent = [...lines.values()].flatMap((line) => (line.k === 'lent' && line.room === id && heads.get(line.deed) === line.by ? [line.at] : []));
    const company = lent.length || own.has(co) ? companyBook(co) : null;
    return company ? [{ company, lent }] : [];
  });
}
/** Does it take the book of a company to say who could build in the room of this doc whose shares are on Chia, where
 *  this game can't look? Then it may not know of a manager, or of one who was sent off. */
export function cantTellWho(doc: Y.Doc, id: string): boolean {
  const deed = deedIn(doc, id);
  return deed !== null && everOf(deed, id).some(({ company }) => company.unread);
}

/** Everybody who could ever build in the room of this doc, as far as this game knows its deed and the books, and when
 *  that may have changed for them last: if they can't now, it was no later than that. */
export function everCould(doc: Y.Doc, id: string): Map<string, number> {
  const last = new Map<string, number>();
  const deed = deedIn(doc, id);
  if (!deed) return last;
  const add = (who: string, at: number): void => void last.set(who, Math.max(at, last.get(who) ?? 0));
  const hands = handsOver(deed);
  const given = Math.max(deed.since, ...hands.map(({ at }) => at ?? 0));
  for (const { to } of hands) add(to, given);
  for (const { company, lent } of everOf(deed, id)) {
    const { lines } = known().get(company.id)!;
    const { asks, closes, counts } = company;
    const isOver = closes !== undefined && closes.at <= Date.now();
    const bosses = new Set([company.founder, ...asks.flatMap(({ k, who, passed }) => (passed !== undefined && (k === 'hire' || k === 'close') ? [who] : []))]);
    // (With a manager all those go whom they let do something.)
    const at = Math.max(given, ...lent, ...asks.flatMap(({ k, passed }) => (k === 'fire' && passed !== undefined ? [passed] : [])), isOver ? closes.at : 0);
    for (const who of bosses) add(who, at);
    for (const [line, { k, ...lets }] of [...lines] as [string, Lets][]) {
      if (k === 'lets' && (counts.has(line) || (isOver && bosses.has(lets.by) && lets.at < closes.at))) add(lets.who, Math.max(at, lets.at));
    }
  }
  return last;
}

// ── Each company's own record ────────────────────────────────────────────────

export interface BooksDeps {
  resolve: Resolve;
  /** Computers to dial that may have it open. */
  hints: () => RoomMemberHint[];
}
/** How a company's record is reached: through the player's node, or (tests) anything else that hands one back. */
export type BookTransport = (co: string) => Promise<Pick<OpenRecord, 'doc' | 'close'> & { lost?: Promise<void> }>;

let deps: BooksDeps | null = null;
let transport: BookTransport | null = null;
export function initCompanyBooks(given: BooksDeps): void {
  deps = given;
}
export function setBookTransport(given: BookTransport | null): void {
  transport = given;
}

/** What the record of a company is called, and the key that a node goes by: whoever knows the book finds
 *  the others who have it open. */
function recordOf(co: string): { id: string; nodeKeyB64: string } {
  const made = (what: string): Uint8Array => sha512(new TextEncoder().encode(`ssf-company-${what}:v1|${co}`)).subarray(0, 32);
  return { id: `company-${bytesToHex(made('book')).slice(0, 32)}`, nodeKeyB64: btoa(String.fromCharCode(...made('key'))) };
}
const HINTS_MAX = 6;
const viaNode: BookTransport = (co) => {
  if (!deps) return Promise.reject(new Error('NOT SET UP'));
  return openRecord(deps.resolve, { ...recordOf(co), hints: deps.hints().slice(0, HINTS_MAX), commons: true });
};

/** So many are open at a time. */
const MOST_OPEN = 4;
const TRY_AGAIN_MS = 60_000;
interface Open {
  triedAt: number;
  close?: () => void;
}
const open = new Map<string, Open>();

/** Is there anybody else who has to hear of it, also that they are not in it any more? */
function isShared({ shares, managers, may, owns, mayBeThere }: Company): boolean {
  const me = getIdentityPub();
  // (Whoever comes to one of its own modules needs the book to know whose it is. And anybody can bid for it, or for its
  // shares on Chia.)
  if (mayBeThere || owns.some(({ gone }) => !gone)) return true;
  return [...shares.keys(), ...managers.map(({ who }) => who), ...may.keys()].some((who) => who !== me);
}

// A link to a company says which one it is. Its book comes out of its record, once somebody plays who knows it.
const LINK = 'ssf://company?c=';
export const companyLink = (co: string): string => LINK + co;
export const companyInLink = (text: string): string | null => /^\s*ssf:\/\/company\?c=([A-Za-z0-9_-]{43})\s*$/.exec(text)?.[1] ?? null;

const LOOKED_FOR_KEY = 'ssf-company-links'; // [[company, since, are there shares of it in the player's wallet?], …]
const LOOKED_FOR_MAX = 10;
/** …of those, so many are looked for at a time. */
const LOOKED_FOR_AT_ONCE = 2;
type LookedUp = [co: string, since: number, has: boolean];
/** The companies whose links the player pasted, or that they looked up on the market's board (homesHere.ts), and since when.
 *  One of which there are shares in their wallet stays for as long as that is so: its book may not say whose those are. */
function lookedUp(now: number): LookedUp[] {
  try {
    const all: unknown = JSON.parse(storage.getItem(LOOKED_FOR_KEY) ?? '[]');
    return (Array.isArray(all) ? all : []).flatMap((one: unknown): LookedUp[] => (Array.isArray(one) && typeof one[0] === 'string' && (one[2] === true || one[1] > now - LEFT_FOR) ? [[one[0], one[1], one[2] === true]] : []));
  } catch {
    return [];
  }
}
function setLookedUp(all: readonly LookedUp[]): void {
  try {
    storage.setItem(LOOKED_FOR_KEY, JSON.stringify(all.filter(([, , has], i) => has || i < LOOKED_FOR_MAX)));
  } catch {
    /* full: it can be done again */
  }
}
/** …of those, the ones that this game doesn't know yet. */
export const lookedFor = (now = Date.now()): string[] => lookedUp(now).map(([co]) => co).filter((co) => !companyBook(co, now));
/** …and those that it knows, and that the player has nothing to do with but for that. */
export function watched(now = Date.now()): Company[] {
  const mine = new Set(myCompanies().map(({ id }) => id));
  return lookedUp(now).flatMap(([co]) => (mine.has(co) ? [] : companyBook(co, now) ?? []));
}
export function lookFor(co: string, now = Date.now()): void {
  const all = lookedUp(now);
  setLookedUp([[co, now, all.some(([one, , has]) => has && one === co)], ...all.filter(([one]) => one !== co)]);
  keep();
  tendCompanies(now);
}
/** There are shares of one in their wallet, or none any more: then it stays for as long as if they had just looked it up. */
export function walletHas(co: string, has: boolean, now = Date.now()): void {
  const all = lookedUp(now);
  const before = all.find(([one]) => one === co);
  if ((before?.[2] ?? false) === has) return;
  setLookedUp([[co, now, has], ...all.filter((one) => one !== before)]);
  keep();
}
/** They no longer want to hear of it. */
export function forgetCompany(co: string, now = Date.now()): void {
  setLookedUp(lookedUp(now).filter(([one]) => one !== co));
  keep();
  tendCompanies(now);
  tell();
}

/** What changes in a company as time goes by alone: who manages it, a sale, its end. */
const stageOf = (company: Company, now: number): unknown =>
  [isClosed(company, now), company.unread, company.moving?.goes, company.going.size, company.managers.map(({ from }) => from <= now), company.asks.map(({ state, sale }) => [state, sale && [isSelling(sale, now), now <= sale.until!, turnAt(sale, now)?.by]])];
let stages = '';

/** Have the records of the player's companies open, as long as the game runs. Called every now and then. */
export function tendCompanies(now = Date.now()): void {
  companyWordChanged(); // it is later now
  const was = stages;
  stages = JSON.stringify([...myCompanies(), ...watched(now)].map((company) => stageOf(company, now)));
  if (was && stages !== was) tell();
  const lacks = deedHere()?.lacks;
  const wanted = new Set([...(lacks ? [lacks] : []), ...myCompanies().filter(isShared).slice(0, MOST_OPEN).map(({ id }) => id), ...[lookedFor(now), watched(now).map(({ id }) => id)].flatMap((all) => all.slice(0, LOOKED_FOR_AT_ONCE))]);
  for (const [co, one] of open) {
    if (wanted.has(co)) continue;
    open.delete(co);
    one.close?.();
  }
  for (const co of wanted) {
    const last = open.get(co);
    if (last && (last.close || Math.abs(now - last.triedAt) < TRY_AGAIN_MS)) continue;
    const one: Open = { triedAt: now };
    open.set(co, one);
    (transport ?? viaNode)(co).then((record) => {
      if (open.get(co) !== one) return void record.close();
      const place = openPlace(record.doc.getMap(COMPANY_MAP), () => [co]);
      one.close = () => {
        delete one.close;
        place.close();
        void record.close();
      };
      void record.lost?.then(() => one.close?.());
      tell();
    }).catch(() => { /* no link: it is tried again */ });
  }
  for (const place of places) spread(place);
  const here = deedHere()?.co?.id ?? lacks ?? companyHere()?.id; // (whose the room is, or who could say that)
  void tendChain([...new Set([...(here ? [here] : []), ...myCompanies().map(({ id }) => id), ...watched(now).map(({ id }) => id)])], asksChia);
}
/** What is read on Chia of the companies changes what their books say. */
const asksChia: Books = {
  read: (co) => companyBook(co),
  line: (co, id) => known().get(co)?.lines.get(id),
  changed(co) {
    const book = known().get(co);
    if (!book) return;
    delete book.read;
    delete book.then;
    companyWordChanged();
    keep();
    for (const place of places) spread(place);
    tell();
  },
};
/** Is its record open, so that the others hear at once what is signed here? */
export const isOpen = (co: string): boolean => open.get(co)?.close !== undefined;

// ── What is new for the player ───────────────────────────────────────────────

export interface CompanyNews {
  id: string;
  text: string;
}

/** What others signed that is about the player, or waits for their vote. */
export function companyNews(now = Date.now()): CompanyNews[] {
  const me = getIdentityPub();
  return myCompanies().flatMap((company) => {
    const { id: co, name, names, asks, may, managers } = company;
    const { lines } = known().get(co)!;
    const called = (key: string): string => names.get(key) ?? 'Somebody';
    const news: CompanyNews[] = [];
    for (const [id, line] of lines) {
      if (line.k === 'gave' && line.to === me && company.counts.has(id)) {
        const shares = line.of.reduce((sum, [, first, last]) => sum + last - first + 1, 0);
        news.push({ id, text: `🚀 ${called(line.by)} gave you ${shares} share${shares === 1 ? '' : 's'} of ${name}.` });
      }
    }
    news.push(...chiaNews(company));
    const canDecide = company.shares.has(me) && paysOn() !== null;
    for (const ask of asks) {
      const { id, k, by, who, state, sale } = ask;
      if (state === 'passed' && who === me && by !== me && k === 'hire') news.push({ id: `${id}+`, text: `🚀 The shares of ${name} made you a manager.` });
      if (state === 'passed' && who === me && by !== me && k === 'fire') news.push({ id: `${id}+`, text: `🚀 The shares of ${name} sent you off: you are no manager any more.` });
      if (canStillSay(company, ask, me)) news.push({ id, text: `🚀 ${name} asks its shareholders: ${askWords(k, called(who), sale)}? You have a vote, in VENTURES.` });
      else if (canDecide && canBeDecided(company, ask) && !ask.waits?.some(({ by: whose, at }) => whose === me && now - at < ON_ITS_WAY)) news.push({ id: `${id}=`, text: `🚀 Enough shares of ${name} say yes: ${askWords(k, called(who), sale)}? It is decided as soon as somebody with a share has that on Chia, in VENTURES.` });
      if (sale?.until) news.push(...saleNews(company, id, sale, now));
    }
    if (company.closes) news.push({ id: `${company.closes.id}+`, text: `🚀 The shares of ${name} close it on ${dayWords(company.closes.at)}. ${company.closes.who === me ? 'You have' : `${called(company.closes.who)} has`} what is left of it then.` });
    const mine = may.get(me);
    if (mine && mine.by !== me && !managers.some(({ who, from }) => who === me && from <= now)) {
      const can = rightsWords(mine);
      news.push({ id: mine.id, text: can ? `🚀 ${called(mine.by)} says what you may do in ${name}: ${can}.` : `🚀 ${called(mine.by)} took back what you could do in ${name}.` });
    }
    return news;
  });
}

/** What becomes of its shares on their way to Chia: for those who have some. */
function chiaNews({ name, founder, shares, chia, moving, going, hands }: Company): CompanyNews[] {
  const me = getIdentityPub();
  if (chia) return shares.has(me) ? [{ id: `${chia.id}+`, text: `🚀 The shares of ${name} are on Chia's test network now, as ${chia.code}.` }] : [];
  if (!moving || !shares.has(me) || !paysOn()) return [];
  const first = moving.goes[moving.goes.length - 1];
  if (hands.some(({ who }, i) => who === me && !going.has(i + 1))) return [{ id: `${first}>`, text: `🚀 The shares of ${name} are to go to Chia's test network, as ${moving.code}. Say in VENTURES if yours do, by ${dayWords(moving.until)}.` }];
  return founder === me && isEverybodys(moving) && !moving.moved && shares.size > 1 ? [{ id: `${first}=`, text: `🚀 Everybody who has shares of ${name} said yes: you can make them on Chia now, in VENTURES, by ${dayWords(moving.until)}.` }] : [];
}

export const dayWords = (at: number): string => new Date(at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** What its shareholders are asked. */
export function askWords(k: Ask['k'], who: string, sale: Sale | undefined): string {
  if (sale) return `shall ${sale.name} be sold to whoever bids most, for ${unitsWords(sale.good, sale.least)} at least`;
  return k === 'hire' ? `shall ${who} be a manager` : k === 'fire' ? `shall ${who} be no manager any more` : `shall the company be closed, and ${who} have what is left of it`;
}

/** What becomes of a sale that was decided: for those with a share in it, and those who bid. */
function saleNews({ name, shares, names }: Company, id: string, sale: Sale, now: number): CompanyNews[] {
  const me = getIdentityPub();
  const [best] = sale.bids;
  const turn = sale.taken ? null : turnAt(sale, now);
  const isIn = shares.has(me);
  if (sale.taken) return isIn && sale.taken.by !== me ? [{ id: `${id}=`, text: `🚀 ${sale.name} is sold to ${names.get(sale.taken.by) ?? 'Somebody'}, and is no longer a module of ${name}.` }] : [];
  if (turn?.by === me) return [{ id: `${id}>${turn.until}`, text: `🚀 ${sale.name} goes to you for ${unitsWords(sale.good, turn.units)}. Bring them there in crates and take it over by ${dayWords(turn.until)}, in VENTURES.` }];
  if (now > sale.until!) return [];
  if (best && best.by !== me && sale.bids.some(({ by }) => by === me)) return [{ id: best.id, text: `🚀 Somebody bids more than you for ${sale.name}: ${unitsWords(sale.good, best.units)}. You can bid until ${dayWords(sale.until!)}, in VENTURES.` }];
  return isIn ? [{ id: `${id}+`, text: `🚀 ${name} sells ${sale.name}. Everybody can bid until ${dayWords(sale.until!)}, in VENTURES.` }] : [];
}

const TOLD_KEY = 'ssf-company-told';
const TOLD_MAX = 500;
/** So many things are told at a time; of the others only how many there are. */
const TOLD_AT_ONCE = 4;
/** …each thing once. */
export function newsToTell(): CompanyNews[] {
  let told: string[];
  try {
    const all: unknown = JSON.parse(storage.getItem(TOLD_KEY) ?? '[]');
    told = Array.isArray(all) ? all.filter((id) => typeof id === 'string') : [];
  } catch {
    told = [];
  }
  const news = companyNews().filter(({ id }) => !told.includes(id) && !toldNow.has(id));
  if (!news.length) return [];
  for (const { id } of news) toldNow.add(id);
  try {
    storage.setItem(TOLD_KEY, JSON.stringify([...told, ...news.map(({ id }) => id)].slice(-TOLD_MAX)));
  } catch {
    /* for this session, then */
  }
  const more = news.length - TOLD_AT_ONCE;
  return more > 0 ? [...news.slice(0, TOLD_AT_ONCE), { id: '', text: `🚀 …and ${more} more about your companies, in VENTURES.` }] : news;
}
/** Where storage takes nothing. */
const toldNow = new Set<string>();
