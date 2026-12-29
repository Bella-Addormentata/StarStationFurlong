/**
 * 📖 The book of a company: whose its shares are, what its shareholders decided, who its managers
 * are, and whom those let do what in its modules (Dorkmo's go of 2026-12-29, step 5 of the market
 * plan: "we could vote to give and take away property access and rights").
 *
 * A book is a heap of signed lines, and every game works out the same from the same lines, in
 * whatever order it heard of them. Nobody keeps the book for the others, and nobody's clock decides
 * anything that somebody else could be harmed by:
 *
 *  - The shares are numbered, 1 to 100. A line that gives some away names the ones it is about, and
 *    the line that its signer had each of them by. So the way of every share is a chain, as that of a
 *    room is (roomDeed.ts).
 *  - A share says yes to a question once, whoever has it: the yes stays when the share goes to
 *    somebody else, and they can't say it again with that one. Only a yes counts, against all 100
 *    shares and not against those that spoke up. So a count only grows, and two games that were out of
 *    touch come to the same result without anybody closing the vote.
 *  - Somebody who gave a share away could still sign a yes with it and date it back. So the line that
 *    gives it away names all that it had said by then, and nothing else counts from before.
 *  - In the same way a manager who was sent off could still sign what they let others do. So the
 *    question names what of theirs stays, and nothing else counts from then on.
 *
 * A module can be the company's own (roomDeed.ts `corp`). Then the shares decide alone whether it is sold,
 * and it goes to whoever bids most for it within a week, in the open. The shares can also close the
 * company: a week later whoever they named for that has all that is left of it, to share it out.
 *
 * Whoever bids highest has it, as far as their game had heard. Should it have missed a higher bid for more than
 * a day, it still counts that they took it, as they paid by then; but one who does so in their own turn comes first.
 *
 * What it can't settle: whoever signs the same share over to two others signed both. A game stays
 * with what it heard of first, and one that hears of both at once goes by the earlier one. Only
 * something that everybody reads the same could do better, such as shares on a blockchain, which is
 * step 7 of the plan. Until then shares are for friends.
 *
 * Shares are votes, and nothing else. What somebody may do in the company's modules is what a manager
 * lets them do. That is asked in companyBooks.ts, and by it in main.ts.
 *
 * Pure: no DOM, no docs, no network. Pinned by companyBook.test.ts, and with several games that are
 * out of touch by companyRandom.test.ts.
 */

import { sha256 } from '@noble/hashes/sha256';
import { canonicalJson } from './chatSign';
import { listed } from './ore';
import { peerName } from './peerName';
import { isDeedKey } from './roomDeed';

const DAY = 24 * 60 * 60_000;
export const SHARES = 100;
/** How many shares have to say yes, of all there are. */
export const NEEDS = { hire: 51, fire: 51, sell: 67, close: 75 } as const;
/** So long after it is decided, a manager is one: the others can still hear of it. (At once where
 *  every share said yes: there is nobody left to hear of it.) */
