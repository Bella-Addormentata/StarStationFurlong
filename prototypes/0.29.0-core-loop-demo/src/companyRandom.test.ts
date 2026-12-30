// Random stories of players who sign in the book of one company while their computers are out of touch, one of
// whom has a changed game: it goes on signing by an old copy of the book, with what isn't theirs any more, and
// dates it back. In the end everybody hears of everything, each in another order, and has to read the same.
//
// COMPANY_RUNS=2000 for more of them, COMPANY_SEED=17 for one alone, COMPANY_LOG=1 to have it told.

import { describe, expect, it } from 'vitest';
import {
  ASKED_FOR, NEEDS, SHARES, askToClose, askToFire, askToHire, askToSell, bidFor, bring, byTime, found, giveShares, isTheirs, isWritten, lend, letDo, lineId, managerOf, readBook, sayYes,
  signLine, took, turnAt, type Company, type Gave, type Line, type Right, type Written,
} from './companyBook';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.COMPANY_RUNS ?? 150);
const HOUR = 60 * 60_000;
const START = 1_800_000_000_000;
const NAMES = ['ann', 'ben', 'cid', 'dee', 'eve'];
const keyOf = (name: string): string => name.padEnd(43, '_');
const nameOf = (key: string): string => key.replace(/_+$/, '');

interface Signed {
  id: string;
  line: Line;
  /** Which of all lines it was the …th of, in truth. */
  nth: number;
  computer: Computer;
}

/** A computer that somebody plays on, and what it has heard of. */
class Computer {
  heard = new Map<string, Line>();
  constructor(readonly who: string, readonly no: number, readonly story: Story) {}
  get name(): string {
    return `${this.who}${this.no}`;
  }
  get now(): number {
    return this.story.now;
  }
  book(now = this.now): Company {
    return readBook(this.story.co, this.heard, now)!;
  }
  hear(lines: Iterable<[string, Line]>): void {
    for (const [id, line] of [...lines].sort(byTime)) if (!this.heard.has(id)) this.heard.set(id, line);
  }
  sign<L extends Line>(written: Written<L>): Signed | null {
    if (!isWritten(written)) return null;
    const line = signLine(written.line, () => 's'.repeat(86));
    const id = lineId(line);
    if (this.heard.has(id)) return null;
    this.heard.set(id, line);
    const signed = { id, line, nth: this.story.all.length, computer: this };
    this.story.all.push(signed);
    this.story.log(`${this.name} signs ${line.k} ${id.slice(0, 5)}`, line.k === 'gave' ? `${line.of.map(([, a, b]) => `${a}-${b}`)} to ${nameOf(line.to)}` : 'who' in line ? nameOf(line.who) : line.k === 'yes' ? line.to.slice(0, 5) : '');
    return signed;
  }
}

class Story {
  now = START;
  co = '';
  readonly all: Signed[] = [];
  readonly computers: Computer[] = [];
  /** Eve's changed game: what it had heard of at some time, which it goes by. */
  old: Map<string, Line> | null = null;
  private n: number;
  constructor(readonly seed: number) {
    this.n = seed * 7919 + 13;
  }
  log(...what: unknown[]): void {
    if (env.COMPANY_LOG) console.log(...what);
  }
  chance = (): number => {
    this.n = (this.n * 48271) % 2147483647;
    return this.n / 2147483647;
  };
  pick = <T>(from: readonly T[]): T => from[Math.floor(this.chance() * from.length)];

