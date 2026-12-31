// Random stories of four players who sell each other shares of a company on the market's board, all at once or in parts, buy
// some, and take some back. Some of it they show outside of the game as well, and there is somebody who doesn't play and buys
// and sells some there. Meanwhile a node gives no answer now and then, something that was sent never arrives, blocks of
// Chia are undone, a page is loaded again, Splash programs come and go, days go by, and somebody loses their computer. In the
// end each player's list, their news, their wallet and what they see for sale have to say what is so on the chain.
//
// SHARES_RUNS=500 for more of them, SHARES_FROM=500 for others, SHARES_SEED=17 for one alone. One that comes out wrong is told.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OfferAsk } from './chiaOffers';
import { Member, allMeet, readCode, toChia } from './companyTestKit';
import type { Signed } from './market';
import { canBuy, type ForSale } from './marketShares';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import type { Deal, Standing } from './sharesHere';
import { SharesChain, homeOf, isApart, leftOf, type Offered } from './sharesTestKit';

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
  /** What a new computer can find again of what was sold at the old one, by the ids of the offers. */
  readonly rests = new Map<Member, Set<string>>();
  /** What somebody wanted to be shown outside of the game. */
  private readonly shown = new Set<string>();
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
    // Ann sent some to a friend who doesn't play.
    if (this.often(0.6)) this.chain.move(asset, 'Ann', 'Zed', 1_000 * (1 + this.under(15)));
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
    if (this.often(0.6)) this.chain.splashes.set(wallet, { port: 4000, peers: 1 });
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
        const [key, how] = [`${market.dealKey(deal)} ${deal.at}`, market.standing(deal)];
        const had = list.get(key);
        if (had?.how !== how) this.log(`${wallet}: ${deal.k} ${deal.shares}${deal.left === undefined ? '' : ` (${deal.left} left)`}, ${how}`);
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
    const least = shares > 1 && this.often(0.7) ? 1 + this.under(Math.floor(shares / 2)) : undefined;
    const [each, days, outside] = [this.one([EACH, 1_300_000_000, 7 * EACH]), this.one([1, 1, 3]), this.often(0.4)];
    await this.does(wallet, `sells ${shares}${least ? `, ${least} at least` : ''}${outside ? ', outside as well' : ''}`, 'make', (market) => market.sell(co, shares, each, days, least, outside));
    this.wants(wallet);
  }
  /** What they want to be shown outside is on their list, from the moment they say so. */
  private wants(wallet: string): void {
    for (const { outside, text } of this.at.get(wallet)!.as(({ market }) => market.deals())) if (outside) this.shown.add(text);
  }
  /** They have one of theirs shown outside, or no longer. */
  private async show(wallet: string): Promise<void> {
    const one = this.at.get(wallet)!;
    const deal = this.one(one.as(({ market }) => market.standingNow()));
    if (!deal) return;
    if (deal.outside) one.as(({ market }) => market.hideOutside(deal));
    else {
      const move = await one.as(({ market }) => market.showOutside(deal));
      if ('go' in move) await one.as(move.go);
    }
    this.log(`${wallet} ${deal.outside ? 'no longer shows' : 'shows'} ${deal.shares} outside`);
    note(deal.outside ? 'hides' : 'shows');
    this.wants(wallet);
  }
  /** Their Splash program starts, ends, or finds others. */
  private splash(wallet: string): void {
    const is = this.one([null, { port: 4000, peers: 0 }, { port: 4000 }, { port: 4000, peers: 1 }]);
    if (is) this.chain.splashes.set(wallet, is);
    else this.chain.splashes.delete(wallet);
    this.log(`${wallet}'s Splash program: ${is ? `${is.peers ?? '?'} others` : 'none'}`);
  }
  /** Somebody who doesn't play has some of what they bought for sale outside, tells of it again, or takes it back. */
  private zed(): void {
    const { chain } = this;
    const own = [...chain.offers.values()].filter((one) => one.wallet === 'Zed' && leftOf(one) > 0 && one.back === undefined);
    const [free, dice] = [this.freeOf('Zed'), this.under(3)];
    if (dice === 0 && own.length) {
      const { text } = this.one(own);
      this.log(`Zed takes some back: ${chain.trade('Zed', { op: 'back', text, fee: 1e9 }).ok ? 'on their way' : 'too late'}`);
      note('zed takes back');
    } else if (dice === 1 || free < 1) for (const { text } of own) chain.tell(text);
    else {
      const [shares, odd] = [1 + this.under(free), this.often(0.1) ? 500 : 0];
      const least = shares > 1 && this.often(0.5) ? 1 + this.under(Math.floor(shares / 2)) : undefined;
      const ends = this.often(0.5) ? Infinity : Math.floor(Date.now() / 1000) + this.under(2 * 24 * 60 * 60);
      chain.sellOutside('Zed', asset, shares * 1000 - odd, shares * EACH, { ends, ...(least && { least: least * 1000 }) });
      this.log(`Zed sells ${shares - odd / 1000}${least ? `, ${least} at least` : ''}, outside`);
      note('zed sells');
    }
  }
  private async buy(wallet: string): Promise<void> {
    const one = this.at.get(wallet)!;
    const sales = this.sales(one);
    if (!sales.length) return;
    const sale = this.one(sales);
    await skip(1); // (nobody buys two in the same moment)
    const some = this.one(Array.from({ length: Math.ceil(sale.left) }, (_, i) => Math.min(i + 1, sale.left)).filter((n) => canBuy(n, sale)));
    const said = await this.does(wallet, `buys ${some} of ${sale.left}${sale.isOutside ? ' from outside' : ''}`, 'take', (market) => market.buy(sale, some));
    if (sale.isOutside && said.includes('on their way')) note('buys outside');
    // What it says of MINE is there.
    if (said.includes('under MINE')) expect(one.as(({ market }) => market.standingNow().map(({ text }) => this.chain.offerOf(text)!.id)), `${this}`).toContain(this.chain.offerOf(sale.text)!.id);
  }
  private async takeBack(wallet: string): Promise<void> {
    const standing = this.at.get(wallet)!.as(({ market }) => market.standingNow());
    if (!standing.length) return;
    const deal = this.one(standing);
    await this.does(wallet, `takes back ${deal.shares}`, 'back', (market) => market.takeBack(deal));
  }
  /** Somebody buys with another program, parts of a share as well, and from whoever it is. */
  private strange(): void {
    const [text, offer] = this.one([...this.chain.offers]) ?? [];
    if (!text) return;
    const { give, want, least } = offer;
    const amount = least === undefined ? give.amount : Math.min(give.amount, least + this.under(6_000));
    const done = this.chain.trade('Zed', { op: 'take', text, give: { ...give, amount }, want: { amount: (amount * want.amount) / give.amount }, fee: 1e9 });
    this.log(`somebody else buys ${amount / 1000} of ${give.amount / 1000}: ${done.ok ? 'on its way' : done.error}`);
    if (done.ok) note('strange');
  }
  private async lose(wallet: string): Promise<void> {
    const [old, fresh] = [this.at.get(wallet)!, this.spare.pop()];
    if (!fresh) return;
    old.as(() => old.game.market.closeBoard());
    const apart = new Set([...this.chain.offers.values()].filter((one) => one.wallet === wallet && isApart(one)).map(({ id }) => id));
    this.chain.loseTexts(wallet);
    this.anew.add(wallet);
    this.sits(fresh, wallet);
    this.rests.set(fresh, apart);
    this.looks.set(fresh, { market: false, mine: true, wallet: false });
    this.log(`${wallet} loses the computer, and ${apart.size} lots with it`);
    note(apart.size ? 'lost with lots' : 'lost');
    await this.live(5);
  }

  /** The chain knows its coins from then on. (What it knows nothing of a day after its end is gone for good for the page: a
   *  test network began anew. No node asks one that is so far behind.) */
  private isLate = (text: string, ms = 0): boolean => this.chain.offerOf(text)!.ends * 1000 + DAY <= Date.now() + ms + 3 * HOUR;

  async step(): Promise<void> {
    const [wallet, dice] = [this.one(WALLETS), this.under(112)];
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
        const nothing = this.one([null, this.isLate(text) ? null : ('unknown' as const)]);
        this.log(nothing ? "the chain doesn't know the coins of one of them" : 'the chain gives no answer about one of them');
        this.chain.unknown.set(text, nothing);
        note(nothing ?? 'unanswered');
      } else {
        this.log('the chain answers again');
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
    } else if (dice < 96) this.zed();
    else if (dice < 100) await this.show(wallet);
    else if (dice < 104) this.splash(wallet);
    else {
      const ms = this.often(0.7) ? this.under(HOUR) : this.under(DAY);
      this.log(`${(ms / HOUR).toFixed(1)} h go by`);
      for (const [text, nothing] of this.chain.unknown) if (nothing && this.isLate(text, ms)) this.chain.unknown.delete(text);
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
      // (Whoever sells something outside tells of it again and again.)
      if (minutes === 5) for (const { wallet, text } of this.chain.offers.values()) if (wallet === 'Zed') this.chain.tell(text);
    }
  }

  // ── What is so ──

  private freeOf(wallet: string): number {
    const lie = [...this.chain.offers.values()].filter((one) => one.wallet === wallet && !isApart(one) && one.back === undefined && leftOf(one) && one.ends * 1000 > Date.now() - 10 * MINUTE);
    return Math.floor((this.chain.held(asset, homeOf(wallet)) - lie.reduce((sum, { holds }) => sum + holds, 0)) / 1000);
  }

  check(): void {
    const { chain, at, lists, news } = this;
    const [now, all] = [Date.now(), [...chain.offers.values()]];
    expect(chain.waits, `${this}`).toEqual([]);
    const because = (what: string): string => `${what}\n${this}`;
    const left = ({ text }: Deal): number => leftOf(chain.offerOf(text)!) / 1000;
    /** (A text that somebody's new computer wrote for what is left leads there, too.) */
    const idOf = (text: string): string => chain.offerOf(text)!.id;
    for (const [wallet, one] of at) {
      const isFirst = !this.anew.has(wallet);
      const [sells, buys] = [[...lists.get(one)!.values()].filter(({ deal }) => deal.k === 'sells'), [...lists.get(one)!.values()].filter(({ deal }) => deal.k === 'buys')];
      // What they bought is theirs, and what they didn't get isn't.
      const parts = all.flatMap(({ id, parts: some }) => some.filter(({ by }) => by === wallet).map(({ amount, coin }) => ({ id, amount, coin })));
      const got = buys.filter(({ how }) => how === 'done').map(({ deal }) => `${idOf(deal.text)} ${Math.round(deal.shares * 1000)}`).sort();
      const has = parts.map(({ id, amount }) => `${id} ${amount}`).sort();
      if (isFirst) expect(got, because(`${wallet} has bought`)).toEqual(has);
      else for (const [i, what] of got.entries()) expect(has.filter((each) => each === what).length, because(`${wallet} has bought`)).toBeGreaterThanOrEqual(got.slice(0, i + 1).filter((each) => each === what).length);
      const last = one.as(({ market }) => market.deals().filter((deal) => deal.k === 'buys').map((deal) => market.standing(deal)));
      expect(last.filter((how) => how !== 'done' && how !== 'lost'), because(`${wallet} still waits`)).toEqual([]);
      // What they sell is there, as it is.
      const own = all.filter((offer) => offer.wallet === wallet && (isFirst || this.rests.get(one)!.has(offer.id)));
      for (const offer of own) {
        const [mine, isOpen] = [sells.filter(({ deal }) => idOf(deal.text) === offer.id), leftOf(offer) > 0 && offer.back === undefined];
        if (isOpen && (offer.ends * 1000 > now || isApart(offer))) expect(mine.length, because(`${wallet} sells ${offer.give.amount / 1000}`)).toBe(1);
      }
      let sold = 0;
      for (const { deal, how } of sells) {
        const offer = all.find(({ id }) => id === idOf(deal.text))!;
        const [rest, time] = [leftOf(offer), offer.ends * 1000 + 10 * MINUTE - now];
        sold += (offer.give.amount - rest) / 1000;
        if (Math.abs(time) < MINUTE) continue;
        const so = !rest ? ['done'] : offer.back !== undefined ? (offer.parts.length ? ['back'] : ['back', 'ended']) : time > 0 ? ['open'] : isApart(offer) ? ['rest'] : ['ended'];
        expect(so, because(`${wallet} sells ${deal.shares}: ${how}`)).toContain(how);
        if (deal.least !== undefined && so[0] !== 'back') expect(deal.left, because(`${wallet} sells ${deal.shares}`)).toBe(rest / 1000);
      }
      // They were told of each thing once.
      const told = (words: RegExp): RegExpMatchArray[] => news.get(one)!.flatMap((text) => [...text.matchAll(words)]);
      expect(told(/ that you bought (is|are) in your wallet/g).length, because(`${wallet} is told what came`)).toBe(got.length);
      expect(told(/^📜 You did not get the /g).length, because(`${wallet} is told what didn't come`)).toBe(buys.filter(({ how, deal }) => how === 'lost' && deal.over !== undefined).length);
      const shares = told(/^📜 (?:Somebody bought )?(?:(\d+(?:\.\d+)?) of )?your (\d+) shares? of Acme (?:for|were)/gi).reduce((sum, [, some, most]) => sum + Number(some ?? most), 0);
      expect(shares, because(`${wallet} is told what was sold`)).toBeCloseTo(sold, 6);
      // What is in their wallet.
      const stock = one.as(({ market }) => market.sharesStock());
      expect((stock?.[0]?.units ?? 0) >= 1000 ? stock![0].units : 0, because(`${wallet} has`)).toBe(chain.held(asset, homeOf(wallet)) >= 1000 ? chain.held(asset, homeOf(wallet)) : 0);
      // What they see for sale is what can be bought, each once.
      const listed = new Set(([...one.game.entries.values()] as (Signed & { shares?: { text: string } })[]).flatMap(({ shares: is }) => (is ? [idOf(is.text)] : [])));
      // (…also if it is only outside of the game, where they hear of that, and somebody there may have sold parts of a share.)
      const heard = new Set(chain.heardBy(wallet).map(idOf));
      const isThere = ({ id, wallet: by, give }: Offered): boolean => listed.has(id) || (heard.has(id) && by !== wallet && give.amount % 1000 === 0);
      const open = all.filter((offer) => leftOf(offer) >= (offer.least ?? 1) && offer.back === undefined && offer.ends * 1000 > now + 3 * MINUTE && isThere(offer));
      const seen = this.sales(one).filter(({ until }) => until > now + 3 * MINUTE);
      expect(seen.map(({ text, left }) => `${idOf(text)} ${left}`).sort(), because(`${wallet} sees`)).toEqual(open.map((offer) => `${offer.id} ${leftOf(offer) / 1000}`).sort());
      // …and what they have for sale is there, unless they wanted it back.
      for (const { deal, how } of sells) if (how === 'open' && !deal.back && deal.until > now + 3 * MINUTE && left(deal) >= (deal.least ?? 1)) expect([...listed], because(`${wallet} has ${deal.shares} for sale`)).toContain(idOf(deal.text));
    }
    // Nothing went out that nobody wanted to be shown there, and all of the other things did.
    const told = new Set(chain.outside);
    for (const text of told) if (chain.offers.get(text)?.wallet !== 'Zed') expect([...this.shown], because('told outside')).toContain(text);
    for (const [wallet, one] of at) {
      if (!(chain.splashes.get(wallet)?.peers ?? 1) || !chain.splashes.has(wallet)) continue;
      for (const deal of one.as(({ market }) => market.standingNow().filter((is) => is.outside && !is.back && market.canGo(is, now)))) {
        expect([...told], because(`${wallet} shows ${deal.shares} outside`)).toContain(deal.text);
        note('shown outside');
      }
    }
    // No share is lost, and none came from nowhere.
    const homes = [...WALLETS, 'Zed'].map((wallet) => chain.held(asset, homeOf(wallet)));
    const lots = all.filter(isApart).map(leftOf);
    expect(homes.filter((units) => units < 0), `${this}`).toEqual([]);
    expect([...homes, ...lots].reduce((sum, units) => sum + units, 0), `${this}`).toBe(100_000);
  }
  /** Much later their games still know whose shares those are that are in their wallets, also where its book doesn't say that
   *  they are theirs. */
  async muchLater(): Promise<void> {
    await skip(40 * DAY);
    await this.live(15);
    for (const [wallet, one] of this.at) {
      const units = this.chain.held(asset, homeOf(wallet));
      if (!units) continue;
      expect(one.as(({ market }) => market.sharesStock()?.map(({ company }) => company.name)), `${wallet} has ${units / 1000} shares\n${this}`).toEqual(units < 1000 ? [] : ['Acme']);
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
    expect(['sells', 'buys', 'takes', 'sends', 'strange', 'never answered', 'never heard', 'undone', 'never arrives', 'unanswered', 'unknown', 'lost', 'lost with lots', 'knows them still', 'shows', 'hides', 'shown outside', 'zed sells', 'zed takes back', 'buys outside'].filter((what) => !did.get(what))).toEqual([]);
  });
});