export const HIRED_AFTER = DAY;
/** So long everybody can bid for what is to be sold, once that is decided… */
export const BIDS_FOR = 7 * DAY;
/** …so much later the first of them can take it: a bid from a computer that was out of touch still gets around… */
export const BIDS_LATE = DAY;
/** …and so long each of them has for that, the highest bid first, for so many of them. */
export const TURN = 2 * DAY;
export const MOST_TURNS = 5;
/** Units at most, in a bid or asked for: as much as twenty crates hold. */
export const MOST_BID = 1_000;
/** So long after that is decided a company is closed. */
export const CLOSED_AFTER = 7 * DAY;
/** So long a question stands. */
export const ASKED_FOR = 30 * DAY;
/** …and so much longer it is kept, for whoever hears of a yes late. */
const KEPT_FOR = 7 * DAY;
/** Questions of one player's that count, within the time one stands. */
export const MOST_ASKS = 20;
/** A line from further ahead than this counts once it is due. */
const AHEAD = 60 * 60_000;
/** As long as a name may be, and all of a line. */
export const NAME_MAX = 48;
const LINE_MAX = 16_000;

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
/** …with these shares. */
interface Vote extends InBook {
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
export type Line = Made | Gave | Hire | Fire | Sell | Close | Yes | Lets | Lent | Brings | Bid | Took;
export type Draft<L extends Line = Line> = L extends Line ? Omit<L, 'sig'> : never;
type Question = Hire | Fire | Sell | Close;
const QUESTIONS: ReadonlySet<string> = new Set(Object.keys(NEEDS));

const utf8 = new TextEncoder();
const base64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unsigned = ({ sig: _, ...draft }: Draft & { sig?: string }): object => draft;

export const lineBytes = (line: Draft): Uint8Array => utf8.encode(`ssf-company-line:v1\n${canonicalJson(unsigned(line))}`);
/** What others name it by, and where it lies in a room's data. */
export const lineId = (line: Draft): string => base64Url(sha256(utf8.encode(canonicalJson(unsigned(line)))));
export const signLine = <L extends Line>(draft: Draft<L>, sign: (bytes: Uint8Array) => string): L => ({ ...draft, sig: sign(lineBytes(draft)) }) as unknown as L;
export const companyOf = (line: Line): string => (line.k === 'made' ? lineId(line) : line.co);

const isText = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most;
const isId = (value: unknown): value is string => typeof value === 'string' && isDeedKey(value);
const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every(isId);
const isNumber = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= SHARES;
const isUnits = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MOST_BID;
const isPerDay = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MOST_A_DAY;
const isHeld = (value: unknown): value is Held[] =>
  Array.isArray(value) && value.length > 0 && value.length <= SHARES && value.every((one) => Array.isArray(one) && one.length === 3 && isId(one[0]) && isNumber(one[1]) && isNumber(one[2]) && one[1] <= one[2]);
const isSplit = (value: unknown): boolean =>
  Array.isArray(value) && value.every((one) => Array.isArray(one) && one.length === 3 && isId(one[0]) && isNumber(one[1]) && isText(one[2], NAME_MAX))
  && value.reduce((sum, [, shares]) => sum + shares, 0) === SHARES && new Set(value.map(([to]) => to)).size === value.length;

/** What each kind has to have beside what all have. */
const FITS: { [K in Line['k']]: (line: Record<string, unknown>) => boolean } = {
  made: ({ name, as, salt, was, split }) => isText(name, NAME_MAX) && name.trim() !== '' && isText(as, NAME_MAX) && isText(salt, 64) && (was === undefined || isText(was, 64)) && (split === undefined || isSplit(split)),
  gave: ({ to, as, of, said, by }) => isId(to) && to !== by && isText(as, NAME_MAX) && isHeld(of) && isIds(said),
  hire: ({ who, as, of }) => isId(who) && isText(as, NAME_MAX) && isHeld(of),
  fire: ({ who, as, of, ends, keeps }) => isId(who) && isText(as, NAME_MAX) && isHeld(of) && isIds(ends) && ends.length > 0 && isIds(keeps),
  yes: ({ to, of }) => isId(to) && isHeld(of),
  lets: ({ who, as, may, day, from }) => isId(who) && isText(as, NAME_MAX) && isId(from) && Array.isArray(may) && may.length <= 16 && may.every((right) => isText(right, 16)) && (day === undefined || isPerDay(day)),
  sell: ({ room, name, deed, good, least, of }) => isText(room, 200) && isText(name, NAME_MAX) && isId(deed) && isText(good, 16) && isUnits(least) && isHeld(of),
  close: ({ who, as, of }) => isId(who) && isText(as, NAME_MAX) && isHeld(of),
  brings: ({ room, name, deed }) => isText(room, 200) && isText(name, NAME_MAX) && isId(deed),
  bid: ({ to, as, units }) => isId(to) && isText(as, NAME_MAX) && isUnits(units),
  took: ({ to, deed }) => isId(to) && isId(deed),
  lent: ({ room, name, deed, on }) => isText(room, 200) && isText(name, NAME_MAX) && isId(deed) && typeof on === 'boolean',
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
    return fits(line) && canonicalJson(line).length <= LINE_MAX ? (raw as Line) : null;
  } catch {
    return null;
  }
}

// ── What they come to ────────────────────────────────────────────────────────

/** Somebody who had a share, by which line, and the one that gave it away. */
interface Hand {
  had: string;
  who: string;
  gone?: [id: string, line: Gave];
}

export interface Manager {
  who: string;
  /** What they are one by: the question that was decided, or the company's first line. */
  id: string;
  /** From when on. */
  from: number;
}

export interface Ask {
  id: string;
  k: Question['k'];
  by: string;
  at: number;
  /** Whom it is about; '' where that is nobody. */
  who: string;
  /** `sell`: what is to be sold. */
  sale?: Sale;
  /** The numbers of the shares that said yes. */
  yes: ReadonlySet<number>;
  needs: number;
  /** When it was decided, by the dates of who said yes. */
  passed?: number;
  /** `open`: more can say yes. `over`: the time was up. */
  state: 'open' | 'passed' | 'over';
}

/** A module that is sold, or would be. */
export interface Sale extends Pick<Sell, 'room' | 'name' | 'deed' | 'good' | 'least'> {
  /** The highest first, one of each who bids. Those that are too low for a turn are left out, but for that of who took it. */
  bids: readonly (Pick<Bid, 'by' | 'at' | 'units'> & { id: string })[];
  /** When the bids are over; undefined as long as it isn't decided. */
  until?: number;
  /** Who took it, when, and by which line. */
  taken?: { id: string; by: string; at: number };
}