  /** Somebody gives it a module, asks to sell one, bids, or takes over what is theirs by now; or asks to close it. */
  trade(computer: Computer): void {
    const { who, now } = computer;
    const book = computer.book();
    const me = { key: keyOf(who), now };
    const selling = book.asks.filter(({ sale }) => sale?.until !== undefined && !sale.taken);
    const theirs = book.owns.filter(({ gone }) => !gone);
    const mine = selling.find(({ sale }) => turnAt(sale!, now)?.by === me.key);
    if (mine) return void computer.sign(took(book, me, mine.id, mine.sale!.deed));
    if (book.closes?.who === me.key && now >= book.closes.at && theirs.length) return void computer.sign(took(book, me, book.closes.id, this.pick(theirs).deed));
    const dice = this.chance();
    if (dice < 0.2) computer.sign(bring(book, me, `room-${who}`, who, `${this.seed}-${this.all.length}`.padEnd(43, 'd')));
    else if (dice < 0.55 && selling.length) computer.sign(bidFor(book, me, who, this.pick(selling), 1 + Math.floor(this.chance() * 60)));
    else if (dice < 0.95 && theirs.length) computer.sign(askToSell(book, me, this.pick(theirs), this.pick(['iron', 'ice']), 1 + Math.floor(this.chance() * 3)));
    else if (this.seed % 4 === 0) computer.sign(askToClose(book, me, keyOf(this.pick(NAMES)), 'x'));
  }
  act(computer: Computer): void {
    if (this.chance() < 0.4) return this.trade(computer);
    const { who, now } = computer;
    const book = computer.book();
    const me = { key: keyOf(who), now };
    const other = this.pick(NAMES);
    const open = book.asks.filter(({ state }) => state === 'open');
    const dice = this.chance();
    if (dice < 0.25) computer.sign(giveShares(book, me, keyOf(other), other, 1 + Math.floor(this.chance() * (this.chance() < 0.3 ? 60 : 15)), this.chance()));
    else if (dice < 0.65 && open.length) computer.sign(sayYes(book, me, this.pick(this.chance() < 0.5 ? open : open.filter(({ k }) => k === open[0].k))));
    else if (dice < 0.72) computer.sign(askToHire(book, me, keyOf(other), other));
    else if (dice < 0.8) computer.sign(askToFire(book, me, this.pick(book.managers)?.who ?? me.key));
    else if (dice < 0.95) computer.sign(letDo(book, me, keyOf(other), other, (['build', 'fly'] as Right[]).filter(() => this.chance() < 0.5)));
    else computer.sign(lend(book, me, `room-${other}`, other, 'd'.repeat(43), this.chance() < 0.7));
  }
  /** Eve signs by her old copy of the book, dated back or not. */
  cheat(eve: Computer): void {
    if (!this.old) return;
    const book = readBook(this.co, this.old, this.now)!;
    const me = { key: keyOf('eve'), now: this.now - Math.floor(this.chance() * 48) * HOUR };
    const known = [...eve.book().asks, ...book.asks].filter(({ state }) => state === 'open');
    const dice = this.chance();
    if (dice < 0.4 && known.length) {
      const ask = this.pick(known);
      eve.sign(sayYes(book, me, { ...ask, yes: new Set() }));
    } else if (dice < 0.6) eve.sign(askToHire(book, me, keyOf('eve'), 'eve'));
    else if (dice < 0.8) {
      // She bids after the end, or takes what isn't hers yet, by a clock that she set back.
      const [sold, back] = [eve.book().asks.filter(({ sale }) => sale), Math.floor(this.chance() * 60) * HOUR];
      if (!sold.length) return;
      const ask = this.pick(sold);
      const at = Math.max(0, this.now - back);
      if (this.chance() < 0.5) eve.sign({ line: { v: 1, k: 'bid', co: this.co, by: me.key, at, to: ask.id, as: 'Eve', units: 5 + Math.floor(this.chance() * 60) } });
      else eve.sign(took(book, { ...me, now: at }, ask.id, ask.sale!.deed));
    } else if (managerOf(book, me.key, me.now)) eve.sign(letDo(book, me, keyOf(this.pick(NAMES)), 'x', ['build', 'fly']));
  }

