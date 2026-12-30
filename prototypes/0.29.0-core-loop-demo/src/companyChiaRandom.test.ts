// Random stories of players whose company's shares go to Chia, and who then sell some there and decide things, while
// their computers are out of touch and see the chain at different times. One of them may cheat: the founder leaves
// somebody out, somebody makes up a gift, or says that others said yes. In the end everybody hears of everything, each
// in another order, and has to read the same, and nothing is decided but by who had enough right after that block.
//
// COMPANY_RUNS=2000 for more of them, COMPANY_FROM=500 for others, COMPANY_SEED=17 for one alone, COMPANY_LOG=1 to have it told.

import { describe, expect, it } from 'vitest';
import {
  NEEDS, SHARES, askToFire, askToHire, asLine, byTime, found, giveShares, goToChia, isQuestion, isWritten, lineId, makeShares, readBook, sayDecided, sayYes, signLine, speakFor,
  type Company, type Line, type Written,
} from './companyBook';
import { UNITS, markBytes, type Answers } from './companyOnChia';
import { SharesChain, allAnswers, homeOf, proofOf } from './sharesTestKit';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.COMPANY_RUNS ?? 40);
const HOUR = 60 * 60_000;
const START = 1_800_000_000_000;
const NAMES = ['ann', 'ben', 'cid', 'dee', 'eve'];
const keyOf = (name: string): string => name.padEnd(43, '_');
const nameOf = (key: string): string => key.replace(/_+$/, '');
const signedBy = (who: string) => (bytes: Uint8Array): string => `${who}-${bytes.length}`.padEnd(86, 's');

/** What somebody plays on: what it has heard of, and what it has read of the chain. */
class Computer {
  heard = new Map<string, Line>();
  answers: Answers | undefined;
  constructor(readonly who: string, readonly story: Story) {}
  me = (back = 0) => ({ key: keyOf(this.who), now: this.story.now - back });
  read = (answers = this.answers, heard = this.heard): Company => readBook(this.story.co, heard, this.story.now, undefined, answers)!;
  look(): Company {
    this.answers = allAnswers(this.story.chain, this.story.co, this.heard, this.story.now, this.read);
    return this.read();
  }
  hear(lines: Iterable<[string, Line]>): void {
    for (const [id, line] of [...lines].sort(byTime)) if (!this.heard.has(id)) this.heard.set(id, line);
  }
  sign<L extends Line>(written: Written<L>): string | null {
    if (!isWritten(written)) return null;
    const line = asLine(signLine(written.line, signedBy(this.who)));
    if (!line) return null;
    const id = lineId(line);
    this.heard.set(id, line);
    this.story.all.set(id, line);
    this.story.log(`${this.who} signs ${line.k} ${id.slice(0, 5)}`, 'to' in line ? line.to.slice(0, 5) : 'who' in line ? nameOf(line.who) : '');
    return id;
  }
}

class Story {
  now = START;
  co = '';
  readonly all = new Map<string, Line>();
  readonly chain = new SharesChain(() => this.now, (by, bytes, sig) => sig === signedBy(nameOf(by))(bytes));
  readonly computers = NAMES.map((who) => new Computer(who, this));
  /** Did somebody have a share, by a line that the founder's leave out? */
  isLeftOut = false;
  asset = '';
  /** Whose wallets have said that they are Eve's. (Nobody but who has such a wallet can have it say so. That is no cheat, and what is in it counts for her.) */
  private readonly eves = new Set<string>();
  private n: number;
  constructor(readonly seed: number) {
    this.n = seed * 7919 + 13;
  }
  log(...what: unknown[]): void {
    if (env.COMPANY_LOG) console.log(Math.round((this.now - START) / HOUR), this.chain.height, ...what);
  }
  chance = (): number => {
    this.n = (this.n * 48271) % 2147483647;
    return this.n / 2147483647;
  };
  pick = <T>(from: readonly T[]): T => from[Math.floor(this.chance() * from.length)];
  later(hours: number): void {
    this.now += 1 + Math.floor(this.chance() * hours * HOUR);
  }
  meet(some = this.computers): void {
    for (const one of some) for (const other of some) one.hear(other.heard);
  }

