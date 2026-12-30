/**
 * 🖋 The lines of a company's book (companyBook.ts): what each kind says, how one is signed, and what others name it by.
 *
 * Pure. Pinned by companyBook.test.ts.
 */

import { sha256 } from '@noble/hashes/sha256';
import { canonicalJson } from './chatSign';
import { isDeedKey } from './roomDeed';

const DAY = 24 * 60 * 60_000;
export const SHARES = 100;
/** How many of them have to say yes, of all there are. */
export const NEEDS = { hire: 51, fire: 51, sell: 67, close: 75 } as const;
/** So long a question stands. */
export const ASKED_FOR = 30 * DAY;
/** Units at most, in a bid or asked for: as much as twenty crates hold. */
export const MOST_BID = 1_000;
/** As long as a name may be, and all of a line. (One by which shares go to Chia names all that was ever decided.) */
export const NAME_MAX = 48;
const LINE_MAX = 16_000;
const GOES_MAX = 100_000;

/** What a manager can let somebody do in the company's modules, and with its crates (companyStores.ts). */
export const RIGHTS = [
  { right: 'build', name: 'BUILD', says: 'move and place things, run its shop, tables and racks, name the module, open its doors to ships and lock them' },
  { right: 'fly', name: 'FLY', says: 'take the helm' },
  { right: 'stores', name: 'STORES', says: 'take things out of its crates, wherever those are, up to so many units a day' },
] as const;
export type Right = (typeof RIGHTS)[number]['right'];
/** As much as a manager can let somebody take out in a day, units. */
export const MOST_A_DAY = 1_000;

// ── Lines ────────────────────────────────────────────────────────────────────

/** Shares, the first and the last number, and the line their signer had them by. */
export type Held = [had: string, first: number, last: number];

interface Word {
  v: 1;
  /** Whose word it is: their identity key. */
  by: string;
  /** When, by their clock. */
  at: number;
  sig: string;
}
interface InBook extends Word {
  /** The company: the id of its first line. */
  co: string;
}
/** …with these shares. Once they are on Chia they have no numbers any more (companyOnChia.ts). Then there are none in a
 *  question or a yes, and what counts is how many its signer's wallets hold. */
export interface Vote extends InBook {
  of: Held[];
}
/** Somebody founds a company. All shares are theirs, or `split` says whose they are, in order. */
export interface Made extends Word {
  k: 'made';
  name: string;
  /** What they are called. */
  as: string;
  /** So that no two have the same id. */
  salt: string;
  /** The company that was in the room's plain record before there were books (ventures.ts). */
  was?: string;
  split?: [to: string, shares: number, as: string][];
}
/** Shares go to somebody else. `said`: every line in which these said yes. */
export interface Gave extends Vote {
  k: 'gave';
  to: string;
  as: string;
  said: string[];
}
/** Shall `who` be a manager? Its signer's own shares say yes with it. */
export interface Hire extends Vote {
  k: 'hire';
  who: string;
  as: string;
}
/** Shall `who` be none any more? `ends`: what they are one by. `keeps`: what they let others do that stays. */
export interface Fire extends Vote {
  k: 'fire';
  who: string;
  as: string;
  ends: string[];
  keeps: string[];
}
/** Shall a module of the company's be sold, to whoever bids most units of this good, and no fewer than `least`?
 *  `deed`: the line of its deed by which it is the company's. */
export interface Sell extends Vote {
  k: 'sell';
  room: string;
  name: string;
  deed: string;
  good: string;
  least: number;
}
/** Shall the company be closed, and `who` have what is left of it? */
export interface Close extends Vote {
  k: 'close';
  who: string;
  as: string;
}
/** Yes, to that question. */
export interface Yes extends Vote {
  k: 'yes';
  to: string;
}
/** A manager says what `who` may do from now on. `from`: what they are a manager by. */
export interface Lets extends InBook {
  k: 'lets';
  who: string;
  as: string;
  may: Right[];
  /** Out of its stores, units a day, for who may do that. */
  day?: number;
  from: string;
}
/** The owner of a module lends it to the company, or takes it back. It stays theirs. `deed`: the line of its
 *  deed they have it by (roomDeed.ts), so that it ends when the module goes to somebody else. */