/** Whose turn it is at that time to take what is sold, for how many units, and until when. */
export function turnAt({ bids, until }: Pick<Sale, 'bids' | 'until'>, at: number): { by: string; units: number; until: number } | null {
  if (until === undefined) return null;
  const nth = Math.floor((at - until - BIDS_LATE) / TURN);
  const bid = nth < MOST_TURNS ? (bids[nth] as Sale['bids'][number] | undefined) : undefined;
  return bid ? { by: bid.by, units: bid.units, until: until + BIDS_LATE + (nth + 1) * TURN } : null;
}
/** When the last turn is over. */
const saleEnds = ({ bids, until = Infinity }: Pick<Sale, 'bids' | 'until'>): number => until + BIDS_LATE + Math.min(bids.length, MOST_TURNS) * TURN;
/** Can they take it at that time? 2 in their own turn. 1 for anybody else who bid: a game that was out of touch when a
 *  higher bid came in takes it for its player's turn, and they have paid then. That counts where nobody did it in
 *  theirs, or some games would have it as sold and others not, for good. */
function mayTakeIt(sale: Pick<Sale, 'bids' | 'until'>, key: string, at: number): 0 | 1 | 2 {
  if (turnAt(sale, at)?.by === key) return 2;
  return at >= sale.until! + BIDS_LATE && at < saleEnds(sale) && sale.bids.some(({ by }) => by === key) ? 1 : 0;
}
/** Is it being sold: can somebody still bid for it, or take it? */
export const isSelling = (sale: Sale, now: number): boolean => sale.until !== undefined && !sale.taken && now < saleEnds(sale);

/** A module that is the company's own, or was. */
export interface Owned {
  room: string;
  name: string;
  /** Who brought it, and when. */
  by: string;
  at: number;
  /** The line of its deed by which it is the company's. */
  deed: string;
  /** Who has it now, and since when. */
  gone?: { to: string; at: number };
}

export interface Lending {
  room: string;
  name: string;
  by: string;
  at: number;
  deed: string;
  on: boolean;
}

/** What somebody may do, by the last word of a manager on them, and which line that is. */
export interface Allowed {
  rights: readonly Right[];
  /** Units a day out of its stores: 0 without that right. */
  day: number;
  id: string;
  by: string;
  from: string;
  at: number;
}

export interface Company {
  id: string;
  name: string;
  founder: string;
  foundedAt: number;
  was?: string;
  /** How many shares each has, most first. */
  shares: ReadonlyMap<string, number>;
  /** What everybody in the book was called last. */
  names: ReadonlyMap<string, string>;
  /** …now, and those who will be, soonest last. */
  managers: readonly Manager[];
  /** What others may do. */
  may: ReadonlyMap<string, Allowed>;
  /** The latest first. */
  asks: readonly Ask[];
  /** The last word on each module by each who lent one. */
  lent: readonly Lending[];
  /** Its own modules, and those that were. */
  owns: readonly Owned[];
  /** Who has what is left of it, from when on. */
  closes?: { id: string; who: string; at: number };
  /** The lines that all of this comes from: a game keeps these and passes them on. */
  counts: ReadonlySet<string>;
  /** Where each share is now, by its number less one. */
  hands: readonly Hand[];
  /** Which shares said yes in which line. */
  said: ReadonlyMap<string, { by: string; of: ReadonlySet<number> }>;
}

function* numbersIn(of: readonly Held[]): Generator<[had: string, n: number]> {
  for (const [had, first, last] of of) for (let n = first; n <= last; n += 1) yield [had, n];
}

/** The hands that each share went through. */
function handsOf(co: string, { by, split = [[by, SHARES, '']] }: Made, lines: ReadonlyMap<string, Line>): Hand[][] {
  const gifts = new Map<string, [id: string, line: Gave][]>();
  for (const [id, line] of lines) {
    if (line.k !== 'gave') continue;
    for (const [had, n] of numbersIn(line.of)) {
      const key = `${had}:${n}`;
      const more = gifts.get(key);
      if (more) more.push([id, line]);
      else gifts.set(key, [[id, line]]);
    }
  }
  const first = split.flatMap(([to, shares]) => Array.from({ length: shares }, () => to));
  return first.map((to, i) => {
    const hands: Hand[] = [{ had: co, who: to }];
    // (No line can name one that names it, so there is an end to this.)
    for (let hand = hands[0]; ; hand = hands[hands.length - 1]) {
      const gone = gifts.get(`${hand.had}:${i + 1}`)?.find(([, line]) => line.by === hand.who);
      if (!gone) return hands;
      hand.gone = gone;
      hands.push({ had: gone[0], who: gone[1].to });
    }
  });
}

