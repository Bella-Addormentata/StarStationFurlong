/**
 * ⛓️📖 What the book of a company comes to once its shares are on Chia (step 7 of the market plan; what the node does
 * is in ssf-p2p-node/src/chia_shares.rs). There a share is a thousand units that go from wallet to wallet, and everybody
 * reads the same of them.
 *
 * **How they get there.** Every holder signs that theirs go to their wallet, and what was decided until then (`goes`).
 * Once that is so for all hundred, whoever founded the company signs for all of them together (`moved`), and their node
 * makes the shares on Chia, in one transaction that names this line. From then on they have no numbers any more.
 *
 * **Which ones count.** Anybody can make a hundred units of something and say that they are this company's. So Chia has the
 * founder's signature beside them, and of all that they signed for the first ones count that went just where the holders
 * had signed. But a founder could leave out whom they gave shares to. So a game that had heard of such a gift before stays
 * with it. One that hears of both at once goes by Chia, and says what else was signed: whoever had shares could still
 * write such a gift long after they sold them.
 *
 * **Who votes.** Asking and saying yes is free, as before, and a line in the book. Whoever does it signed with their wallet
 * that they have it (`goes`, `speaks`), and what counts is what their wallets hold. Once that is enough, somebody signs
 * that it is decided (`done`) and has their node leave a mark with this line on Chia. What the wallets of those who said yes
 * held right after that block says whether it was enough, and the block's time since when it counts. So nobody can
 * date a vote back, and nobody can vote with a share, sell it, and have it vote again.
 *
 * Pure: nothing here asks Chia. What it takes to know more, it says (Question), and companyChain.ts asks for that. Until
 * there is an answer the book says that this game can't tell (`unread`).
 *
 * Pinned by companyOnChia.test.ts.
 */

import { type Hand, handsOf, handsTo, numbersIn } from './companyHands';
import { ASKED_FOR, NEEDS, SHARES, byTime, isQuestion, type Done, type Gave, type Goes, type Line, type Made } from './companyLines';

const DAY = 24 * 60 * 60_000;
/** So long a holder's word holds that their shares go there. */
export const GOES_FOR = 3 * DAY;
/** So many units one share is there. */
export const UNITS = 1_000;
/** So long what was read of Chia is good enough to go by. */
export const READ_FOR = 60 * 60_000;
/** Something that was sent there comes no later than so long after: no block takes it any more. (Some 20 minutes. The
 *  time in a line is its signer's.) */
export const ON_ITS_WAY = 30 * 60_000;
/** So many things that are said of wallets are looked into at a time, … */
const MOST_WORDS = 100;
/** …and so many on the same wallet, the last ones. */
const MOST_ON_ONE = 3;
/** There is no more than a block in so long, for all that this game knows. (It is 19 seconds, taken together.) */
const BLOCK_MS = 10_000;

// ── What Chia says ───────────────────────────────────────────────────────────

/** A line of the book that Chia names. */
export interface Mark {
  line: string;
  /** The block that has it, and the time in that. */
  height: number;
  at: number;
  /** What shares were made by it, if any. */
  asset?: string;
}
/** Something else that this game's node can look up for it… */
export type Question =
  /** The address that the wallet's word in this line holds for. */
  | { op: 'proven'; line: string }
  /** The shares that were made by this line and went to these addresses. */
  | { op: 'founded'; line: string; code: string; hands: readonly [home: string, shares: number][] }
  /** How many units lay at this address after that block. */
  | { op: 'held'; asset: string; home: string; height: number }
  /** Since when Chia has this line of theirs, and how many units lay at these addresses then. */
  | { op: 'decided'; line: string; by: string; asset: string; homes: readonly string[] };
/** …and what it finds. (With null there is none, as of then.) */
export interface Answer {
  proven: string | null;
  founded: { asset: string; height: number; at: number; isFirst: boolean } | null;
  held: number;
  decided: { height: number; at: number; units: number } | null;
}
export const nameOf = (q: Question): string => (q.op === 'held' ? `held ${q.asset} ${q.home} ${q.height}` : q.op === 'decided' ? `decided ${q.line} ${q.asset}` : `${q.op} ${q.line}`);

/** What was read of it so far. */
export interface Answers {
  /** On this network. */
  net?: string;
  /** All lines that it names, the earliest first: those that shares were made by, and as soon as it is known which ones
   *  count, what was decided by somebody with one of those. `at`: when, by this computer's clock. */
  marks?: { all: readonly Mark[]; asset?: string; more: boolean; height: number; at: number };
  /** What was in the wallets, by their addresses. */
  held?: { units: ReadonlyMap<string, number>; asset: string; height: number; at: number };
  /** …and the other questions, by what they are called. */
  said: ReadonlyMap<string, Answer[Question['op']]>;
}