  /** The founder's node makes them by this line. */
  make(ann: Computer, moved: string): void {
    const line = ann.heard.get(moved)!;
    if (line.k !== 'moved') return;
    const goes = line.of.map((id) => ann.heard.get(id)!);
    const hands = goes.map((one) => ({ to: homeOf(nameOf(one.by)), shares: one.k === 'goes' ? one.of.reduce((sum, [, a, b]) => sum + b - a + 1, 0) : 0 }));
    const [one] = goes;
    const done = this.chain.answer('ann', { op: 'found', fee: 1e12, company: this.co, line: moved, by: line.by, sig: signedBy('ann')(markBytes('testnet11', this.co, moved)), code: one.k === 'goes' ? one.code : '', hands });
    this.log('…makes them', done.ok, done.error);
  }
  /** Before that: gifts, questions, answers. */
  numbered(): void {
    const one = this.pick(this.computers);
    const book = one.read();
    const [other, open] = [this.pick(NAMES), book.asks.filter(({ state }) => state === 'open')];
    const dice = this.chance();
    if (dice < 0.5) one.sign(giveShares(book, one.me(), keyOf(other), other, 1 + Math.floor(this.chance() * 25), this.chance()));
    else if (dice < 0.7) one.sign(askToHire(book, one.me(), keyOf(other), other));
    else if (dice < 0.8) one.sign(askToFire(book, one.me(), this.pick(book.managers)?.who ?? ''));
    else if (open.length) one.sign(sayYes(book, one.me(), this.pick(open)));
  }
  /** All of them sign that theirs go there; or the founder makes them by a copy of the book in which some have none. */
  go(): void {
    const [ann] = this.computers;
    if (this.seed % 5 === 0) {
      const old = new Computer('ann', this);
      const gifts = [...ann.heard].filter(([, { k }]) => k === 'gave');
      const upTo = Math.floor(this.chance() * gifts.length);
      old.hear([...ann.heard].filter(([id, { k }]) => k === 'made' || gifts.slice(0, upTo).some(([one]) => one === id)));
      const holders = new Set(old.read().shares.keys());
      for (const who of holders) {
        // (Each of those signs for what they had then: the founder shows them the old copy.)
        const one = new Computer(nameOf(who), this);
        one.hear(old.heard);
        const id = one.sign(goToChia(one.read(), one.me(), 'ACME', proofOf(one.who, this.co, who)));
        if (id) for (const each of [old, ann]) each.heard.set(id, this.all.get(id)!);
      }
      old.look();
      const moved = old.sign(makeShares(old.read(), old.me()));
      if (!moved) return;
      ann.heard.set(moved, this.all.get(moved)!);
      this.make(old, moved);
      this.isLeftOut = upTo < gifts.length;
      return;
    }
    this.meet();
    for (const one of this.computers) one.sign(goToChia(one.read(), one.me(), 'ACME', proofOf(one.who, this.co, keyOf(one.who))));
    this.meet();
    ann.look();
    const moved = ann.sign(makeShares(ann.read(), ann.me()));
    if (moved) this.make(ann, moved);
  }
  /** …and after it: sales, and what is decided there. */
  onChia(): void {
    const one = this.pick(this.computers);
    const [book, other] = [one.look(), this.pick(NAMES)];
    const open = book.asks.filter(({ state }) => state === 'open');
    const enough = open.filter(({ count, needs }) => count >= needs);
    const has = this.chain.held(this.asset, homeOf(one.who));
    const dice = this.chance();
    if (dice < 0.3) this.sell(one);
    else if (dice < 0.4 && has >= UNITS) one.sign(speakFor(book, one.me(), one.who, proofOf(one.who, this.co, keyOf(one.who)), this.chain.height));
    else if (dice < 0.5) one.sign(askToHire(book, one.me(), keyOf(other), other));
    else if (dice < 0.55) one.sign(askToFire(book, one.me(), this.pick(book.managers)?.who ?? ''));
    else if (dice < 0.8 && open.length) one.sign(sayYes(book, one.me(), this.pick(open)));
    else if (enough.length) this.decide(one, one.sign(sayDecided(book, one.me(), this.pick(enough))));
  }
  /** Those who are in touch say yes to the same thing, and one of them has that on the chain, while somebody may sell. */
  agree(): void {
    const some = this.computers.filter(() => this.chance() < 0.85);
    if (!some.length) return;
    this.meet(some);
    for (const one of some) if (this.chain.held(this.asset, homeOf(one.who)) >= UNITS && !one.look().shares.has(keyOf(one.who))) one.sign(speakFor(one.read(), one.me(), one.who, proofOf(one.who, this.co, keyOf(one.who)), this.chain.height));
    this.meet(some);
    const [who, first] = [this.pick(NAMES), some[0]];
    const old = first.look().asks.find(({ state, id }) => state === 'open' && this.all.get(id)!.by !== keyOf('eve'));
    for (const one of some) {
      const book = one.look();
      const ask = old && book.asks.find(({ id }) => id === old.id);
      const written: Written<Line> = ask ? sayYes(book, one.me(), ask) : askToHire(book, one.me(), keyOf(who), who);
      if (one.sign(written)) for (const other of some) other.hear(one.heard);
      this.later(0.1);
    }
    const one = this.pick(some);
    if (this.chance() < 0.4) this.sell(this.pick(this.computers));
    if (this.chance() < 0.3) this.chain.block();
    const enough = one.look().asks.filter(({ state, count, needs }) => state === 'open' && count >= needs);
    if (enough.length) this.decide(one, one.sign(sayDecided(one.read(), one.me(), this.pick(enough))));
    if (this.chance() < 0.3) this.sell(this.pick(this.computers));
    this.chain.block();
  }
  sell(one: Computer): void {
    const [other, has] = [this.pick(NAMES), this.chain.held(this.asset, homeOf(one.who))];
    const units = Math.min(has, this.chance() < 0.8 ? UNITS * (1 + Math.floor(this.chance() * 30)) : 1 + Math.floor(this.chance() * 5_000));
    if (!units || other === one.who) return;
    this.log(`${one.who} sends ${units} to ${other}`);
    this.chain.move(this.asset, one.who, other, units);
  }
  decide(one: Computer, line: string | null): void {
    if (!line) return;
    const by = keyOf(one.who);
    const done = this.chain.answer(one.who, { op: 'decide', fee: 1e12, company: this.co, line, by, sig: signedBy(one.who)(markBytes('testnet11', this.co, line)), asset: this.asset });
    this.log(`…${one.who} has that on the chain`, line.slice(0, 5), done.ok, done.error);
  }
  /** Eve says that something is decided which isn't, or that somebody gave her shares long ago. */
  cheat(): void {
    const eve = this.computers[4];
    const [book, me] = [eve.look(), eve.me(Math.floor(this.chance() * 60) * HOUR)];
    const [open, dice] = [book.asks.filter(({ state }) => state === 'open'), this.chance()];
    if (dice < 0.5 && open.length && book.chia) {
      const [ask, lines] = [this.pick(open), [...eve.heard]];
      const some = (of: (line: Line) => boolean): string[] => lines.filter(([, line]) => of(line) && this.chance() < 0.7).map(([id]) => id);
      const as = this.chance() < 0.5 ? book.chia.wallets.map(({ line }) => line) : some(({ k }) => k === 'goes' || k === 'speaks');
      const yes = some((line) => line.k === 'yes' && (line.to === ask.id || this.chance() < 0.1));
      this.decide(eve, eve.sign({ line: { v: 1, k: 'done', co: this.co, by: me.key, at: me.now, to: ask.id, yes, as } }));
    } else if (dice < 0.8) {
      const old = new Map([...eve.heard].filter(([, { k }]) => k === 'made' || k === 'gave'));
      const then = eve.read(undefined, old);
      eve.sign(giveShares({ ...then, unread: false, chia: undefined }, me, keyOf(this.pick(NAMES)), 'x', 1 + Math.floor(this.chance() * 5), this.chance()));
    } else {
      const [whose, speaksFor] = [this.pick(NAMES), this.pick(NAMES)];
      if (eve.sign(speakFor(book, me, 'eve', proofOf(whose, this.co, me.key.replace('eve', speaksFor)), this.chain.height - Math.floor(this.chance() * 5))) && speaksFor === 'eve') this.eves.add(whose);
    }
  }