/** What the book of company `co` says at the time `now`; null without its first line.
 *
 *  `heard`: all of its lines by their ids, signed as they say, in the order this game heard of them: of two
 *  that give the same share away, the one before the other counts. (Those that come at once, sorted `byTime`.)
 *
 *  `then`: who managed it at that time, who might do what, and what was lent to it, by the dates of the lines. Which
 *  of those are good is told by all that was heard since: or somebody who was sent off could write a line with a
 *  date from before. */
export function readBook(co: string, heard: ReadonlyMap<string, Line>, now: number, then?: number): Company | null {
  const isBy = (at: number): boolean => then === undefined || at <= then;
  const made = heard.get(co);
  if (made?.k !== 'made') return null;
  const lines = new Map([...heard].filter(([id, line]) => line.at <= now + AHEAD && (id === co || (line.k !== 'made' && line.co === co))));
  const counts = new Set([co]);

  const ways = handsOf(co, made, lines);
  const hands = ways.map((way) => way[way.length - 1]);
  for (const way of ways) for (const { gone } of way) if (gone) counts.add(gone[0]);

  // Which shares say yes in this line: its signer had them, and gave none away without a word of it.
  const said = new Map<string, { by: string; of: ReadonlySet<number> }>();
  const speaks = (id: string, { by, of }: Vote): ReadonlySet<number> => {
    const good = new Set<number>();
    for (const [had, n] of numbersIn(of)) {
      const hand = ways[n - 1].find((one) => one.had === had && one.who === by);
      if (hand && (!hand.gone || hand.gone[1].said.includes(id))) good.add(n);
    }
    if (good.size) said.set(id, { by, of: good });
    return good;
  };

  // What is sold by a question that was decided at that time, and who bid for it in time.
  const answers = new Map<string, [id: string, line: Bid | Took][]>();
  for (const [id, line] of lines) if (line.k === 'bid' || line.k === 'took') answers.set(line.to, [...(answers.get(line.to) ?? []), [id, line]]);
  const saleBy = (ask: string, { room, name, deed, good, least }: Sell, decided?: number): Sale => {
    const sale = { room, name: peerName(name, NAME_MAX, 'Module'), deed, good, least };
    if (decided === undefined) return { ...sale, bids: [] };
    const until = decided + BIDS_FOR;
    const theirs = (answers.get(ask) ?? []).sort(byTime);
    const best = new Map<string, Sale['bids'][number]>();
    for (const [id, line] of theirs) {
      if (line.k !== 'bid' || line.units < least || line.at < decided || line.at > until || line.units <= (best.get(line.by)?.units ?? 0)) continue;
      best.set(line.by, { id, by: line.by, at: line.at, units: line.units });
    }
    const bids = [...best.values()].sort((a, b) => b.units - a.units || a.at - b.at || (a.id < b.id ? -1 : 1));
    const how = ([, { by, at }]: [string, Bid | Took]): number => mayTakeIt({ bids, until }, by, at);
    const [took] = theirs.filter((one) => one[1].k === 'took' && one[1].deed === deed && how(one)).sort((a, b) => how(b) - how(a));
    const taken = took && { id: took[0], by: took[1].by, at: took[1].at };
    return { ...sale, bids: bids.filter(({ by }, i) => i < MOST_TURNS || by === taken?.by), until, ...(taken && { taken }) };
  };

  // What was asked, and who said yes in time.
  const yeses = new Map<string, [id: string, line: Yes][]>();
  for (const [id, line] of lines) if (line.k === 'yes') yeses.set(line.to, [...(yeses.get(line.to) ?? []), [id, line]]);
  const asked = [...lines].filter((one): one is [string, Question] => QUESTIONS.has(one[1].k)).sort(byTime);
  const asks: Ask[] = [];
  const passed: { id: string; line: Question; from: number }[] = [];
  const times = new Map<string, number[]>();
  for (const [id, line] of asked) {
    const own = speaks(id, line);
    if (!own.size) continue;
    const before = times.get(line.by) ?? [];
    times.set(line.by, [...before, line.at]);
    if (before.filter((at) => at > line.at - ASKED_FOR).length >= MOST_ASKS) continue;
    const when = new Map([...own].map((n) => [n, line.at]));
    const spoke = [id];
    for (const [yes, word] of (yeses.get(id) ?? []).sort(byTime)) {
      if (word.at > line.at + ASKED_FOR) continue;
      const fresh = [...speaks(yes, word)].filter((n) => !when.has(n));
      if (fresh.length) spoke.push(yes); // (one that adds nothing isn't kept, or there would be no end to them)
      for (const n of fresh) when.set(n, word.at);
    }
    const needs = NEEDS[line.k];
    const sorted = [...when.values()].sort((a, b) => a - b);
    const at = sorted[needs - 1] as number | undefined;
    const isOver = at === undefined && now > line.at + ASKED_FOR;
    if (isOver && now > line.at + ASKED_FOR + KEPT_FOR) continue;
    const sale = line.k === 'sell' ? saleBy(id, line, at) : undefined;
    if (sale && !sale.taken && now > saleEnds(sale) + KEPT_FOR) continue; // (nobody took it)
    for (const one of spoke) counts.add(one);
    for (const bid of sale?.bids ?? []) counts.add(bid.id);
    asks.push({
      id, k: line.k, by: line.by, at: line.at, who: line.k === 'sell' ? '' : line.who, ...(sale && { sale }),
      yes: new Set(when.keys()), needs, passed: at, state: at !== undefined ? 'passed' : isOver ? 'over' : 'open',
    });
    if (at !== undefined) passed.push({ id, line, from: line.k === 'hire' ? Math.min(at + HIRED_AFTER, sorted[SHARES - 1] ?? Infinity) : line.k === 'close' ? at + CLOSED_AFTER : at });
  }

  // Who manages it: the founder, and whom the shares appointed, until they send them off.
  const all = new Map<string, Manager>([[co, { who: made.by, id: co, from: made.at }]]);
  for (const { id, line, from } of passed) if (line.k === 'hire') all.set(id, { who: line.who, id, from });
  /** Those who were sent off by then, and of all who ever were, what stays good of what they let others do. */
  const gone = new Set<string>();
  const ended = new Map<string, ReadonlySet<string>[]>();
  // Once it is closed, whoever they named for that: nobody else manages it, and nothing stands of what those let others do.
  const closing = passed.filter(({ line }) => line.k === 'close').sort((a, b) => a.from - b.from || (a.id < b.id ? -1 : 1))[0] as { id: string; line: Close; from: number } | undefined;
  const closes = closing && { id: closing.id, who: closing.line.who, at: closing.from };
  if (closes && (then ?? now) >= closes.at) {
    for (const [id, { from }] of all) {
      if (from >= closes.at) continue;
      gone.add(id);
      ended.set(id, [new Set()]);
    }
    all.set(closes.id, { who: closes.who, id: closes.id, from: closes.at });
  }
  for (const { line, from } of passed) {
    if (line.k !== 'fire') continue;
    const keeps = new Set(line.keeps);
    for (const id of line.ends) {
      if (all.get(id)?.who !== line.who) continue;
      ended.set(id, [...(ended.get(id) ?? []), keeps]);
      if (isBy(from)) gone.add(id);
    }
  }

  // What they let others do.
  const may = new Map<string, Allowed>();
  const isManagers = ({ by, from, at }: Lets): boolean => all.get(from)?.who === by && at >= all.get(from)!.from;
  const lets = [...lines].filter((one): one is [string, Lets] => one[1].k === 'lets' && isManagers(one[1])).sort(byTime);
  const isKept = ([id, { from }]: [string, Lets]): boolean => (ended.get(from) ?? []).every((keeps) => keeps.has(id));
  /** When the last word on each was that stays good. What was said of them before that was good, too, until then: as a
   *  manager is sent off only the last one is named. */
  const lastWord = new Map(lets.filter(isKept).map(([, { who, at }]) => [who, at]));
  for (const one of lets) {
    const [id, line] = one;
    if (!isKept(one) && !(line.at < lastWord.get(line.who)!)) continue;
    counts.add(id);
    if (!isBy(line.at)) continue;
    const rights = RIGHTS.map(({ right }) => right).filter((right) => line.may.includes(right) && (right !== 'stores' || line.day !== undefined));
    may.set(line.who, { rights, day: rights.includes('stores') ? line.day! : 0, id, by: line.by, from: line.from, at: line.at });
  }

  // The modules that somebody who has to do with the company lent to it.
  const known = new Set([...ways.flatMap((way) => way.map(({ who }) => who)), ...[...all.values()].map(({ who }) => who)]);
  const lent = new Map<string, [id: string, lending: Lending]>();
  for (const [id, { k, ...line }] of [...lines].filter((one): one is [string, Lent] => one[1].k === 'lent' && known.has(one[1].by) && isBy(one[1].at)).sort(byTime)) {
    const key = `${line.by}:${line.room}`;
    lent.delete(key); // so that the last word comes last
    lent.set(key, [id, { room: line.room, name: peerName(line.name, NAME_MAX, 'Module'), by: line.by, at: line.at, deed: line.deed, on: line.on }]);
  }
  for (const [id] of lent.values()) counts.add(id);

  // …and those that somebody gave it, until they were sold, or the company closed.
  const owns = new Map<string, Owned>();
  for (const [id, line] of [...lines].sort(byTime)) {
    if (line.k !== 'brings' || !known.has(line.by) || owns.has(line.deed) || !isBy(line.at)) continue;
    counts.add(id);
    owns.set(line.deed, { room: line.room, name: peerName(line.name, NAME_MAX, 'Module'), by: line.by, at: line.at, deed: line.deed });
  }
  const took = [
    ...asks.flatMap(({ sale }) => (sale?.taken ? [{ ...sale.taken, deed: sale.deed }] : [])),
    ...(closes ? answers.get(closes.id) ?? [] : []).flatMap(([id, line]) => (line.k === 'took' && line.by === closes!.who && line.at >= closes!.at ? [{ id, by: line.by, at: line.at, deed: line.deed }] : [])),
  ];
  for (const { id, by, at, deed } of took.sort((a, b) => a.at - b.at)) {
    counts.add(id);
    const module = owns.get(deed);
    if (module) module.gone ??= { to: by, at };
  }

  const names = new Map<string, string>();
  const called = (key: string, as: string): void => void names.set(key, peerName(as, NAME_MAX, names.get(key) ?? 'Unknown-Clone'));
  for (const [to, , as] of made.split ?? []) called(to, as);
  for (const [id, line] of [...lines].sort(byTime)) {
    if (!counts.has(id)) continue;
    if (line.k === 'gave') called(line.to, line.as);
    else if (line.k === 'bid') called(line.by, line.as);
    else if ('who' in line) called(line.who, line.as);
  }
  called(made.by, made.as); // by their own word

  const shares = new Map<string, number>();
  for (const { who } of hands) shares.set(who, (shares.get(who) ?? 0) + 1);
  return {
    id: co,
    name: peerName(made.name, NAME_MAX, 'Company'),
    founder: made.by,
    foundedAt: made.at,
    was: made.was,
    shares: new Map([...shares].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))),
    names,
    managers: [...all.values()].filter(({ id }) => !gone.has(id)).sort((a, b) => a.from - b.from),
    may,
    asks: asks.reverse(),
    lent: [...lent.values()].map(([, lending]) => lending),
    owns: [...owns.values()],
    ...(closes && { closes }),
    counts,
    hands,
    said,
  };
}