// ── What it comes to ─────────────────────────────────────────────────────────

/** Somebody's wallet. */
export interface Wallet {
  /** The line that says so. */
  line: string;
  who: string;
  home: string;
  units: number;
}
export interface OnChia {
  /** The founder's line that they were made by. */
  id: string;
  net: string;
  code: string;
  /** What Chia knows them by. */
  asset: string;
  height: number;
  at: number;
  /** Had no other company this short name before? */
  isFirst: boolean;
  wallets: readonly Wallet[];
  /** When that was, by this computer's clock; undefined as long as they are only what everybody got to begin with. */
  readAt?: number;
}
/** They are to go there, as far as that is signed. */
export interface Moving {
  net: string;
  code: string;
  /** The lines by which they go, … */
  goes: readonly string[];
  /** …and whose shares, and how many. */
  who: ReadonlyMap<string, number>;
  /** The first of these lines is good until then. */
  until: number;
  /** The addresses that they go to, and how many to each, once it is known that all those wallets are theirs. */
  homes?: readonly [home: string, shares: number][];
  /** The founder signed for all of them, by this line and at that time, and Chia doesn't have it yet. */
  moved?: { line: string; at: number };
}
/** What speaks against a company, for whoever thinks of buying shares in it. */
export type Doubt =
  /** The founder made other shares for it before these. */
  | { k: 'before'; at: number }
  /** Something was decided in it that this game has not heard of. */
  | { k: 'unheard'; at: number }
  /** They signed shares over to somebody else, too, before these went to Chia: so they say. */
  | { k: 'twice'; by: string; to: string; shares: number; at: number }
  /** The founder left them out, who had shares before: this game does not go by what is on Chia. */
  | { k: 'left-out'; to: string; shares: number; at: number };

/** The shares on Chia that count, and what their holders signed for that. */
export interface Founding extends Omit<OnChia, 'wallets' | 'readAt'> {
  goes: readonly [id: string, line: Goes][];
  ways: Hand[][];
  /** What was decided before. */
  stands: ReadonlySet<string>;
}
/** The founder's word that they are made, and what that takes. */
interface Move {
  id: string;
  goes: readonly [id: string, line: Goes][];
  ways: Hand[][];
  until: number;
}

/** Something that Chia has as decided. */
export interface Decision {
  /** The line that says so. */
  id: string;
  height: number;
  at: number;
  /** How much of it those had who said yes. */
  units: number;
}
/** Somebody with a share says that something is decided, and Chia doesn't have it, as of then. */
export interface Wait extends Pick<Done, 'by' | 'at' | 'yes' | 'as'> {
  line: string;
}

export type Lines = ReadonlyMap<string, Line>;
type Say = <Q extends Question>(question: Q) => Answer[Q['op']] | undefined;

const sharesIn = ({ of }: Pick<Goes, 'of'>): number => of.reduce((sum, [, first, last]) => sum + last - first + 1, 0);

/** What a player signs so that Chia can name this line of the book (ssf-p2p-node/src/chia_shares/marks.rs). */
export const markBytes = (net: string, co: string, line: string): Uint8Array => new TextEncoder().encode(`ssf-company-mark:v1\n${net}\n${co}\n${line}`);

/** Reads one book, with what is known of Chia. */
export class ChainReader {
  /** What it takes to know more, what matters most first, by what each is called. */
  readonly asked = new Map<string, Question>();
  readonly doubts: Doubt[] = [];
  /** The founder signed that they are made. So they are on Chia, or may still come there: that has to be looked for… */
  mayBeThere = false;
  /** …and this game can't tell how things stand there. */
  unread = false;
  /** The lines that this game has to keep whatever it knows: others may know more. */
  readonly keeps = new Set<string>();
  readonly founding: Founding | undefined;
  /** What was decided on Chia, by the question. */
  readonly decisions = new Map<string, Decision>();
  readonly wallets: readonly Wallet[] = [];
  /** The numbers of the shares that wait to go there, and until when each does. */
  readonly going = new Map<number, number>();

