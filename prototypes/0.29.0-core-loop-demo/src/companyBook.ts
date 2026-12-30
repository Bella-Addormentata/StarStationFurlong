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

import { handsOf, numbersIn, type Hand } from './companyHands';
import {
  ASKED_FOR, MOST_A_DAY, MOST_BID, NAME_MAX, NEEDS, RIGHTS, SHARES, byTime, isId, isPerDay, isQuestion, isSplit, isUnits,
  isCode, type Bid, type Brings, type Close, type Done, type Draft, type Fire, type Gave, type Goes, type Held, type Hire, type Lent, type Lets, type Line, type Made, type Moved, type Question, type Right, type Sell,
  type Speaks, type Took, type Vote, type Yes,
} from './companyLines';
import { ChainReader, GOES_FOR, ON_ITS_WAY, UNITS, type Answers, type Doubt, type Moving, type OnChia, type Question as ToAsk } from './companyOnChia';
import { listed } from './ore';
import { peerName } from './peerName';

export * from './companyLines';

const DAY = 24 * 60 * 60_000;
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
/** So long after that is decided a company is closed. */
export const CLOSED_AFTER = 7 * DAY;
/** So much longer than it stands a question is kept, for whoever hears of a yes late. */
const KEPT_FOR = 7 * DAY;
/** Questions of one player's that count, within the time one stands. */
export const MOST_ASKS = 20;
/** A line from further ahead than this counts once it is due. */
const AHEAD = 60 * 60_000;

// ── What they come to ────────────────────────────────────────────────────────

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
  /** Who said yes, by which lines. */
  spoke: readonly (readonly [who: string, line: string])[];
  /** The numbers of the shares that did. On Chia they have none… */
  yes: ReadonlySet<number>;
  /** …and what counts is how many are in the wallets of those who did: now, or right after it was decided. */
  count: number;
  needs: number;
  /** When it was decided, by the dates of who said yes, or by the block that Chia has it in. */
  passed?: number;
  /** On Chia: somebody signed that it is decided, by this line and at that time, and Chia doesn't have it yet. */
  waits?: { line: string; at: number };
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
  /** Where each share is now, by its number less one. There are none once they are on Chia. */
  hands: readonly Hand[];
  /** Which shares said yes in which line. */
  said: ReadonlyMap<string, { by: string; of: ReadonlySet<number> }>;
  /** Its shares are on Chia (companyOnChia.ts)… */
  chia?: OnChia;
  /** …or are to go there… */
  moving?: Moving;
  /** …and those with these numbers wait for it until then: they can't be given away or say yes meanwhile. */
  going: ReadonlyMap<number, number>;
  /** They are on Chia, or may still come there… */
  mayBeThere: boolean;
  /** …and this game can't tell how things stand there: what it says here is the last that it knows. */
  unread: boolean;
  /** What speaks against it, for whoever thinks of buying shares in it. */
  doubts: readonly Doubt[];
  /** What it takes to know more, from Chia. */
  asked: readonly ToAsk[];
}

/** What the book of company `co` says at the time `now`; null without its first line.
 *
 *  `heard`: all of its lines by their ids, signed as they say, in the order this game heard of them: of two
 *  that give the same share away, the one before the other counts. (Those that come at once, sorted `byTime`.)
 *
 *  `then`: who managed it at that time, who might do what, and what was lent to it, by the dates of the lines. Which
 *  of those are good is told by all that was heard since: or somebody who was sent off could write a line with a
 *  date from before.
 *
 *  `fromChia`: what this game has read there of it. */