/** Lines that a game hears of at once are to count in this order. */
export const byTime = ([a, x]: readonly [string, Line], [b, y]: readonly [string, Line]): number => x.at - y.at || (a < b ? -1 : a > b ? 1 : 0);

/** What they are a manager by, if they are one now. */
export const managerOf = ({ managers }: Company, key: string, now: number): Manager | undefined => managers.find(({ who, from }) => who === key && from <= now);

/** May they do this in the company's modules? A manager may do all there is. */
export const mayDo = (company: Company, key: string, right: Right, now: number): boolean =>
  managerOf(company, key, now) !== undefined || (company.may.get(key)?.rights.includes(right) ?? false);

/** How many units they may take out of its stores in a day: there is no end to that for a manager. */
export const mayTakeADay = (company: Company, key: string, now: number): number => (managerOf(company, key, now) ? Infinity : company.may.get(key)?.day ?? 0);

/** "BUILD and STORES (50 units a day)"; '' for nothing at all. */
export const rightsWords = ({ rights, day }: Pick<Allowed, 'rights' | 'day'>): string =>
  listed(RIGHTS.filter(({ right }) => rights.includes(right)).map(({ right, name }) => (right === 'stores' ? `${name} (${day} ${day === 1 ? 'unit' : 'units'} a day)` : name)));