export interface Lent extends InBook {
  k: 'lent';
  room: string;
  name: string;
  deed: string;
  on: boolean;
}
/** The owner of a module gives it to the company, for good. `deed`: the line of its deed that does. */
export interface Brings extends InBook {
  k: 'brings';
  room: string;
  name: string;
  deed: string;
}
/** Anybody bids so many units for what is sold by the question `to`. */
export interface Bid extends InBook {
  k: 'bid';
  to: string;
  as: string;
  units: number;
}
/** A module that was the company's by that line of its deed is its signer's now, by that question. */
export interface Took extends InBook {
  k: 'took';
  to: string;
  deed: string;
}
/** A wallet's key, and its word that the shares in it are the signer's (ssf-p2p-node/src/chia_shares/proof.rs). */
interface Wallet {
  /** The network that it is on. */
  net: string;
  key: string;
  word: string;
}
/** A holder's shares go to their wallet on Chia, as soon as all of the company's do. */
export interface Goes extends Vote, Wallet {
  k: 'goes';
  /** What the shares are called there. */
  code: string;
  /** All that was decided by then, by the lines that said yes to it: no vote with numbered shares counts after that. */
  stands: string[];
}
/** The founder makes all of them on Chia, by these lines. */
export interface Moved extends InBook {
  k: 'moved';
  of: string[];
}
/** The signer has another wallet. It had a share at least after the block at that height. */
export interface Speaks extends InBook, Wallet {
  k: 'speaks';
  as: string;
  height: number;
}
/** That is decided, as these said yes, and by these lines they have their wallets. It counts once Chia has it, by what
 *  those wallets hold right after that block. */
export interface Done extends InBook {
  k: 'done';
  to: string;
  yes: string[];
  as: string[];
}
export type Line = Made | Gave | Hire | Fire | Sell | Close | Yes | Lets | Lent | Brings | Bid | Took | Goes | Moved | Speaks | Done;
export type Draft<L extends Line = Line> = L extends Line ? Omit<L, 'sig'> : never;
export type Question = Hire | Fire | Sell | Close;
const QUESTIONS: ReadonlySet<string> = new Set(Object.keys(NEEDS));
export const isQuestion = (line: Line | undefined): line is Question => line !== undefined && QUESTIONS.has(line.k);

const utf8 = new TextEncoder();
const base64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unsigned = ({ sig: _, ...draft }: Draft & { sig?: string }): object => draft;

export const lineBytes = (line: Draft): Uint8Array => utf8.encode(`ssf-company-line:v1\n${canonicalJson(unsigned(line))}`);
/** What others name it by, and where it lies in a room's data. */
export const lineId = (line: Draft): string => base64Url(sha256(utf8.encode(canonicalJson(unsigned(line)))));
export const signLine = <L extends Line>(draft: Draft<L>, sign: (bytes: Uint8Array) => string): L => ({ ...draft, sig: sign(lineBytes(draft)) }) as unknown as L;
export const companyOf = (line: Line): string => (line.k === 'made' ? lineId(line) : line.co);
/** Lines that a game hears of at once are to count in this order. */
export const byTime = ([a, x]: readonly [string, Line], [b, y]: readonly [string, Line]): number => x.at - y.at || (a < b ? -1 : a > b ? 1 : 0);

export const isText = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most;
export const isId = (value: unknown): value is string => typeof value === 'string' && isDeedKey(value);
export const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every(isId);
const isNumber = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= SHARES;
export const isUnits = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MOST_BID;
export const isPerDay = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MOST_A_DAY;
/** (In their order, so that none is in there twice.) */
export const isHeld = (value: unknown): value is Held[] =>
  Array.isArray(value) && value.length > 0
  && value.every((one, i) => Array.isArray(one) && one.length === 3 && isId(one[0]) && isNumber(one[1]) && isNumber(one[2]) && one[1] <= one[2] && (i === 0 || one[1] > value[i - 1][2]));