export function readBook(co: string, heard: ReadonlyMap<string, Line>, now: number, then?: number, fromChia?: Answers): Company | null {
  const isBy = (at: number): boolean => then === undefined || at <= then;
  const made = heard.get(co);
  if (made?.k !== 'made') return null;
  const lines = new Map([...heard].filter(([id, line]) => line.at <= now + AHEAD && (id === co || (line.k !== 'made' && line.co === co))));
  const counts = new Set([co]);
  const chain = new ChainReader(co, made, lines, now, fromChia);
  const { founding } = chain;

  const ways = founding?.ways ?? handsOf(co, made, lines);
  const hands = founding ? [] : ways.map((way) => way[way.length - 1]);
  for (const way of ways) for (const { gone } of way) if (gone) counts.add(gone[0]);
  for (const id of founding?.stands ?? []) if (lines.has(id)) counts.add(id);
  // (Whoever can't tell whether they count keeps them for those who can.)
  if (chain.unread) for (const id of [...lines].filter(([, line]) => isOfChia(line)).sort(byTime).slice(-MOST_KEPT)) counts.add(id[0]);

  // Which shares say yes in this line: its signer had them, and gave none away without a word of it. (Once they are on
  // Chia only what was decided before.)
  const said = new Map<string, { by: string; of: ReadonlySet<number> }>();
  const speaks = (id: string, { by, of }: Vote): ReadonlySet<number> => {
    const good = new Set<number>();
    if (founding && !founding.stands.has(id)) return good;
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
  const inTime = (id: string, { at }: Question): [id: string, line: Yes][] => (yeses.get(id) ?? []).filter(([, word]) => word.at <= at + ASKED_FOR).sort(byTime);
  /** `all`: when every share had said yes. */
  type Votes = Pick<Ask, 'spoke' | 'yes' | 'count' | 'passed' | 'waits'> & { all?: number };
  const byNumbers = (id: string, line: Question): Votes | null => {
    const own = speaks(id, line);
    if (!own.size) return null;
    const when = new Map([...own].map((n) => [n, line.at]));
    const spoke: [string, string][] = [[line.by, id]];
    for (const [yes, word] of inTime(id, line)) {
      const fresh = [...speaks(yes, word)].filter((n) => !when.has(n));
      if (fresh.length) spoke.push([word.by, yes]); // (one that adds nothing isn't kept, or there would be no end to them)
      for (const n of fresh) when.set(n, word.at);
    }
    const sorted = [...when.values()].sort((a, b) => a - b);
    return { spoke, yes: new Set(when.keys()), count: when.size, passed: sorted[NEEDS[line.k] - 1], all: sorted[SHARES - 1] };
  };
  /** …with shares that are on Chia already. */
  const byWallets = (id: string, line: Question): Votes | null => {
    const decided = chain.decisions.get(id);
    if (!decided && !chain.isIn(line.by)) return null;
    const spoke = new Map([[line.by, id]]);
    for (const [yes, word] of inTime(id, line)) if (!word.of.length && chain.isIn(word.by) && !spoke.has(word.by)) spoke.set(word.by, yes);
    const units = decided?.units ?? chain.wallets.reduce((sum, wallet) => sum + (spoke.has(wallet.who) ? wallet.units : 0), 0);
    if (!units) return null; // (whoever asked has no shares any more, and nobody else said yes)
    return {
      spoke: [...spoke], yes: new Set(), count: units / UNITS,
      ...(decided ? { passed: decided.at, all: units === SHARES * UNITS ? decided.at : undefined } : { waits: chain.waiting(id) }),
    };
  };
  const asked = [...lines].filter((one): one is [string, Question] => isQuestion(one[1])).sort(byTime);
  const asks: Ask[] = [];
  const passed: { id: string; line: Question; from: number }[] = [];
  const times = new Map<string, number[]>();
  for (const [id, line] of asked) {
    const votes = founding && !line.of.length ? byWallets(id, line) : byNumbers(id, line);
    if (!votes) continue;
    const { all: allAt, ...how } = votes;
    const at = how.passed;
    const before = times.get(line.by) ?? [];
    times.set(line.by, [...before, line.at]);
    if (before.filter((time) => time > line.at - ASKED_FOR).length >= MOST_ASKS && !chain.decisions.has(id)) continue;
    const isOver = at === undefined && now > line.at + ASKED_FOR;
    if (isOver && now > line.at + ASKED_FOR + KEPT_FOR) continue;
    const sale = line.k === 'sell' ? saleBy(id, line, at) : undefined;
    if (sale && !sale.taken && now > saleEnds(sale) + KEPT_FOR) continue; // (nobody took it)
    for (const [, one] of how.spoke) counts.add(one);
    for (const bid of sale?.bids ?? []) counts.add(bid.id);
    asks.push({
      id, k: line.k, by: line.by, at: line.at, who: line.k === 'sell' ? '' : line.who, ...(sale && { sale }),
      ...how, needs: NEEDS[line.k], state: at !== undefined ? 'passed' : isOver ? 'over' : 'open',
    });
    if (at !== undefined) passed.push({ id, line, from: line.k === 'hire' ? Math.min(at + HIRED_AFTER, allAt ?? Infinity) : line.k === 'close' ? at + CLOSED_AFTER : at });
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
  const known = new Set([...ways.flatMap((way) => way.map(({ who }) => who)), ...[...all.values()].map(({ who }) => who), ...chain.wallets.map(({ who }) => who)]);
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

  const moving = founding ? undefined : chain.moving(hands);
  for (const id of chain.keeps) counts.add(id);

  const names = new Map<string, string>();
  const called = (key: string, as: string): void => void names.set(key, peerName(as, NAME_MAX, names.get(key) ?? 'Unknown-Clone'));
  for (const [to, , as] of made.split ?? []) called(to, as);
  for (const [id, line] of [...lines].sort(byTime)) {
    if (!counts.has(id)) continue;
    if (line.k === 'gave') called(line.to, line.as);
    else if (line.k === 'bid' || line.k === 'speaks') called(line.by, line.as);
    else if ('who' in line) called(line.who, line.as);
  }
  called(made.by, made.as); // by their own word

  const units = new Map<string, number>();
  for (const { who } of hands) units.set(who, (units.get(who) ?? 0) + UNITS);
  if (founding) for (const wallet of chain.wallets) if (wallet.units) units.set(wallet.who, (units.get(wallet.who) ?? 0) + wallet.units);
  const shares = [...units].map(([who, has]): [string, number] => [who, has / UNITS]);
  return {
    id: co,
    name: peerName(made.name, NAME_MAX, 'Company'),
    founder: made.by,
    foundedAt: made.at,
    was: made.was,
    shares: new Map(shares.sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))),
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
    chia: chain.onChia,
    ...(moving && { moving }),
    going: chain.going,
    mayBeThere: chain.mayBeThere,
    unread: chain.unread,
    doubts: chain.doubts.sort((a, b) => a.at - b.at || (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
    asked: [...chain.asked.values()],
  };
}

/** Does it say something only once the shares are on Chia, or on their way there? */
const isOfChia = (line: Line): boolean => ['goes', 'moved', 'speaks', 'done'].includes(line.k) || ((line.k === 'yes' || isQuestion(line)) && !line.of.length);
/** So many of those are kept by a game that can't tell. */
const MOST_KEPT = 500;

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
const CANT_TELL = "This game can't tell just now how its shares stand on Chia.";
/** The numbers of those that they can do something with now, or why there are none. */
function freeShares(company: Company, key: string): number[] | { error: string } {
  if (company.unread) return { error: CANT_TELL };
  if (company.chia) return { error: 'Its shares are on Chia.' };
  const all = sharesOf(company, key);
  const free = all.filter((n) => !company.going.has(n));
  if (free.length || !all.length) return free;
  return { error: 'Your shares wait to go to Chia. Until they are there, or it is too late for that, they stay as they are.' };
}
/** Never before what it names, whatever this computer's clock says. */
const after = (now: number, ...times: (number | undefined)[]): number => Math.max(now, ...times.map((at) => (at ?? -1) + 1));

/** `chance`: a number in [0, 1). The shares are taken from there on in the player's row: so two computers of theirs
 *  that are out of touch hardly give the same ones away. */
export function giveShares(company: Company, { key, now }: Me, to: string, as: string, shares: number, chance: number): Written<Gave> {
  const mine = freeShares(company, key);
  if ('error' in mine) return mine;
  if (!isId(to) || to === key) return { error: 'Pick who gets them.' };
  if (!Number.isInteger(shares) || shares < 1) return { error: 'Say how many, in whole shares.' };
  if (shares > mine.length) return { error: mine.length ? `You have ${mine.length} share${mine.length === 1 ? '' : 's'}.` : 'You have no shares in it.' };
  const from = Math.floor(chance * mine.length);
  const given = new Set([...mine.slice(from), ...mine.slice(0, from)].slice(0, shares));
  const said = [...company.said].filter(([, one]) => one.by === key && [...one.of].some((n) => given.has(n))).map(([id]) => id);
  return { line: { v: 1, k: 'gave', co: company.id, by: key, at: now, to, as: cut(as), of: heldOf(company, given), said } };
}

/** How many of their shares can still say yes to it. */
export function canStillSay(company: Company, { state, yes, spoke }: Pick<Ask, 'state' | 'yes' | 'spoke'>, key: string): number {
  if (state !== 'open' || company.unread) return 0;
  if (company.chia) return spoke.some(([who]) => who === key) ? 0 : company.shares.get(key) ?? 0;
  return company.hands.filter(({ who }, i) => who === key && !yes.has(i + 1) && !company.going.has(i + 1)).length;
}

/** Enough have said yes to it, and it is decided once Chia has that. Is that still to be done? (After so long what was
 *  sent there never comes.) */
export const canBeDecided = ({ chia, unread }: Company, { state, count, needs, waits }: Ask, now = Date.now()): boolean =>
  chia !== undefined && !unread && state === 'open' && count >= needs && (!waits || now - waits.at > ON_ITS_WAY);
/** Do all shares go to Chia, by what is signed? */
export const isEverybodys = ({ who }: Moving): boolean => [...who.values()].reduce((sum, shares) => sum + shares, 0) === SHARES;

export function sayYes(company: Company, { key, now }: Me, { id, yes, spoke, state, at, sale }: Ask): Written<Yes> {
  if (state !== 'open') return { error: state === 'over' ? 'The time for this is up.' : 'This is decided.' };
  if (sale && company.asks.some((one) => one.sale?.deed === sale.deed && isSelling(one.sale, now))) return { error: 'It is being sold already.' };
  const said = { error: company.shares.has(key) ? 'All of your shares have said yes to this.' : NO_VOTE };
  const line = (of: Held[]): Written<Yes> => ({ line: { v: 1, k: 'yes', co: company.id, by: key, at: after(now, at), to: id, of } });
  if (company.chia && !company.unread) return !company.shares.has(key) || spoke.some(([who]) => who === key) ? said : line([]);
  const mine = freeShares(company, key);
  if ('error' in mine) return mine;
  const more = mine.filter((n) => !yes.has(n));
  return more.length ? line(heldOf(company, more)) : said;
}
const NO_VOTE = 'Only shares have a vote, and you have none in it.';

/** …or the question, where nobody has asked it yet. */
function ask<Q extends Question>(company: Company, me: Me, open: Ask | undefined, line: (of: Held[]) => Draft<Q>): Written<Q | Yes> {
  if (open) return sayYes(company, me, open);
  const mine = company.chia && !company.unread ? [] : freeShares(company, me.key);
  if ('error' in mine) return mine;
  if (!company.shares.has(me.key)) return { error: NO_VOTE };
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

// ── …of its shares on Chia ───────────────────────────────────────────────────

/** A wallet's word that the shares in it are the signer's, and the network that it is on. */
export type OfWallet = Pick<Goes, 'net' | 'key' | 'word'>;

/** All that they have go to their wallet, as soon as everybody's do. */
export function goToChia(company: Company, { key, now }: Me, code: string, wallet: OfWallet): Written<Goes> {
  if (company.chia || company.unread) return { error: company.chia ? 'Its shares are on Chia already.' : CANT_TELL };
  if (!isCode(code)) return { error: 'It takes a short name of three to five letters.' };
  const mine = sharesOf(company, key);
  if (!mine.length) return { error: 'You have no shares in it.' };
  const decided = company.asks.filter(({ state }) => state === 'passed');
  const stands = decided.flatMap(({ spoke }) => spoke.map(([, line]) => line));
  const before = mine.map((n) => (company.going.get(n) ?? 0) - GOES_FOR); // (of two such words the later one counts)
  return { line: { v: 1, k: 'goes', co: company.id, by: key, at: after(now, ...decided.map(({ passed }) => passed), ...before), of: heldOf(company, mine), ...wallet, code, stands } };
}

/** As late as that, the founder still makes them by what the holders signed. */
const TIME_TO_MAKE = 60 * 60_000;
/** The founder makes all of them: `goes`, the lines by which each holder's go there. */
export function makeShares(company: Company, { key, now }: Me): Written<Moved> {
  const { moving, founder, chia, unread } = company;
  if (chia || unread) return { error: chia ? 'Its shares are on Chia already.' : CANT_TELL };
  if (key !== founder) return { error: 'Only whoever founded it can make them.' };
  if (!moving || !isEverybodys(moving)) return { error: 'Not everybody who has shares in it has said yes to that.' };
  if (!moving.isProven) return { error: 'This game is still looking at the wallets that they go to. Try again in a moment.' };
  if (now > moving.until - TIME_TO_MAKE) return { error: 'What was signed for that is no longer good for long enough. Everybody has to say yes to it again.' };
  return { line: { v: 1, k: 'moved', co: company.id, by: key, at: now, of: [...moving.goes] } };
}

/** The shares in this wallet are theirs. It has held one at least since the block at `height`. */
export function speakFor({ id, chia, unread }: Company, { key, now }: Me, as: string, wallet: OfWallet, height: number): Written<Speaks> {
  if (!chia || unread) return { error: CANT_TELL };
  return { line: { v: 1, k: 'speaks', co: id, by: key, at: now, as: cut(as), ...wallet, height } };
}

/** That is decided: a line for Chia to name. */
export function sayDecided({ id, chia, unread }: Company, { key, now }: Me, ask: Ask): Written<Done> {
  if (!chia || unread) return { error: CANT_TELL };
  if (ask.state !== 'open') return { error: ask.state === 'over' ? 'The time for this is up.' : 'This is decided.' };
  if (ask.count < ask.needs) return { error: 'Not enough shares have said yes to it.' };
  if (!chia.wallets.some(({ who, units }) => who === key && units >= UNITS)) return { error: 'It takes a share to say so.' };
  const yes = new Map(ask.spoke);
  const wallets = chia.wallets.filter(({ who, units }) => units > 0 && yes.has(who)).sort((a, b) => b.units - a.units).slice(0, SHARES);
  const theirs = new Set(wallets.map(({ who }) => who));
  return {
    line: {
      v: 1, k: 'done', co: id, by: key, at: after(now, ask.at), to: ask.id,
      yes: [...yes].flatMap(([who, line]) => (line !== ask.id && theirs.has(who) ? [line] : [])), as: wallets.map(({ line }) => line),
    },
  };
}