/** Do they have to do with it: a share, or something that they manage or may do? */
export const isIn = ({ shares, managers, may }: Company, key: string): boolean =>
  shares.has(key) || managers.some(({ who }) => who === key) || (may.get(key)?.rights.length ?? 0) > 0;

/** Is it closed? */
export const isClosed = ({ closes }: Company, now: number): boolean => closes !== undefined && now >= closes.at;
/** Can they lend it a module, or give it one? Its shareholders and managers can. The book passes over what others say. */
export const canBring = (company: Company, key: string, now: number): boolean =>
  !isClosed(company, now) && (company.shares.has(key) || managerOf(company, key, now) !== undefined);

/** Who keeps the company's own module for it: whoever brought it there, or else who has been a manager for longest.
 *  (With no manager at all, whoever brought it.) */
export function keeperOf({ managers }: Company, brought: string, now: number): string {
  const all = managers.filter(({ from }) => from <= now);
  return all.some(({ who }) => who === brought) ? brought : all[0]?.who ?? brought;
}

/** Can they take the module over that is the company's by the line `deed`, at that time: as it was sold to them by
 *  the question `ask`, or the company is closed by it, and they have what is left? 0 for no; of two who can, the one
 *  with more has it. */
export function isTheirs({ asks, closes }: Company, ask: string, deed: string, key: string, at: number): 0 | 1 | 2 {
  if (closes?.id === ask) return closes.who === key && at >= closes.at ? 2 : 0;
  const sale = asks.find(({ id }) => id === ask)?.sale;
  return sale?.until && sale.deed === deed ? mayTakeIt(sale, key, at) : 0;
}