/** Of which there are none on Chia. */
const isVote = (value: unknown): value is Held[] => isHeld(value) || (Array.isArray(value) && !value.length);
/** A short name: three to five letters. (Which ones are free, only the chain says.) */
export const isCode = (value: unknown): value is string => typeof value === 'string' && /^[A-Z]{3,5}$/.test(value);
const isHex = (value: unknown, bytes: number): boolean => typeof value === 'string' && value.length === 2 * bytes && /^[0-9a-f]*$/.test(value);
const isWallet = ({ net, key, word }: Record<string, unknown>): boolean => isText(net, 32) && isHex(key, 48) && isHex(word, 96);
const isSome = (value: unknown): value is string[] => isIds(value) && value.length > 0 && value.length <= SHARES && new Set(value).size === value.length;
export const isSplit = (value: unknown): boolean =>
  Array.isArray(value) && value.every((one) => Array.isArray(one) && one.length === 3 && isId(one[0]) && isNumber(one[1]) && isText(one[2], NAME_MAX))
  && value.reduce((sum, [, shares]) => sum + shares, 0) === SHARES && new Set(value.map(([to]) => to)).size === value.length;

/** What each kind has to have beside what all have. */
const FITS: { [K in Line['k']]: (line: Record<string, unknown>) => boolean } = {
  made: ({ name, as, salt, was, split }) => isText(name, NAME_MAX) && name.trim() !== '' && isText(as, NAME_MAX) && isText(salt, 64) && (was === undefined || isText(was, 64)) && (split === undefined || isSplit(split)),
  gave: ({ to, as, of, said, by }) => isId(to) && to !== by && isText(as, NAME_MAX) && isHeld(of) && isIds(said),
  hire: ({ who, as, of }) => isId(who) && isText(as, NAME_MAX) && isVote(of),
  fire: ({ who, as, of, ends, keeps }) => isId(who) && isText(as, NAME_MAX) && isVote(of) && isIds(ends) && ends.length > 0 && isIds(keeps),
  yes: ({ to, of }) => isId(to) && isVote(of),
  lets: ({ who, as, may, day, from }) => isId(who) && isText(as, NAME_MAX) && isId(from) && Array.isArray(may) && may.length <= 16 && may.every((right) => isText(right, 16)) && (day === undefined || isPerDay(day)),
  sell: ({ room, name, deed, good, least, of }) => isText(room, 200) && isText(name, NAME_MAX) && isId(deed) && isText(good, 16) && isUnits(least) && isVote(of),
  close: ({ who, as, of }) => isId(who) && isText(as, NAME_MAX) && isVote(of),
  brings: ({ room, name, deed }) => isText(room, 200) && isText(name, NAME_MAX) && isId(deed),
  bid: ({ to, as, units }) => isId(to) && isText(as, NAME_MAX) && isUnits(units),
  took: ({ to, deed }) => isId(to) && isId(deed),
  lent: ({ room, name, deed, on }) => isText(room, 200) && isText(name, NAME_MAX) && isId(deed) && typeof on === 'boolean',
  goes: (line) => isHeld(line.of) && isIds(line.stands) && isCode(line.code) && isWallet(line),
  moved: ({ of }) => isSome(of),
  speaks: (line) => isWallet(line) && isText(line.as, NAME_MAX) && Number.isSafeInteger(line.height) && (line.height as number) > 0,
  done: ({ to, yes, as }) => isId(to) && isIds(yes) && yes.length < SHARES && isSome(as),
};
const KINDS = new Map(Object.entries(FITS));
/** (One of a kind that a later game knows is left as it is, and says nothing here.) */
export const isKnownKind = ({ k }: Line): boolean => KINDS.has(k);

/** A line as something written down has it; null for what is none. Whether its signature holds is not
 *  looked at. */
export function asLine(raw: unknown): Line | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const line = raw as Record<string, unknown>;
  if (line.v !== 1 || !isId(line.by) || !isText(line.sig, 100) || !Number.isSafeInteger(line.at) || (line.at as number) < 0) return null;
  if (!isText(line.k, 16) || (line.k !== 'made' && !isId(line.co))) return null;
  const fits = KINDS.get(line.k) ?? (() => true);
  try {
    return fits(line) && canonicalJson(line).length <= (line.k === 'goes' ? GOES_MAX : LINE_MAX) ? (raw as Line) : null;
  } catch {
    return null;
  }
}