  /** All of them meet and say yes to the same thing: to sell a module of the company's, or to close it. */
  agree(): void {
    const hear = (one: Computer): void => { for (const each of this.computers) each.hear(one.heard); };
    for (const one of this.computers) hear(one);
    const [ann] = this.computers;
    const me = (one: Computer) => ({ key: keyOf(one.who), now: this.now });
    ann.sign(bring(ann.book(), me(ann), 'room-ann', 'Hall', `${this.seed}+${this.all.length}`.padEnd(43, 'd')));
    hear(ann);
    const close = this.chance() < 0.25 ? this.pick(NAMES) : '';
    const module = ann.book().owns.find(({ gone }) => !gone);
    for (const one of this.computers) {
      const written: Written<Line> = close ? askToClose(one.book(), me(one), keyOf(close), close) : askToSell(one.book(), me(one), module!, 'iron', 3);
      if (one.sign(written)) hear(one);
    }
  }
  tell(): void {
    for (const who of NAMES) for (let no = 1; no <= (this.chance() < 0.3 ? 2 : 1); no += 1) this.computers.push(new Computer(who, no, this));
    const [ann] = this.computers;
    this.co = ann.sign(found({ key: keyOf('ann'), now: this.now }, 'Ann', 'Acme', `s${this.seed}`))!.id;
    for (const other of NAMES.slice(1)) ann.sign(giveShares(ann.book(), { key: keyOf('ann'), now: this.now }, keyOf(other), other, 5 + Math.floor(this.chance() * 25), this.chance()));
    for (const computer of this.computers) computer.hear(ann.heard);
    const eve = this.computers.find(({ who }) => who === 'eve')!;
    if (this.chance() < 0.3) for (const one of this.computers) if (one.sign(askToHire(one.book(), { key: keyOf(one.who), now: this.now }, keyOf('eve'), 'eve'))) for (const each of this.computers) each.hear(one.heard);

    for (let step = 0; step < 90; step += 1) {
      this.now += Math.floor(this.chance() * (this.chance() < 0.2 ? 60 : 4) * HOUR);
      if (step === 20 && this.seed % 2) this.old = new Map(eve.heard);
      if (step === 45 && this.seed % 3) this.agree();
      const one = this.pick(this.computers);
      const dice = this.chance();
      if (dice < 0.55) this.act(one);
      else if (dice < 0.65) this.cheat(eve);
      else {
        // One hears of some of what another one knows, or of all of it.
        const from = this.pick(this.computers);
        const some = this.chance() < 0.3;
        one.hear([...from.heard].filter(() => !some || this.chance() < 0.5));
      }
    }
    // Everybody hears of everything, a few lines at a time.
    for (const one of this.computers) {
      const rest = this.all.map(({ id, line }): [string, Line] => [id, line]);
      while (rest.length) one.hear(rest.splice(0, 1 + Math.floor(this.chance() * 9)).filter(() => true));
    }
  }