export const openAsk = ({ asks }: Company, k: Question['k'], who: string): Ask | undefined => asks.find((ask) => ask.state === 'open' && ask.k === k && ask.who === who);

// ── Writing in it ────────────────────────────────────────────────────────────

/** Whose word it is, and when. */
export interface Me {
  key: string;
  now: number;
}
/** A line that is still to be signed, or why there is none. */
export type Written<L extends Line> = { line: Draft<L> } | { error: string };

export const isWritten = <L extends Line>(written: Written<L>): written is { line: Draft<L> } => 'line' in written;

const cut = (name: string): string => peerName(name, NAME_MAX, 'Unknown-Clone').slice(0, NAME_MAX);

/** `before`: the company was in the room's plain record, with these shareholders (ventures.ts). */
export function found({ key, now }: Me, as: string, name: string, salt: string, before?: { was: string; split: [to: string, shares: number, as: string][] }): Written<Made> {
  const called = peerName(name, NAME_MAX, '').slice(0, NAME_MAX).trim();
  if (!called) return { error: 'The company needs a name.' };
  const split = before?.split.map(([to, shares, who]): [string, number, string] => [to, shares, cut(who)]);
  if (split && !isSplit(split)) return { error: `Its record doesn't say whose all ${SHARES} shares are.` };
  return { line: { v: 1, k: 'made', by: key, at: now, name: called, as: cut(as), salt, ...(before && { was: before.was, split }) } };
}

const heldOf = ({ hands }: Company, numbers: Iterable<number>): Held[] => {
  const held: Held[] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const { had } = hands[n - 1];
    const last = held[held.length - 1];
    if (last?.[0] === had && last[2] === n - 1) last[2] = n;
    else held.push([had, n, n]);
  }
  return held;
};
const sharesOf = ({ hands }: Company, key: string): number[] => hands.flatMap(({ who }, i) => (who === key ? [i + 1] : []));
/** Never before what it names, whatever this computer's clock says. */
const after = (now: number, ...times: (number | undefined)[]): number => Math.max(now, ...times.map((at) => (at ?? -1) + 1));

/** `chance`: a number in [0, 1). The shares are taken from there on in the player's row: so two computers of theirs
 *  that are out of touch hardly give the same ones away. */
export function giveShares(company: Company, { key, now }: Me, to: string, as: string, shares: number, chance: number): Written<Gave> {
  const mine = sharesOf(company, key);
  if (!isId(to) || to === key) return { error: 'Pick who gets them.' };
  if (!Number.isInteger(shares) || shares < 1) return { error: 'Say how many, in whole shares.' };
  if (shares > mine.length) return { error: mine.length ? `You have ${mine.length} share${mine.length === 1 ? '' : 's'}.` : 'You have no shares in it.' };
  const from = Math.floor(chance * mine.length);
  const given = new Set([...mine.slice(from), ...mine.slice(0, from)].slice(0, shares));
  const said = [...company.said].filter(([, one]) => one.by === key && [...one.of].some((n) => given.has(n))).map(([id]) => id);
  return { line: { v: 1, k: 'gave', co: company.id, by: key, at: now, to, as: cut(as), of: heldOf(company, given), said } };
}

export function sayYes(company: Company, { key, now }: Me, { id, yes, state, at, sale }: Ask): Written<Yes> {
  if (state !== 'open') return { error: state === 'over' ? 'The time for this is up.' : 'This is decided.' };
  if (sale && company.asks.some((one) => one.sale?.deed === sale.deed && isSelling(one.sale, now))) return { error: 'It is being sold already.' };
  const more = sharesOf(company, key).filter((n) => !yes.has(n));
  if (!more.length) return { error: company.shares.has(key) ? 'All of your shares have said yes to this.' : 'Only shares have a vote, and you have none in it.' };
  return { line: { v: 1, k: 'yes', co: company.id, by: key, at: after(now, at), to: id, of: heldOf(company, more) } };
}

/** …or the question, where nobody has asked it yet. */
function ask<Q extends Question>(company: Company, me: Me, open: Ask | undefined, line: (of: Held[]) => Draft<Q>): Written<Q | Yes> {
  if (open) return sayYes(company, me, open);
  const mine = sharesOf(company, me.key);
  if (!mine.length) return { error: 'Only shares have a vote, and you have none in it.' };
  const lately = company.asks.filter(({ by, at }) => by === me.key && at > me.now - ASKED_FOR);
  if (lately.length >= MOST_ASKS) return { error: `You have asked ${MOST_ASKS} things in ${ASKED_FOR / DAY} days. That is the most.` };
  return { line: line(heldOf(company, mine)) as Draft<Q | Yes> };
}