  constructor(private readonly co: string, private readonly made: Made, private readonly lines: Lines, private readonly now: number, private readonly answers: Answers = { said: new Map() }) {
    const { marks } = answers;
    this.founding = this.found();
    if (!this.founding) return;
    const { asset, height, at, stands } = this.founding;
    // (Which decisions there are can only be asked for once it is known whose shares count, and so can who has some now.)
    const { held } = answers;
    if (marks!.asset !== asset || held?.asset !== asset || now - held.at > READ_FOR) this.unread = true;
    for (const mark of marks!.all) {
      if (mark.asset === undefined) this.decide(mark);
      else if (!this.has(mark.line) && mark.height <= height) this.doubts.push({ k: 'before', at: mark.at });
    }
    if ([...stands].some((id) => !lines.has(id))) this.doubts.push({ k: 'unheard', at });
    this.wallets = this.walletsOf(this.founding);
  }

  private say: Say = (question) => {
    const name = nameOf(question);
    if (!this.asked.has(name)) this.asked.set(name, question);
    return this.answers.said.get(name) as Answer[(typeof question)['op']] | undefined;
  };

  /** Does this game know these lines? Then it keeps them: Chia names them, and a game that lacks one can't tell what that
   *  is. */
  private has = (...ids: readonly string[]): boolean => ids.filter((id) => this.lines.has(id) && this.keeps.add(id)).length === ids.length;

  /** What the founder signed for, as far as it holds together. */
  private moves(): Move[] {
    const { co, made, lines } = this;
    return [...lines].flatMap(([id, line]) => {
      if (line.k !== 'moved' || line.by !== made.by) return [];
      const goes = line.of.flatMap((one): [string, Goes][] => {
        const its = lines.get(one);
        return its?.k === 'goes' ? [[one, its]] : [];
      });
      const isOne = goes.length === line.of.length && goes.every(([, { net, code }]) => net === goes[0][1].net && code === goes[0][1].code);
      const ways = isOne && handsTo(co, made, lines, goes.map(([, one]) => one));
      return ways ? [{ id, goes, ways, until: Math.min(...goes.map(([, { at }]) => at)) + GOES_FOR }] : [];
    });
  }

  private found(): Founding | undefined {
    const { answers: { marks, net: read }, now } = this;
    const all: Founding[] = [];
    for (const move of this.moves()) {
      const { id, goes, ways, until } = move;
      const [[, { net, code }]] = goes;
      const isThere = marks?.all.some(({ line, asset }) => line === id && asset !== undefined);
      // (It never comes any more. The time in a block can be a little off.)
      if (marks && !marks.more && !isThere && marks.at > until + DAY) continue;
      this.mayBeThere = true;
      this.has(id, ...goes.map(([its]) => its), ...ways.flatMap((way) => way.flatMap(({ gone }) => gone?.[0] ?? [])));
      const out = this.leftOut(move);
      if (out) {
        this.doubts.push(out);
        continue;
      }
      if (!marks || marks.more || now - marks.at > READ_FOR || net !== read) this.unread = true;
      const homes = net === read ? this.homesOf(goes) : null;
      if (homes === null || !isThere) continue;
      const made = homes && this.say({ op: 'founded', line: id, code, hands: homes });
      if (made === undefined) this.unread = true;
      else if (made && made.at <= until) all.push({ id, net, code, ...made, goes, ways, stands: new Set(goes.flatMap(([, { stands }]) => stands)) });
    }
    const [first] = all.sort((a, b) => a.height - b.height || (a.asset < b.asset ? -1 : 1));
    if (first) this.signedTwice(first);
    return first;
  }

  /** Where they go, and how many to each address. Null if one of the wallets isn't theirs, undefined as long as that is
   *  not known. */
  homesOf(goes: readonly (readonly [id: string, line: Goes])[]): [home: string, shares: number][] | null | undefined {
    const shares = new Map<string, number>();
    const homes = goes.map(([line, its]) => {
      const home = this.say({ op: 'proven', line });
      if (home) shares.set(home, (shares.get(home) ?? 0) + sharesIn(its));
      return home;
    });
    return homes.includes(null) ? null : homes.includes(undefined) ? undefined : [...shares].sort(([a], [b]) => (a < b ? -1 : 1));
  }

  /** Had this game heard before that some of the shares went to somebody whom the founder leaves out? */
  private leftOut({ id, ways }: Move): Doubt | undefined {
    const [before, gifts] = [new Map<string, Line>(), new Map<string, { line: Gave; shares: number }>()];
    for (const [one, line] of this.lines) {
      if (one === id) break;
      before.set(one, line);
    }
    handsOf(this.co, this.made, before).forEach((way, i) => {
      const at = way.findIndex(({ had }, nth) => had !== ways[i][nth]?.had);
      if (at < 0) return;
      const [gift, line] = way[at - 1].gone!;
      gifts.set(gift, { line, shares: (gifts.get(gift)?.shares ?? 0) + 1 });
    });
    const [most] = [...gifts.values()].sort((a, b) => b.shares - a.shares || a.line.at - b.line.at);
    return most && { k: 'left-out', to: most.line.to, shares: most.shares, at: most.line.at };
  }