  check(): void {
    const books = this.computers.map((computer) => computer.book());
    const lineOf = new Map(this.all.map((signed) => [signed.id, signed]));
    // The same share, given away twice by who had it (on two computers).
    const given = new Map<string, string>();
    let twice = false;
    for (const { id, line } of this.all) {
      if (line.k !== 'gave') continue;
      for (const [had, first, last] of line.of) {
        for (let n = first; n <= last; n += 1) {
          twice ||= given.has(`${had}:${n}`);
          given.set(`${had}:${n}`, id);
        }
      }
    }
    for (const book of books) {
      expect([...book.shares.values()].reduce((a, b) => a + b, 0)).toBe(SHARES);
      expect(book.hands.length).toBe(SHARES);
      // Out of what counts alone comes the same again.
      const again = readBook(this.co, new Map([...this.computers[books.indexOf(book)].heard].filter(([id]) => book.counts.has(id))), this.now)!;
      expect(plain(again)).toEqual(plain(book));
      for (const ask of book.asks) expect(ask.state === 'passed').toBe(ask.yes.size >= NEEDS[ask.k]);
    }
    if (!twice) for (const book of books) expect(plain(book)).toEqual(plain(books[0]));

    const [book] = books;
    /** Had they given share `n`, which they had by the line `had`, away before the `nth` line of all was signed? */
    const goneBy = (key: string, had: string, n: number, nth: number): boolean =>
      this.all.some(({ line, nth: when }) => line.k === 'gave' && line.by === key && when < nth && line.of.some(([by, a, b]) => by === had && a <= n && n <= b));
    for (const { id, line, nth, computer } of this.all) {
      if (!('of' in line) || line.k === 'gave' || line.k === 'goes' || line.k === 'moved') continue;
      // (What one of two computers signs, the other one may not know of.)
      const alone = !this.computers.some((one) => one !== computer && one.who === computer.who);
      const ask = lineOf.get(line.k === 'yes' ? line.to : id)!;
      if (!alone || twice || !book.asks.some((one) => one.id === ask.id) || line.at > ask.line.at + ASKED_FOR) continue;
      const counted = book.said.get(id)?.of;
      for (const [had, first, last] of line.of) {
        // A yes stays, whatever became of the share; and there is none of somebody who had given it away.
        for (let n = first; n <= last; n += 1) expect(counted?.has(n) ?? false, `${id.slice(0, 5)} with ${n}`).toBe(!goneBy(line.by, had, n, nth));
      }
    }
    // A module is gone to somebody by a sale, whose bid nobody beat in time but those who let their turn go by; or by the end of the company.
    for (const { deed, gone } of book.owns) {
      const by = this.all.find(({ id, line }) => line.k === 'took' && line.deed === deed && line.by === gone?.to && line.at === gone.at && book.counts.has(id))?.line;
      expect(by !== undefined, `${deed} is gone`).toBe(gone !== undefined);
      if (by?.k !== 'took') continue;
      const how = isTheirs(book, by.to, deed, by.by, by.at);
      expect(how).toBeGreaterThan(0);
      const sale = book.asks.find(({ id }) => id === by.to)?.sale;
      if (!sale) continue;
      const bids = this.all.flatMap(({ line }) => (line.k === 'bid' && line.to === by.to && line.units >= sale.least && line.at >= sale.until! - 7 * 24 * HOUR && line.at <= sale.until! ? [line] : []));
      const own = Math.max(...bids.filter((bid) => bid.by === by.by).map(({ units }) => units));
      if (how === 1) continue; // they hadn't heard of a higher one, and nobody took it in their turn
      const better = new Set(bids.filter(({ units, by: who }) => units > own && who !== by.by).map((bid) => bid.by)).size;
      expect(by.at).toBeGreaterThanOrEqual(sale.until! + (1 + 2 * better) * 24 * HOUR);
    }
    // Who was sent off lets nobody do anything that the question didn't leave standing.
    const fires = this.all.filter(({ line, id }) => line.k === 'fire' && book.asks.some((ask) => ask.id === id && ask.state === 'passed'));
    for (const { line } of fires) {
      if (line.k !== 'fire') continue;
      for (const { id, from } of book.may.values()) if (line.ends.includes(from) && lineOf.get(from)) expect(line.keeps).toContain(id);
      expect(book.managers.filter(({ id }) => line.ends.includes(id)).filter(({ who }) => who === line.who)).toEqual([]);
    }
  }
}
const plain = ({ hands, said, counts, asks, ...rest }: Company): object => ({
  ...rest,
  hands: hands.map(({ had, who }) => `${had}${who}`),
  counts: [...counts].sort(),
  asks: asks.map(({ yes, ...ask }) => ({ ...ask, yes: [...yes].sort((a, b) => a - b) })),
  said: [...said].filter(([id]) => counts.has(id)).map(([id, { of }]) => [id, [...of].sort((a, b) => a - b)]).sort(),
});

describe('a book that several sign while they are out of touch', () => {
  it('reads the same for all of them in the end', () => {
    const seeds = env.COMPANY_SEED ? [Number(env.COMPANY_SEED)] : Array.from({ length: RUNS }, (_, i) => i + 1);
    const seen = { gave: 0, yes: 0, hired: 0, fired: 0, may: 0, sold: 0, closed: 0 };
    for (const seed of seeds) {
      const story = new Story(seed);
      try {
        story.tell();
        story.check();
      } catch (e) {
        throw Object.assign(e as Error, { message: `COMPANY_SEED=${seed}: ${(e as Error).message}` });
      }
      const book = story.computers[0].book();
      seen.gave += story.all.filter(({ line }): boolean => (line as Gave).k === 'gave').length;
      seen.yes += book.said.size;
      seen.hired += book.asks.filter(({ k, state }) => k === 'hire' && state === 'passed').length;
      seen.fired += book.asks.filter(({ k, state }) => k === 'fire' && state === 'passed').length;
      seen.may += book.may.size;
      seen.sold += book.asks.filter(({ sale }) => sale?.taken).length;
      seen.closed += book.closes && book.closes.at <= story.now ? 1 : 0;
    }
    // (The stories are about something.)
    if (seeds.length >= 100) for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(seeds.length / 25);
    if (env.COMPANY_LOG) console.log(seen);
  }, 120_000);
});
