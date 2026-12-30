// Random stories of four players who sell each other shares of a company on the market's board, buy some, and take some back.
// Meanwhile a node gives no answer now and then, something that was sent never arrives, blocks of Chia are undone, a page is
// loaded again, days go by, and somebody loses their computer. In the end each player's list, their news, their wallet and
// what they see for sale have to say what is so on the chain.
//
// SHARES_RUNS=500 for more of them, SHARES_FROM=500 for others, SHARES_SEED=17 for one alone. One that comes out wrong is told.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OfferAsk } from './chiaOffers';
import { Member, allMeet, readCode, toChia } from './companyTestKit';
import type { Signed } from './market';
import type { ForSale } from './marketShares';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import type { Deal, Standing } from './sharesHere';
import { SharesChain, homeOf, type Offered } from './sharesTestKit';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.SHARES_RUNS ?? 24);
const [MINUTE, HOUR, DAY] = [60_000, 60 * 60_000, 24 * 60 * 60_000];
/** 0.02 test coins, in mojos. */
const EACH = 20_000_000_000;
const WALLETS = ['Ann', 'Ben', 'Cid', 'Dee'];

/** Numbers in [0, 1) that a seed gives, the same each time. */
function draws(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Four that somebody plays on, and two that are still in their boxes. */
const computers: Member[] = [];
let [co, asset, began]: [string, string, number] = ['', '', 0];
/** As it is when a story begins: they have 40, 30, 20 and 10 shares of Acme. */
let acme: SharesChain;
beforeAll(async () => {
  await readCode();
  beginGames();
  began = Date.now();
  chanceIs(draws(0));
  acme = new SharesChain(() => Date.now());
  for (const name of [...WALLETS, 'Eve', 'Fay']) computers.push((await Member.make(name)).on(acme, WALLETS.includes(name) ? name : ''));
  const [ann, ...others] = computers;
  co = ann.found('Acme');
  for (const [i, shares] of [30, 20, 10].entries()) ann.give(co, others[i], shares, i / 10);
  for (const one of others) one.as(({ books }) => books.lookFor(co));
  await allMeet(computers, co);
  await toChia(acme, computers.slice(0, 4), co);
  await allMeet(computers, co);
  for (let i = 0; i < 30; i += 1) {
    for (const one of computers) one.as(({ books, chain }) => (chain.lookAt(co), books.tendCompanies()));
    await pass(1_000);
  }
  for (const one of computers) expect([one.name, one.company(co)]).toMatchObject([one.name, { unread: false, chia: { code: 'ACME', isFirst: true } }]);
  asset = ann.company(co)!.chia!.asset;
}, 60_000);
afterAll(() => {
  for (const one of computers) one.as(() => one.game.market.closeBoard());
  endGames();
});

const isThere = ({ taken, back }: Offered): boolean => !taken && back === undefined;

/** What happened in all the stories: a kind of thing that never did isn't tested. */
const did = new Map<string, number>();
const note = (what: string): void => void did.set(what, (did.get(what) ?? 0) + 1);

/** What a computer had to say of one deal, last. */
interface Told {
  deal: Deal;
  how: Standing;
}

class Story {
  readonly chain = acme.copy();
  /** Who plays with which wallet now, … */
  readonly at = new Map<string, Member>();
  private readonly spare = computers.slice(4);
  /** …and whose computer that is not the first one of. */
  readonly anew = new Set<string>();
  readonly lists = new Map<Member, Map<string, Told>>();
  readonly news = new Map<Member, string[]>();
  /** What the player at each computer is looking at. */
  private readonly looks = new Map<Member, { market: boolean; mine: boolean; wallet: boolean }>();
  private readonly told: string[] = [];
  private readonly next: () => number;

  constructor(readonly seed: number) {
    this.next = draws(seed);
    chanceIs(this.next, Math.ceil((Date.now() - began) / DAY) * DAY);
    for (const [i, one] of computers.entries()) {
      for (const key of ['ssf-market-shares', 'ssf-market-mine', 'ssf-market-untold']) one.game.kept.delete(key);
      one.as(({ market }) => market.forgetSharesForTest());
      one.game.startAnew(computers[0].game);
      if (WALLETS[i]) this.sits(one, WALLETS[i]);
    }
    for (const one of computers) for (const key of [...one.game.entries.keys()]) one.game.entries.delete(key);
  }
  private sits(one: Member, wallet: string): void {
    this.at.set(wallet, one);
    this.lists.set(one, new Map());
    this.news.set(one, []);
    one.as(({ books, shares, offers }) => {
      shares.setSharesLane(this.chain.lane(wallet));
      offers.setOffersLane(this.chain.trades(wallet));
      books.lookFor(co);
    });
  }

  log(...what: unknown[]): void {
    this.told.push(`${((Date.now() - began) / HOUR).toFixed(2)} h, ${this.chain.height}: ${what.join(' ')}`);
  }
  toString = (): string => `SHARES_SEED=${this.seed}\n${this.told.join('\n')}`;
  under = (n: number): number => Math.floor(this.next() * n);
  often = (chance: number): boolean => this.next() < chance;
  one = <T>(from: readonly T[]): T => from[this.under(from.length)];
  mixed = <T>(all: readonly T[]): T[] => all.map((one) => [this.next(), one] as const).sort(([a], [b]) => a - b).map(([, one]) => one);

  // ── What the games do by themselves ──

  /** So many seconds. */
  async live(seconds = 1): Promise<void> {
    for (let i = 0; i < seconds; i += 1) {
      for (const one of this.at.values()) {
        const { market, mine, wallet } = this.looks.get(one) ?? { market: false, mine: false, wallet: false };
        if (market) this.sales(one);
        one.as(({ books, chain, market: page }) => {
          chain.lookAt(co);
          books.tendCompanies();
          if (mine) page.lookForOwn();
          if (wallet) page.sharesStock();
          void page.tendShares();
        });
      }
      for (const one of this.at.values()) for (const other of this.at.values()) if (one !== other && this.often(0.5)) one.game.meet(other.game);
      await pass(1_000);
      for (const [wallet, one] of this.at) this.hear(wallet, one);
    }
  }
  /** What is new at one computer. */
  private hear(wallet: string, one: Member): void {
    const list = this.lists.get(one)!;
    one.as(({ market }) => {
      for (const text of market.tradeNews()) {
        this.news.get(one)!.push(text);
        this.log(`${wallet} hears: ${text}`);
      }
      for (const deal of market.deals()) {
        const [key, how] = [`${deal.text} ${deal.at}`, market.standing(deal)];
        const had = list.get(key);
        if (had?.how !== how) this.log(`${wallet}: ${deal.k} ${deal.shares}, ${how}`);
        // (What is over stays as it was.)
        if (had?.deal.over !== undefined) expect([deal, how], `${this}`).toEqual([had.deal, had.how]);
        list.set(key, { deal, how });
      }
    });
  }
  sales = (one: Member): ForSale[] => one.as(({ market }) => {
    one.game.market.wantBoard();
    const sales = market.sharesNow();
    market.lookInto(sales);
    return sales;
  });

  // ── What the players do ──

  private async does(wallet: string, what: string, op: OfferAsk['op'], step: (code: Member['code']['market']) => ReturnType<Member['code']['market']['takeBack']>): Promise<string> {
    const one = this.at.get(wallet)!;
    // (Its answer is lost on its way, or it never heard of it.)
    const silent = this.often(0.15) ? this.one([null, 'unheard' as const]) : undefined;
    const move = await one.as(({ market }) => step(market));
    if (silent !== undefined) this.chain.insteadOf.set(op, [silent]);
    const done = 'go' in move ? await one.as(move.go) : move;
    if (silent !== undefined && 'go' in move) note(silent ? 'never answered' : 'never heard');
    this.chain.insteadOf.clear();
    this.log(`${wallet} ${what}${silent === undefined || !('go' in move) ? '' : silent ? ' (no answer)' : ' (not heard)'}: ${done.say}`);
    if (done.isDone && silent === undefined) note(what.split(' ')[0]);
    return done.say;
  }
  private async sell(wallet: string): Promise<void> {
    const free = this.freeOf(wallet);
    if (free < 1) return;
    const shares = 1 + this.under(Math.min(free, 25));
    const [each, days] = [this.one([EACH, 1_300_000_000, 7 * EACH]), this.one([1, 1, 3])];
    await this.does(wallet, `sells ${shares}`, 'make', (market) => market.sell(co, shares, each, days));
  }
  private async buy(wallet: string): Promise<void> {
    const one = this.at.get(wallet)!;
    const sales = this.sales(one);
    if (!sales.length) return;
    const sale = this.one(sales);
    const said = await this.does(wallet, `buys ${sale.shares}`, 'take', (market) => market.buy(sale));
    // What it says of MINE is there.
    if (said.includes('under MINE')) expect(one.as(({ market }) => market.standingNow().map(({ text }) => text)), `${this}`).toContain(sale.text);
  }
  private async takeBack(wallet: string): Promise<void> {
    const standing = this.at.get(wallet)!.as(({ market }) => market.standingNow());
    if (!standing.length) return;
    const deal = this.one(standing);
    await this.does(wallet, `takes back ${deal.shares}`, 'back', (market) => market.takeBack(deal));
  }
  /** Somebody buys with another program, from whoever it is. */
  private strange(): void {
    const [text, offer] = this.one([...this.chain.offers]) ?? [];
    if (!text) return;
    const { give, want } = offer;
    const done = this.chain.trade('Zed', { op: 'take', text, give, want, fee: 1e9 });
    this.log(`somebody else buys ${give.amount / 1000}: ${done.ok ? 'on its way' : done.error}`);
    if (done.ok) note('strange');
  }
  private async lose(wallet: string): Promise<void> {
    const [old, fresh] = [this.at.get(wallet)!, this.spare.pop()];
    if (!fresh) return;
    old.as(() => old.game.market.closeBoard());
    this.chain.loseTexts(wallet);
    this.anew.add(wallet);
    this.sits(fresh, wallet);
    this.looks.set(fresh, { market: false, mine: true, wallet: false });
    this.log(`${wallet} loses the computer`);
    note('lost');
    await this.live(5);
  }

  async step(): Promise<void> {
    const [wallet, dice] = [this.one(WALLETS), this.under(100)];
    if (dice < 14) await this.sell(wallet);
    else if (dice < 40) await this.buy(wallet);
    else if (dice < 47) await this.takeBack(wallet);
    else if (dice < 66) {
      const n = 1 + this.under(3);
      this.log(`${n} blocks`);
      this.chain.block(n);
      await skip(n * MINUTE);
    } else if (dice < 72) {
      const n = 1 + this.under(4);
      this.log(`the last ${n} blocks are undone, and others come`);
      this.chain.undo(n, this.mixed);
      this.chain.block(n + this.under(2));
      note('undone');
    } else if (dice < 75) {
      this.log('what was sent never arrives');
      if (this.chain.waits.length) note('never arrives');
      this.chain.lose();
    } else if (dice < 80) this.strange();
    else if (dice < 84) {
      this.log(`${wallet} loads the page again`);
      this.at.get(wallet)!.as(({ market }) => market.forgetSharesForTest());
    } else if (dice < 87) {
      const text = this.one([...this.chain.offers.keys()]);
      if (text && this.chain.unknown.size < 2) {
        this.log("the chain doesn't know the coins of one of them");
        this.chain.unknown.add(text);
        note('unknown');
      } else {
        this.log('it does');
        this.chain.unknown.clear();
      }
    } else if (dice < 89) await this.lose(wallet);
    else if (dice < 92) {
      const [to, free] = [this.one(WALLETS), this.freeOf(wallet)];
      if (to !== wallet && free >= 1) {
        const shares = 1 + this.under(free);
        const done = this.chain.answer(wallet, { op: 'send', asset, to: homeOf(to), amount: shares * 1_000, fee: 1e9 });
        this.log(`${wallet} sends ${shares} to ${to}: ${done.ok ? 'on their way' : done.error}`);
        if (done.ok) note('sends');
      }
    } else {
      const ms = this.often(0.7) ? this.under(HOUR) : this.under(DAY);
      this.log(`${(ms / HOUR).toFixed(1)} h go by`);
      if (this.often(0.5)) this.chain.block();
      await skip(ms);
      if (this.often(0.5)) this.chain.block(7);
    }
    for (const one of this.at.values()) if (this.often(0.3)) this.looks.set(one, { market: this.often(0.7), mine: this.often(0.4), wallet: this.often(0.3) });
    await this.live(this.under(4));
  }
  /** Nothing is on its way any more, and everybody has a look at all there is. */
  async settle(): Promise<void> {
    this.log('nothing else happens');
    this.chain.unknown.clear();
    for (const one of this.at.values()) this.looks.set(one, { market: true, mine: true, wallet: true });
    for (const minutes of [1, 1, 5, 31]) {
      this.chain.block(4);
      await skip(minutes * MINUTE);
      await this.live(minutes > 1 ? 30 : 5);
    }
  }

  // ── What is so ──

  private freeOf(wallet: string): number {
    const lie = [...this.chain.offers.values()].filter((one) => one.wallet === wallet && isThere(one) && one.ends * 1000 > Date.now() - 10 * MINUTE);
    return Math.floor((this.chain.held(asset, homeOf(wallet)) - lie.reduce((sum, { holds }) => sum + holds, 0)) / 1000);
  }

  check(): void {
    const { chain, at, lists, news } = this;
    const [now, all] = [Date.now(), [...chain.offers.values()]];
    expect(chain.waits, `${this}`).toEqual([]);
    const because = (what: string): string => `${what}\n${this}`;
    for (const [wallet, one] of at) {
      const isFirst = !this.anew.has(wallet);
      const [sells, buys] = [[...lists.get(one)!.values()].filter(({ deal }) => deal.k === 'sells'), [...lists.get(one)!.values()].filter(({ deal }) => deal.k === 'buys')];
      // What they bought is theirs, and what they didn't get isn't.
      const got = buys.filter(({ how }) => how === 'done').map(({ deal }) => deal.text).sort();
      const has = all.filter(({ taken }) => taken?.by === wallet).map(({ text }) => text).sort();
      if (isFirst) expect(got, because(`${wallet} has bought`)).toEqual(has);
      else expect(got.filter((text, i) => !has.includes(text) || got[i + 1] === text), because(`${wallet} has bought`)).toEqual([]);
      const last = one.as(({ market }) => market.deals().filter((deal) => deal.k === 'buys').map((deal) => market.standing(deal)));
      expect(last.filter((how) => how !== 'done' && how !== 'lost'), because(`${wallet} still waits`)).toEqual([]);
      // What they sell is there, as it is.
      if (isFirst) for (const { text, give } of all.filter((offer) => offer.wallet === wallet && isThere(offer) && offer.ends * 1000 > now)) {
        expect(sells.filter(({ deal }) => deal.text === text).length, because(`${wallet} sells ${give.amount / 1000}`)).toBe(1);
      }
      let sold = 0;
      for (const { deal, how } of sells) {
        const { taken, back, ends } = chain.offers.get(deal.text)!;
        const time = ends * 1000 + 10 * MINUTE - now;
        if (taken) sold += deal.shares;
        if (Math.abs(time) < MINUTE) continue;
        expect(taken ? ['done'] : back !== undefined ? ['back', 'ended'] : time > 0 ? ['open'] : ['ended'], because(`${wallet} sells ${deal.shares}: ${how}`)).toContain(how);
      }
      // They were told of each thing once.
      const told = (words: RegExp): RegExpMatchArray[] => news.get(one)!.flatMap((text) => [...text.matchAll(words)]);
      expect(told(/ that you bought (is|are) in your wallet/g).length, because(`${wallet} is told what came`)).toBe(got.length);
      expect(told(/^📜 You did not get the /g).length, because(`${wallet} is told what didn't come`)).toBe(buys.filter(({ how, deal }) => how === 'lost' && deal.over !== undefined).length);
      expect(told(/^📜 Somebody bought your (\d+) shares? of Acme for /g).reduce((sum, [, shares]) => sum + Number(shares), 0), because(`${wallet} is told what was sold`)).toBe(sold);
      // What is in their wallet.
      expect(one.as(({ market }) => market.sharesStock())?.[0]?.units ?? 0, because(`${wallet} has`)).toBe(chain.held(asset, homeOf(wallet)));
      // What they see for sale is what can be bought, each once.
      const listed = new Set(([...one.game.entries.values()] as (Signed & { shares?: { text: string } })[]).flatMap(({ shares: is }) => (is ? [is.text] : [])));
      const open = all.filter((offer) => isThere(offer) && offer.ends * 1000 > now + 3 * MINUTE && listed.has(offer.text));
      const seen = this.sales(one).filter(({ until }) => until > now + 3 * MINUTE);
      expect(seen.map(({ text }) => text).sort(), because(`${wallet} sees`)).toEqual(open.map(({ text }) => text).sort());
      // …and what they have for sale is there, unless they wanted it back.
      for (const { deal, how } of sells) if (how === 'open' && !deal.back && deal.until > now + 3 * MINUTE) expect([...listed], because(`${wallet} has ${deal.shares} for sale`)).toContain(deal.text);
    }
    // No share is lost, and none came from nowhere.
    const homes = [...WALLETS, 'Zed'].map((wallet) => chain.held(asset, homeOf(wallet)));
    expect(homes.filter((units) => units < 0), `${this}`).toEqual([]);
    expect(homes.reduce((sum, units) => sum + units, 0), `${this}`).toBe(100_000);
  }
  /** Much later their games still know whose shares those are that are in their wallets, also where its book doesn't say that
   *  they are theirs. */
  async muchLater(): Promise<void> {
    await skip(40 * DAY);
    await this.live(15);
    for (const [wallet, one] of this.at) {
      const units = this.chain.held(asset, homeOf(wallet));
      if (!units) continue;
      expect(one.as(({ market }) => market.sharesStock()?.map(({ company }) => company.name)), `${wallet} has ${units / 1000} shares\n${this}`).toEqual(['Acme']);
      if (!one.as(({ books }) => books.myCompanies().length)) note('knows them still');
    }
  }
}

describe('players who sell each other shares', () => {
  const parts = 4;
  const seeds = env.SHARES_SEED ? [Number(env.SHARES_SEED)] : Array.from({ length: RUNS }, (_, i) => i + Number(env.SHARES_FROM ?? 1));
  for (let part = 0; part < parts; part += 1) {
    it(`have on their screens what is so on the chain, in the end (${part + 1} of ${parts})`, { timeout: 60_000 + RUNS * 1_000 }, async () => {
      for (const seed of seeds.filter((_, i) => i % parts === part)) {
        const story = new Story(seed);
        for (let step = 0; step < 45; step += 1) await story.step();
        await story.settle();
        story.check();
        await story.muchLater();
      }
    });
  }
  it.runIf(seeds.length >= 24)('went through all that there is to go through', () => {
    expect(['sells', 'buys', 'takes', 'sends', 'strange', 'never answered', 'never heard', 'undone', 'never arrives', 'unknown', 'lost', 'knows them still'].filter((what) => !did.get(what))).toEqual([]);
  });
});