export function askToHire(company: Company, me: Me, who: string, as: string): Written<Hire | Yes> {
  if (!isId(who)) return { error: 'Pick who it is.' };
  if (company.managers.some((manager) => manager.who === who)) return { error: 'They are a manager.' };
  return ask<Hire>(company, me, openAsk(company, 'hire', who), (of) => ({ v: 1, k: 'hire', co: company.id, by: me.key, at: me.now, who, as: cut(as), of }));
}

export function askToFire(company: Company, me: Me, who: string): Written<Fire | Yes> {
  const ends = company.managers.filter((manager) => manager.who === who).map(({ id }) => id);
  if (!ends.length) return { error: 'They are no manager.' };
  const keeps = [...company.may.values()].filter(({ from }) => ends.includes(from)).map(({ id }) => id);
  const as = cut(company.names.get(who) ?? '');
  return ask<Fire>(company, me, openAsk(company, 'fire', who), (of) => ({ v: 1, k: 'fire', co: company.id, by: me.key, at: me.now, who, as, ends, keeps, of }));
}

/** `day`: units out of its stores, where they may do that. */
export function letDo(company: Company, { key, now }: Me, who: string, as: string, may: readonly Right[], day = 0): Written<Lets> {
  const manager = managerOf(company, key, now);
  if (!manager) return { error: 'Only a manager can say that.' };
  if (!isId(who)) return { error: 'Pick who it is.' };
  const isStores = may.includes('stores');
  if (isStores && !isPerDay(day)) return { error: `Say how many units a day, ${MOST_A_DAY} at most.` };
  return { line: { v: 1, k: 'lets', co: company.id, by: key, at: after(now, company.may.get(who)?.at), who, as: cut(as), may: [...may], ...(isStores && { day }), from: manager.id } };
}

export function lend(company: Company, { key, now }: Me, room: string, name: string, deed: string, on: boolean): Written<Lent> {
  if (on && !canBring(company, key, now)) return { error: 'Only its shareholders and managers can lend it a module.' };
  const last = company.lent.find((one) => one.by === key && one.room === room);
  return { line: { v: 1, k: 'lent', co: company.id, by: key, at: after(now, last?.at), room, name: cut(name), deed, on } };
}

/** The module is the company's already, by the line `deed` of its deed. */
export function bring({ id }: Company, { key, now }: Me, room: string, name: string, deed: string): Written<Brings> {
  return { line: { v: 1, k: 'brings', co: id, by: key, at: now, room, name: cut(name), deed } };
}

const units = (value: number): string => `Say how many, in whole units, ${value} at least and ${MOST_BID} at most.`;

export function askToSell(company: Company, me: Me, { room, name, deed, gone }: Owned, good: string, least: number): Written<Sell | Yes> {
  if (gone) return { error: 'It is no longer the company\'s.' };
  if (company.asks.some(({ sale }) => sale?.deed === deed && isSelling(sale, me.now))) return { error: 'It is being sold already.' };
  if (!good) return { error: 'Pick what is to be paid with.' };
  if (!isUnits(least)) return { error: units(1) };
  const same = company.asks.find(({ state, sale }) => state === 'open' && sale?.deed === deed && sale.good === good && sale.least === least);
  return ask<Sell>(company, me, same, (of) => ({ v: 1, k: 'sell', co: company.id, by: me.key, at: me.now, room, name, deed, good, least, of }));
}

export function askToClose(company: Company, me: Me, who: string, as: string): Written<Close | Yes> {
  if (company.closes) return { error: 'That is decided.' };
  if (!isId(who)) return { error: 'Pick who has what is left of it.' };
  return ask<Close>(company, me, openAsk(company, 'close', who), (of) => ({ v: 1, k: 'close', co: company.id, by: me.key, at: me.now, who, as: cut(as), of }));
}

export function bidFor(company: Company, { key, now }: Me, as: string, { id, sale, passed }: Ask, bid: number): Written<Bid> {
  if (!sale?.until || now > sale.until) return { error: sale?.until ? 'The bids are over.' : 'It is not for sale.' };
  const [best] = sale.bids;
  const least = Math.max(sale.least, (best?.units ?? 0) + 1);
  if (best?.by === key) return { error: 'Yours is the highest bid.' };
  if (!isUnits(bid) || bid < least) return { error: units(least) };
  return { line: { v: 1, k: 'bid', co: company.id, by: key, at: Math.max(now, passed!), to: id, as: cut(as), units: bid } };
}

/** The module that was the company's by the line `deed` is theirs by its deed already. */
export function took({ id }: Company, { key, now }: Me, to: string, deed: string): Written<Took> {
  return { line: { v: 1, k: 'took', co: id, by: key, at: now, to, deed } };
}