  /** What else was signed of shares that are on Chia now, and never came to anything there. */
  private signedTwice({ ways, goes }: Founding): void {
    const [on, had] = [new Set<string>(), new Map<string, string>()];
    ways.forEach((way, i) => way.forEach(({ had: by, who, gone }) => {
      had.set(`${by}:${i + 1}`, who);
      if (gone) on.add(gone[0]);
    }));
    const until = Math.max(...goes.map(([, { at }]) => at));
    for (const [id, line] of this.lines) {
      if (line.k !== 'gave' || on.has(id) || line.at > until) continue;
      const shares = [...numbersIn(line.of)].filter(([by, n]) => had.get(`${by}:${n}`) === line.by).length;
      if (shares) this.doubts.push({ k: 'twice', by: line.by, to: line.to, shares, at: line.at });
    }
  }

  /** Has their wallet had one of these shares? */
  isIn = (who: string): boolean => this.wallets.some((wallet) => wallet.who === who);
  /** …and has it one now, as far as this game knows? */
  private hasOne = (who: string): boolean => this.wallets.some((wallet) => wallet.who === who && wallet.units >= UNITS);

  /** Whose these shares are, by who has the wallets that they lie in. The last word of a wallet counts: whoever plays
   *  with another key now can still speak for theirs. */
  private walletsOf({ goes, asset, height, net }: Founding): Wallet[] {
    const { held, marks, said } = this.answers;
    const read = held?.asset === asset ? held.units : undefined;
    const first = new Map(this.homesOf(goes));
    const all = new Map<string, Wallet>();
    const add = (line: string, who: string, home: string): unknown => all.has(home) || all.set(home, { line, who, home, units: read?.get(home) ?? (first.get(home) ?? 0) * UNITS });
    // Anybody can write such lines, and give this game something to ask for: it looks into no more than so many at a time.
    // (And into none of a block that can't be there yet.)
    let left = MOST_WORDS;
    const look: Say = (question) => (said.has(nameOf(question)) || (left -= 1) >= 0 ? this.say(question) : undefined);
    const latest = marks!.height + Math.max(0, this.now - marks!.at) / BLOCK_MS + 10;
    const on = new Map<string, number>();
    for (const [line, its] of [...this.lines].sort(byTime).reverse()) {
      if (its.k !== 'speaks' || its.net !== net || its.height < height || its.height > latest) continue;
      const home = look({ op: 'proven', line });
      if (!home || all.has(home) || on.get(home) === MOST_ON_ONE) continue;
      on.set(home, (on.get(home) ?? 0) + 1);
      // (They can say so of a wallet with nothing in it.)
      if ((look({ op: 'held', asset, home, height: its.height }) ?? 0) < UNITS) continue;
      this.keeps.add(line);
      add(line, its.by, home);
    }
    for (const [line, { by }] of goes) add(line, by, this.say({ op: 'proven', line })!);
    return [...all.values()];
  }

  /** The wallets of those who said yes, by a line that says that something is decided, all of whose lines this game knows;
   *  '' for one that it can't tell yet, or that isn't theirs. Null if it says something else. */
  private saidYes({ to, yes, as }: Done): string[] | null {
    const [question, all, wallets] = [this.lines.get(to)!, yes.map((id) => this.lines.get(id)), as.map((id) => this.lines.get(id))];
    if (!isQuestion(question) || question.of.length) return null;
    const by = new Set([question.by]);
    for (const line of all) {
      if (line!.k !== 'yes' || line!.to !== to || line!.of.length) return null;
      by.add(line!.by);
    }
    const homes = new Set<string>();
    for (const [i, line] of wallets.entries()) {
      if ((line!.k !== 'goes' && line!.k !== 'speaks') || line!.net !== this.founding!.net || !by.has(line!.by)) return null;
      const home = this.say({ op: 'proven', line: as[i] });
      if (home === undefined) this.unread = true;
      homes.add(home ?? '');
    }
    return [...homes].sort();
  }