  tell(): void {
    const [ann] = this.computers;
    this.co = ann.sign(found(ann.me(), 'Ann', 'Acme', `s${this.seed}`))!;
    for (const other of NAMES.slice(1)) ann.sign(giveShares(ann.read(), ann.me(), keyOf(other), other, 5 + Math.floor(this.chance() * 25), this.chance()));
    this.meet();
    for (let step = 0; step < 12; step += 1) {
      this.later(3);
      this.numbered();
      if (this.chance() < 0.5) this.meet();
    }
    this.meet();
    this.later(1);
    this.go();
    this.chain.block();
    if (this.seed % 5) this.meet();
    this.asset = this.chain.left.find(({ made }) => made)?.made?.asset ?? '';
    if (!this.asset) return;
    for (let step = 0; step < 45; step += 1) {
      this.later(this.chance() < 0.1 ? 40 : 3);
      const dice = this.chance();
      if (dice < 0.5) this.onChia();
      else if (dice < 0.6) this.cheat();
      else if (dice < 0.7) this.agree();
      else if (dice < 0.85) this.chain.block();
      else this.pick(this.computers).hear(this.pick(this.computers).heard);
    }
    this.chain.block();
    for (const one of this.computers) {
      const rest = [...this.all];
      while (rest.length) one.hear(rest.splice(0, 1 + Math.floor(this.chance() * 9)));
    }
  }