  /** Chia names this line since then. Is there something decided by it? */
  private decide({ line: id, at }: Mark): void {
    const line = this.lines.get(id);
    if (!this.has(id) || (line!.k === 'done' && !this.has(line!.to, ...line!.yes, ...line!.as))) return void this.doubts.push({ k: 'unheard', at });
    const homes = line!.k === 'done' ? this.saidYes(line!) : null;
    if (line!.k !== 'done' || !homes || homes.includes('')) return;
    const answer = this.say({ op: 'decided', line: id, by: line!.by, asset: this.founding!.asset, homes });
    if (answer === undefined) this.unread = true;
    const question = this.lines.get(line!.to)!;
    if (!answer || !isQuestion(question) || answer.units < NEEDS[question.k] * UNITS || answer.at > question.at + ASKED_FOR) return;
    const last = this.decisions.get(line!.to);
    if (!last || answer.height < last.height || (answer.height === last.height && id < last.id)) this.decisions.set(line!.to, { id, ...answer });
  }

  /** Who says that this question is decided, where Chia doesn't have it, as of then: the last word of each of them, the
   *  latest first. */
  waiting(question: string): Wait[] {
    const there = new Set(this.answers.marks?.all.map(({ line }) => line));
    const all = new Map<string, Wait>();
    for (const [line, its] of [...this.lines].sort(byTime).reverse()) {
      if (its.k !== 'done' || its.to !== question || all.has(its.by) || there.has(line) || !this.hasOne(its.by)) continue;
      const { by, at, yes, as } = its;
      this.has(line, ...yes, ...as);
      all.set(by, { line, by, at, yes, as });
    }
    return [...all.values()];
  }

  /** How it stands on Chia, as the pages have it. */
  get onChia(): OnChia | undefined {
    if (!this.founding) return undefined;
    const { id, net, code, asset, height, at, isFirst } = this.founding;
    const { held } = this.answers;
    return { id, net, code, asset, height, at, isFirst, wallets: this.wallets, ...(held?.asset === asset && { readAt: held.at }) };
  }

  /** They are to go to Chia: the lines that are good now, under the short name that the founder said last. (Where they have
   *  no shares, under the one that most of them have.) */
  moving(hands: readonly Hand[]): Moving | undefined {
    const all = [...this.lines].filter((one): one is [string, Goes] => one[1].k === 'goes' && isGoing(one[1], hands, this.now)).sort(byTime).reverse();
    const groups = new Map<string, { goes: [string, Goes][]; numbers: Set<number> }>();
    for (const [id, line] of all) {
      this.keeps.add(id);
      for (const [, n] of numbersIn(line.of)) this.going.set(n, Math.max(line.at + GOES_FOR, this.going.get(n) ?? 0));
      const under = `${line.net} ${line.code}`;
      const group = groups.get(under) ?? { goes: [], numbers: new Set() };
      const numbers = [...numbersIn(line.of)].map(([, n]) => n);
      // (Of two that name the same share, the later one. And a wallet that isn't theirs is none.)
      if (numbers.some((n) => group.numbers.has(n)) || this.say({ op: 'proven', line: id }) === null) continue;
      group.goes.push([id, line]);
      for (const n of numbers) group.numbers.add(n);
      groups.set(under, group);
    }
    const founders = all.find(([, { by }]) => by === this.made.by)?.[0];
    const rank = ({ goes, numbers }: { goes: [string, Goes][]; numbers: Set<number> }): number => (goes.some(([id]) => id === founders) ? SHARES : 0) + numbers.size;
    const [most] = [...groups.values()].sort((a, b) => rank(b) - rank(a));
    if (!most) return undefined;
    const goes = most.goes.map(([id]) => id);
    const who = new Map<string, number>();
    for (const [, line] of most.goes) who.set(line.by, (who.get(line.by) ?? 0) + sharesIn(line));
    const [moved] = [...this.lines].filter(([, line]) => line.k === 'moved' && line.by === this.made.by && line.of.length === goes.length && line.of.every((id) => goes.includes(id))).sort(byTime);
    const { net, code } = most.goes[0][1];
    const homes = this.homesOf(most.goes);
    return {
      net, code, goes, who, ...(homes && { homes }),
      until: Math.min(...most.goes.map(([, { at }]) => at)) + GOES_FOR,
      ...(moved && { moved: { line: moved[0], at: moved[1].at } }),
    };
  }
}

/** Do these shares wait to go to Chia, and are they all still their signer's? */
export const isGoing = ({ of, by, at }: Goes, hands: readonly Hand[], now: number): boolean =>
  now <= at + GOES_FOR && [...numbersIn(of)].every(([had, n]) => hands[n - 1].had === had && hands[n - 1].who === by);