  check(): { decided: number; sold: number; leftOut: number } {
    const books = this.computers.map((one) => one.look());
    // A game that had heard of a gift which the founder leaves out stays with the gift; the others all read the same.
    const [stay, go] = [books.filter(({ chia }) => !chia), books.filter(({ chia }) => chia)];
    if (this.asset && !this.isLeftOut) expect(stay.length).toBe(0);
    for (const book of stay) if (this.asset) expect(book.doubts.map(({ k }) => k)).toContain('left-out');
    for (const book of go) expect(plain(book)).toEqual(plain(go[0]));
    for (const book of stay) expect({ ...plain(book), doubts: [] }).toEqual({ ...plain(stay[0]), doubts: [] }); // (each names the gift that it had heard of)
    for (const [i, book] of books.entries()) {
      expect(book.unread).toBe(false);
      expect(sumOf([...book.shares.values()].map((shares) => Math.round(shares * UNITS)))).toBeLessThanOrEqual(SHARES * UNITS);
      const one = this.computers[i];
      // Out of what counts alone comes the same again. (But for gifts that somebody made up later.)
      const again = one.read(one.answers, new Map([...one.heard].filter(([id]) => book.counts.has(id))));
      expect({ ...plain(again), doubts: seriousOf(again) }).toEqual({ ...plain(book), doubts: seriousOf(book) });
      if (!book.chia) continue;
      const theirs = new Map(book.chia.wallets.map(({ home, units }) => [home, units]));
      for (const [home, units] of theirs) expect(units).toBe(this.chain.held(this.asset, home));
    }
    const [book] = go as (Company | undefined)[];
    const said = (to: string): Set<string> => new Set([...this.all].filter(([id, line]) => id === to || (line.k === 'yes' && line.to === to && !line.of.length)).map(([, { by }]) => nameOf(by)));
    /** By the true story: how much had those who ever said yes to it, right after that block? */
    const most = (ask: string, height: number): number => {
      const by = said(ask);
      return sumOf([...by, ...(by.has('eve') ? [...this.eves].filter((who) => !by.has(who)) : [])].map((who) => this.chain.held(this.asset, homeOf(who), height)));
    };
    let decided = 0;
    for (const { height, at, line } of book ? this.chain.left.filter(({ made }) => !made) : []) {
      const done = this.all.get(line)!;
      if (done.k !== 'done') throw new Error('what is that?');
      const ask = book!.asks.find(({ id }) => id === done.to);
      const question = this.all.get(done.to)!;
      if (!isQuestion(question)) continue;
      const enough = most(done.to, height) >= NEEDS[question.k] * UNITS;
      if (ask?.state === 'passed' && ask.passed === Math.floor(at / 1000) * 1000) { // (the node tells the time in seconds)
        expect(enough, `${line.slice(0, 5)} decides it`).toBe(true);
        decided += 1;
      }
      // Whatever an honest player had decided with enough of the shares is decided, if they still had one then.
      const hasOne = !this.eves.has(nameOf(done.by)) && this.chain.held(this.asset, homeOf(nameOf(done.by)), height) >= UNITS;
      if (nameOf(done.by) !== 'eve' && ask && enough && hasOne && this.isFair(done.to, done, height)) expect(ask.state, `${line.slice(0, 5)} was enough`).toBe('passed');
    }
    return { decided, sold: book ? [...book.shares.values()].filter((n) => n % 1).length : 0, leftOut: stay.length && this.asset ? 1 : 0 };
  }
  /** Did those named in it have enough? */
  private isFair(to: string, { yes }: { yes: string[] }, height: number): boolean {
    const by = new Set([this.all.get(to)!.by, ...yes.map((id) => this.all.get(id)!.by)].map(nameOf));
    const question = this.all.get(to)!;
    return isQuestion(question) && sumOf([...by].filter((who) => !this.eves.has(who)).map((who) => this.chain.held(this.asset, homeOf(who), height))) >= NEEDS[question.k] * UNITS;
  }
}
const seriousOf = ({ doubts }: Company): object[] => doubts.filter(({ k }) => k !== 'twice');
const sumOf = (all: Iterable<number>): number => [...all].reduce((a, b) => a + b, 0);
const plain = ({ hands, said: _, asked: __, counts, asks, ...rest }: Company): object => ({
  ...rest,
  hands: hands.map(({ had, who }) => `${had}${who}`),
  counts: [...counts].sort(),
  asks: asks.map(({ yes, ...ask }) => ({ ...ask, yes: [...yes].sort((a, b) => a - b) })),
});

describe('a company whose shares go to Chia while its players are out of touch', () => {
  it('reads the same for all of them in the end', () => {
    const seeds = env.COMPANY_SEED ? [Number(env.COMPANY_SEED)] : Array.from({ length: RUNS }, (_, i) => i + Number(env.COMPANY_FROM ?? 1));
    const seen = { onChia: 0, decided: 0, sold: 0, leftOut: 0 };
    for (const seed of seeds) {
      const story = new Story(seed);
      try {
        story.tell();
        const { decided, sold, leftOut } = story.check();
        seen.onChia += story.asset ? 1 : 0;
        seen.decided += decided;
        seen.sold += sold;
        seen.leftOut += leftOut;
      } catch (e) {
        throw Object.assign(e as Error, { message: `COMPANY_SEED=${seed}: ${(e as Error).message}` });
      }
    }
    if (env.COMPANY_LOG) console.log(seen);
    // (The stories are about something.)
    if (seeds.length >= 40) for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(seeds.length / 25);
  }, 120_000);
});
