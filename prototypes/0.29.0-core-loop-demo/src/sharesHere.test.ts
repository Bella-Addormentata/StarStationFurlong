// sharesHere.ts: a player sells shares of a company on the market's board, and somebody who never had to do with the
// company finds them there, looks up its book, and buys. Each player has a game of their own, and a node and a wallet on
// a pretended chain (sharesTestKit.ts).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Move } from './companyMoves';
import { markBytes } from './companyOnChia';
import { Member, allMeet, decided, readCode, toChia } from './companyTestKit';
import type { Signed } from './market';
import { MOST_OPEN } from './market';
import { sharesIn, type ForSale, type ShareTerms } from './marketShares';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { choiceWords, standing, type Deal, type Past, type Standing } from './sharesHere';
import { SharesChain, homeOf } from './sharesTestKit';

const [MINUTE, DAY] = [60_000, 24 * 60 * 60_000];
/** 0.02 test coins, in mojos. */
const EACH = 20_000_000_000;
let chain: SharesChain;
let all: Member[];
let [ann, ben, dee]: Member[] = [];
let co: string;
beforeAll(readCode, 60_000);
/** Ann and Ben have 60 and 40 shares of Acme, which are on Chia. Dee is nobody to it. */
beforeEach(async () => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  chain = new SharesChain(() => Date.now());
  all = [];
  [ann, ben, dee] = [await player('Ann'), await player('Ben'), await player('Dee')];
  co = ann.found('Acme');
  ann.give(co, ben, 40);
  ben.as(({ books }) => books.lookFor(co));
  await allMeet([ann, ben], co);
  await toChia(chain, [ann, ben], co);
  expect(ann.company(co)!.chia).toMatchObject({ code: 'ACME', isFirst: true });
});
afterEach(() => {
  for (const one of all) one.as(() => one.game.market.closeBoard());
  endGames();
});
async function player(name: string): Promise<Member> {
  const one = (await Member.make(name)).on(chain);
  all.push(one);
  return one;
}

/** So many seconds, in which these look at the market, and hear of what is on the board, and those of each other's
 *  books. */
async function live(board: readonly Member[], seconds = 5, books: readonly Member[] = []): Promise<void> {
  for (let i = 0; i < seconds; i += 1) {
    board.forEach(here);
    for (const one of all) one.as(({ books: { tendCompanies }, market, chain: { lookAt } }) => (lookAt(co), tendCompanies(), void market.tendShares()));
    for (const one of books) for (const other of books) if (one !== other) one.link(other, co);
    for (const one of board) for (const other of board) if (one !== other) one.game.meet(other.game);
    await pass(1_000);
  }
}
/** …and a block or more, a minute each. */
async function blocks(board: readonly Member[], n = 1): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    chain.block();
    await skip(MINUTE);
    await live(board, 3);
  }
}
const ask = (one: Member, step: (market: Awaited<ReturnType<typeof marketOf>>) => Promise<Move>): Promise<Move> => one.as(({ market }) => step(market));
const marketOf = (one: Member) => one.as(({ market }) => Promise.resolve(market));
/** They do it, and are sure: what they were asked, and what came of it. */
async function sure(one: Member, step: Parameters<typeof ask>[1]): Promise<[asked: string, said: string, isDone: boolean]> {
  const move = await ask(one, step);
  if (!('go' in move)) return ['', move.say, move.isDone === true];
  const done = await one.as(move.go);
  return [move.ask, done.say, done.isDone === true];
}
const sells = (one: Member, shares = 5, each = EACH, days = 3, least?: number) => sure(one, (market) => market.sell(co, shares, each, days, least));
const buys = (one: Member, sale = here(one)[0], some?: number) => sure(one, (market) => market.buy(sale, some));
const back = (one: Member) => sure(one, (market) => market.takeBack(market.deals()[0]));
/** What is for sale on their screen. */
const here = (one: Member): ForSale[] => one.as(({ market }) => {
  one.game.market.wantBoard();
  const sales = market.sharesNow();
  market.lookInto(sales);
  return sales;
});
const rows = (one: Member) => here(one).map(({ shares, price, name, known, isRead }) => [shares, price / EACH, name, !!known, isRead]);
const deals = (one: Member): readonly Deal[] => one.as(({ market }) => market.deals());
const stand = (one: Member): string[] => one.as(({ market }) => market.deals().map((deal) => `${deal.k} ${deal.shares}: ${market.standing(deal)}`));
const news = (one: Member): string[] => one.as(({ market }) => market.tradeNews());
const entries = (one: Member): Signed[] => [...one.game.entries.values()] as Signed[];
const stock = async (one: Member): Promise<[string, number, number][]> => {
  const now = () => one.as(({ market }) => market.sharesStock()?.map(({ company, units, free }): [string, number, number] => [company.name, units / 1000, free / 1000]));
  for (let i = 0; i < 25; i += 1) {
    now();
    await live([], 1);
  }
  return now()!;
};
/** Dee has the book, as somebody plays at the same time who has it. */
async function finds(one = dee): Promise<void> {
  here(one);
  await live([ann, one]);
  one.as(({ market }) => market.lookUpBook({ co }));
  await allMeet([ann, one], co);
  await live([ann, one]);
}

/** Ann has another computer, and the same wallet. Nothing else came with her. */
async function lost(): Promise<Member> {
  ann.as(() => ann.game.market.closeBoard());
  chain.loseTexts('Ann');
  const anew = (await Member.make('Ann')).on(chain, 'Ann');
  all.push(anew);
  return anew;
}

describe('shares that somebody sells', () => {
  it('are bought by a stranger, who has a vote by them, and may do nothing', async () => {
    expect(await stock(ann)).toEqual([['Acme', 60, 60]]);
    expect(await sells(ann)).toEqual([
      expect.stringMatching(/^Sell 5 shares of Acme for 0\.1 TXCH\? Whoever pays first has them, until .*, also while you are away\. Everybody can see which wallet is yours then, and all that it does on Chia\.$/), 'They are for sale.', true,
    ]);
    expect(stand(ann)).toEqual(['sells 5: open']);
    here(dee);
    await live([ann, dee]);
    // (Dee's game knows only what Ann's says, and what its node reads in it.)
    expect(rows(dee)).toEqual([[5, 5, 'Ann', false, true]]);
    expect(rows(ann)).toEqual([[5, 5, 'Ann', true, true]]);
    expect(here(dee)[0].until).toBe(deals(ann)[0].until);
    expect(await buys(dee)).toEqual(['', 'Whose shares these are is in the book of the company. Look that up first.', false]);
    expect(await stock(ann)).toEqual([['Acme', 60, 55]]);

    await finds();
    expect(rows(dee)).toEqual([[5, 5, 'Ann', true, true]]);
    const has = chain.has.get('Dee') ?? 1e12;
    expect(await buys(dee)).toEqual(['Buy 5 shares of Acme for 0.1 TXCH? The network takes 0.0006 TXCH on top.', 'They are on their way to your wallet. That takes some minutes.', true]);
    expect(stand(dee)).toEqual(['buys 5: way']);
    await blocks([ann, dee]);
    expect([stand(ann), stand(dee), news(ann), news(dee)]).toEqual([['sells 5: way'], ['buys 5: way'], [], []]);
    expect(rows(dee)).toEqual([]); // nobody can have them any more
    await blocks([ann, dee], 7);
    expect([stand(ann), stand(dee)]).toEqual([['sells 5: done'], ['buys 5: done']]);
    expect(news(ann)).toEqual(['📜 Somebody bought your 5 shares of Acme for 0.1 TXCH. The test coins are in your wallet.']);
    expect(news(dee)).toEqual(['📜 The 5 shares of Acme that you bought are in your wallet. Show in VENTURES that they are yours, and you have a vote.']);
    expect([news(ann), news(dee)]).toEqual([[], []]);
    expect(has - chain.has.get('Dee')!).toBe(5 * EACH + 600_000_000);
    expect(await stock(dee)).toEqual([['Acme', 5, 5]]);
    expect(entries(ann).map(({ state }) => state)).toEqual(['sold']);

    // Whose they are, the company's book says once Dee did.
    expect(dee.company(co)!.chia!.wallets.map(({ who }) => who)).not.toContain(dee.key);
    expect((await sure(dee, async () => dee.as(({ moves }) => moves.showMine(co, 'Dee'))))[2]).toBe(true);
    await allMeet(all, co);
    await live(all, 30, all);
    await skip(2 * MINUTE);
    await live(all, 30, all);
    for (const one of all) expect([...one.company(co)!.shares]).toEqual([[ann.key, 55], [ben.key, 40], [dee.key, 5]]);
    dee.enter('den');
    expect([dee.company(co)!.managers.map(({ who }) => who), dee.company(co)!.may.size, dee.may()]).toEqual([[ann.key], 0, '']);
  });

  it('are news beside what is new with the companies, each thing once', async () => {
    const told = (one: Member): string[] => one.as(({ market }) => market.newsToTell().map(({ text }) => text));
    await sells(ann);
    await finds();
    await buys(dee);
    await blocks([ann, dee], 8);
    expect(told(ann)).toEqual([expect.stringMatching(/^🚀 .* are on Chia's test network now, as ACME\.$/), '📜 Somebody bought your 5 shares of Acme for 0.1 TXCH. The test coins are in your wallet.']);
    expect(told(ann)).toEqual([]);
    // (The game tells the player what this says, main.ts.)
    expect(readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8')).toContain('import { newsToTell, tendShares } from "./sharesHere";');
  });

  it('go to whoever is first, and the other one pays nothing', async () => {
    const cid = await player('Cid');
    await sells(ann, 3);
    await finds();
    await finds(cid);
    const [first, second] = [chain.has.get('Dee'), chain.has.get('Cid')];
    expect([(await buys(dee))[2], (await buys(cid))[2]]).toEqual([true, true]);
    await blocks([ann, dee, cid], 8);
    expect([stand(ann), stand(dee), stand(cid)]).toEqual([['sells 3: done'], ['buys 3: done'], ['buys 3: lost']]);
    expect(news(cid)).toEqual(['📜 You did not get the 3 shares of Acme, as somebody else was first. You paid nothing.']);
    expect([chain.has.get('Dee') === first, chain.has.get('Cid') === second]).toEqual([false, true]);
    expect(await stock(cid)).toEqual([]);
  });

  it('are gone from the screen as soon as somebody hears that they are taken', async () => {
    await sells(ann, 3);
    await finds();
    const [{ text, give, want }] = [...chain.offers.values()];
    chain.trade('Cid', { op: 'take', text, give, want, fee: 1e9 });
    chain.block();
    expect(rows(dee)).toHaveLength(1); // (their node looked less than a minute ago)
    expect(await buys(dee)).toEqual(['', 'Somebody has taken this offer.', false]);
    await live([dee], 3);
    expect(rows(dee)).toEqual([]);
  });

  it('are taken back, but not from whoever was faster', async () => {
    await sells(ann, 3);
    await finds();
    expect(await back(ann)).toEqual(['Take 3 shares of Acme back? That takes 0.0003 TXCH for the network. Until Chia has it, in some minutes, somebody can still buy them.', 'They are on their way back.', true]);
    expect(stand(ann)).toEqual(['sells 3: way']);
    expect(await back(ann)).toEqual([expect.any(String), 'Your wallet waits for something else to reach Chia. Try again in a few minutes.', false]);
    await live([ann, dee], 5);
    expect([rows(dee), entries(ann).map(({ state }) => state)]).toEqual([[], ['back']]); // no longer offered to anybody
    await blocks([ann, dee], 2);
    // (Chia can still undo that.)
    expect([stand(ann), news(ann)]).toEqual([['sells 3: way'], []]);
    await blocks([ann, dee], 5);
    expect([stand(ann), news(ann), await stock(ann)]).toEqual([['sells 3: back'], [], [['Acme', 60, 60]]]);

    // The next ones are bought while they are on their way back.
    await sells(ann, 4);
    await live([ann, dee]);
    const [sale] = here(dee);
    expect(sale.shares).toBe(4);
    expect((await buys(dee, sale))[2]).toBe(true);
    expect((await back(ann))[2]).toBe(true);
    await blocks([ann, dee], 8);
    expect([stand(ann)[0], stand(dee)]).toEqual(['sells 4: done', ['buys 4: done']]);
    expect(news(ann)).toEqual(['📜 Somebody bought your 4 shares of Acme for 0.08 TXCH. The test coins are in your wallet.']);
  });

  it('are on the board as long as the seller plays, without anybody at the MARKET there', async () => {
    await sells(ann);
    await ann.reload();
    ann.as(() => ann.game.entries.clear());
    const isUp = (): boolean => entries(ann).some(({ state }) => state === 'open');
    expect([isUp(), ann.as(() => ann.game.market.boardState())]).toEqual([false, 'idle']);
    await live([], 16);
    expect(isUp()).toBe(true);
    // Also where this browser has lost what it had put there. But not over and over what no game can read.
    const [deal] = deals(ann);
    const text = `offer1${'q'.repeat(3_000)}`;
    chain.offers.set(text, { ...chain.offers.get(deal.text)!, text });
    ann.game.kept.set('ssf-market-shares', JSON.stringify([deal, { ...deal, text }]));
    ann.game.kept.delete('ssf-market-mine');
    await ann.reload();
    ann.as(() => ann.game.entries.clear());
    await live([], 60);
    expect(entries(ann).map(({ shares }) => (shares as ShareTerms).text).sort()).toEqual([deal.text, text].sort());
  });

  it('are there once, also after the seller\'s page was loaded anew, and not again once their time is up', async () => {
    await sells(ann, 5, EACH, 1);
    await live([ann], 3);
    const before = entries(ann).map(({ id, rev }) => [id, rev]);
    expect(before).toHaveLength(1);
    await ann.reload();
    await live([ann], 20);
    expect(entries(ann).map(({ id, rev }) => [id, rev])).toEqual(before);
    // Her node says nothing of it, the next time she plays.
    await skip(DAY + MINUTE);
    chain.insteadOf.set('look', Array(20).fill(null));
    await ann.reload();
    ann.as(() => ann.game.entries.clear());
    await live([ann], 40);
    expect([stand(ann), entries(ann)]).toEqual([['sells 5: open'], []]);
  });

  it('can be sold again once nobody bought them in time', async () => {
    await sells(ann, 5, EACH, 1);
    await finds();
    expect(rows(dee)).toHaveLength(1);
    await skip(DAY + 11 * MINUTE);
    chain.block();
    await live([ann, dee], 25);
    expect([rows(dee), stand(ann), news(ann)]).toEqual([[], ['sells 5: ended'], ['📜 Nobody bought your 5 shares of Acme in time. You can sell them again.']]);
    expect(await stock(ann)).toEqual([['Acme', 60, 60]]);
    expect((await sells(ann, 60))[2]).toBe(true);
  });

  it('stay for sale while the seller is away, and after their page was loaded anew', async () => {
    await sells(ann, 5);
    await finds();
    await ann.reload();
    expect(stand(ann)).toEqual(['sells 5: open']);
    ann.as(() => ann.game.market.closeBoard());
    expect((await buys(dee))[2]).toBe(true);
    for (let i = 0; i < 8; i += 1) {
      chain.block();
      await skip(MINUTE);
    }
    await live([ann, dee], 25);
    expect([stand(ann), news(ann).length]).toEqual([['sells 5: done'], 1]);
    // What is over goes off the list a week later, or once they say so.
    expect(deals(ann)).toHaveLength(1);
    ann.as(({ market }) => market.forgetDeal(deals(ann)[0].text));
    expect(deals(ann)).toEqual([]);
  });
});

describe('a seller who lost their computer', () => {
  const OWN = ['', 'These are your own. You can take them back under MINE.', false];
  /** At the new one she has the company's book, and sees what is on the board. */
  async function looks(): Promise<Member> {
    const anew = await lost();
    anew.as(({ books }) => books.lookFor(co));
    await allMeet([ben, anew], co);
    here(anew);
    await live([anew, dee]);
    return anew;
  }

  it('finds on the board what they sold there, and takes it back', async () => {
    await sells(ann, 5);
    await finds();
    const anew = await looks();
    // (Chia knows of no such offer, and its text is lost.)
    anew.as(({ market }) => market.lookForOwn());
    await live([anew, dee]);
    expect([stand(anew), rows(anew)]).toEqual([[], [[5, 5, 'Ann', true, true]]]);
    for (let i = 0; i < 2; i += 1) expect([await buys(anew), stand(anew)]).toEqual([OWN, ['sells 5: open']]);
    expect(deals(anew)).toMatchObject([{ co, company: 'Acme', code: 'ACME', shares: 5, price: 5 * EACH, until: deals(ann)[0].until }]);
    const [sale] = here(anew);
    expect((await back(anew))[2]).toBe(true);
    expect([await buys(anew, sale), stand(anew)]).toEqual([OWN, ['sells 5: way']]);
    await blocks([anew, dee], 7);
    expect([stand(anew), rows(dee), await stock(anew)]).toEqual([['sells 5: back'], [], [['Acme', 60, 60]]]);
  });

  it('finds what goes in parts as well, and what is there already isn\'t there twice', async () => {
    await sells(ann, 20, EACH, 3, 4);
    await finds();
    const anew = await looks();
    expect([await buys(anew), stand(anew)]).toEqual([OWN, ['sells 20: open']]);
    expect(deals(anew)).toMatchObject([{ least: 4, left: 20, told: 0 }]);
    // Somebody buys some: that is news here, too.
    expect((await buys(dee, here(dee)[0], 5))[2]).toBe(true);
    await blocks([anew, dee], 8);
    expect(news(anew)).toEqual(['📜 Somebody bought 5 of your 20 shares of Acme for 0.1 TXCH. The test coins are in your wallet.']);
    expect([await buys(anew, here(anew)[0], 4), deals(anew).length, deals(anew)[0].left]).toEqual([OWN, 1, 15]);
    // What is left her node finds by itself at yet another one, and has another text for it.
    chain.loseTexts('Ann');
    const third = await looks();
    third.as(({ market }) => market.lookForOwn());
    await live([third, dee]);
    expect([await buys(third, here(third)[0], 4), deals(third).length]).toEqual([OWN, 1]);
    expect(deals(third)[0].text).not.toBe(deals(anew)[0].text);
  });
});

describe('the company of which somebody has shares', () => {
  const knows = (one: Member): string[] => one.as(({ books }) => books.watched().map(({ name }) => name));
  /** So many seconds in which they play, and look at nothing. */
  async function idle(seconds = 5): Promise<void> {
    for (let i = 0; i < seconds; i += 1) {
      for (const one of all) one.as(({ books: { tendCompanies }, market, chain: { lookAt } }) => (lookAt(''), tendCompanies(), void market.tendShares()));
      await pass(1_000);
    }
  }
  /** …now and then, for so many months. */
  async function months(n: number): Promise<void> {
    for (let i = 0; i < 2 * n; i += 1) {
      await skip(15 * DAY);
      await idle();
    }
  }

  it('is known to the game of whoever bought them, as long as they have them', async () => {
    const cid = await player('Cid');
    await sells(ann, 5);
    await finds();
    await finds(cid);
    chain.instead.set('have', Array(1_000).fill(null));
    await buys(dee);
    await buys(cid);
    await blocks([ann, dee, cid], 8);
    expect([stand(dee), stand(cid)]).toEqual([['buys 5: done'], ['buys 5: lost']]);
    await months(4);
    // (Who was too late has none, and who sold some has looked up nothing.)
    expect([knows(dee), knows(cid), ann.game.kept.get('ssf-company-links')]).toEqual([['Acme'], [], undefined]);
    chain.instead.clear();
    await dee.reload();
    expect(await stock(dee)).toEqual([['Acme', 5, 5]]);
    // They sell them, and look at something else for a month.
    expect((await sells(dee, 5))[2]).toBe(true);
    here(ben);
    await live([ben, dee], 10);
    expect((await buys(ben))[2]).toBe(true);
    await blocks([ben, dee], 8);
    expect(stand(dee)[0]).toBe('sells 5: done');
    await skip(61 * MINUTE);
    await idle();
    await skip(29 * DAY);
    await idle();
    expect(knows(dee)).toEqual(['Acme']);
    await skip(2 * DAY);
    expect(knows(dee)).toEqual([]);
  });

  it('is known also where they were sent to them, without a look at their wallet', async () => {
    await finds();
    const { asset } = ann.company(co)!.chia!;
    chain.move(asset, 'Ben', 'Dee', 3_000);
    chain.block();
    await months(3);
    expect([knows(dee), await stock(dee)]).toEqual([['Acme'], [['Acme', 3, 3]]]);
    // (With another program one can send a part of a share, too.)
    for (const [units, known] of [[2_500, ['Acme']], [500, []]] as const) {
      chain.move(asset, 'Dee', 'Ben', units);
      chain.block();
      await months(3);
      expect([units, knows(dee)]).toEqual([units, known]);
    }
  });

  it('has their wallet counted once an hour, where it isn\'t in their own companies, and nothing else waits for that', async () => {
    const counts = (one: Member): number => chain.asked.filter(({ wallet, ask: { op } }) => wallet === one.name && op === 'have').length;
    await finds();
    await skip(61 * MINUTE);
    await idle();
    const had = [ann, dee].map(counts);
    for (let i = 0; i < 9; i += 1) {
      await skip(20 * MINUTE);
      await idle();
    }
    // (Ann is in the company by its book.)
    expect([counts(ann) - had[0], counts(dee) - had[1]]).toEqual([0, 3]);
    chain.instead.set('have', Array(1_000).fill(null));
    await skip(61 * MINUTE);
    await idle(2);
    await sells(ann, 5);
    here(dee);
    await live([ann, dee], 5);
    expect(rows(dee)).toEqual([[5, 5, 'Ann', true, true]]);
  });
});

describe('what is on Chia for some minutes only', () => {
  const texts = (): string[] => [...chain.offers.keys()];
  /** Somebody else sends for them, with another program. */
  const takes = (wallet: string): void => {
    const [{ text, give, want }] = [...chain.offers.values()];
    expect(chain.trade(wallet, { op: 'take', text, give, want, fee: 1e9 }).ok).toBe(true);
  };

  it('is not over: whoever takes theirs back can still have sold them', async () => {
    await sells(ann, 4);
    await finds();
    const [sale] = here(dee);
    expect((await back(ann))[2]).toBe(true);
    expect((await buys(dee, sale))[2]).toBe(true);
    await blocks([ann, dee], 5);
    expect([stand(ann), stand(dee), news(ann), news(dee)]).toEqual([['sells 4: way'], ['buys 4: way'], [], []]);
    // Those blocks are undone, and in the ones that come in their place Dee is the first.
    chain.undo(5, (sent) => [...sent].reverse());
    await blocks([ann, dee], 8);
    expect([stand(ann), stand(dee)]).toEqual([['sells 4: done'], ['buys 4: done']]);
    expect(news(ann)).toEqual(['📜 Somebody bought your 4 shares of Acme for 0.08 TXCH. The test coins are in your wallet.']);
    expect(news(dee)).toEqual([expect.stringMatching(/^📜 The 4 shares of Acme that you bought are in your wallet\./)]);
  });

  it('is for sale again on everybody\'s screen, where the one who was about to have it didn\'t get it after all', async () => {
    await sells(ann, 4);
    await finds();
    for (const goes of [() => takes('Cid'), () => void chain.trade('Ann', { op: 'back', text: texts()[0], fee: 1e9 })]) {
      expect(rows(dee)).toHaveLength(1);
      goes();
      await blocks([ann, dee], 2);
      expect(rows(dee)).toEqual([]);
      chain.undo(2);
      chain.lose();
      await blocks([ann, dee], 2);
      expect(rows(dee)).toHaveLength(1);
    }
    expect((await buys(dee))[2]).toBe(true);
  });

  it('is for sale as soon as the chain says something of it', async () => {
    await sells(ann, 4);
    here(dee);
    await live([ann, dee]);
    expect(rows(dee)).toHaveLength(1);
    // (It gives no answer about this one, or doesn't know the seller's coins yet.)
    const [text] = texts();
    for (const nothing of [null, 'unknown'] as const) {
      await dee.reload();
      here(dee);
      chain.unknown.set(text, nothing);
      await live([ann, dee], 10);
      expect(rows(dee)).toEqual([]);
      chain.unknown.clear();
      await live([ann, dee], 70);
      expect(rows(dee)).toHaveLength(1);
    }
  });

  it('is asked for once a minute until then, and no more once it is over', async () => {
    const asked = (): number => chain.askedOf.filter(({ wallet, ask: is }) => wallet === 'Dee' && is.op === 'look').length;
    await finds();
    for (const [goes, times] of [[() => takes('Cid'), 2], [() => void chain.trade('Ann', { op: 'back', text: texts()[0], fee: 1e9 }), 2], [() => skip(DAY + 11 * MINUTE), 0]] as const) {
      chain.offers.clear();
      ann.game.kept.delete('ssf-market-shares');
      await ann.reload();
      await sells(ann, 4, EACH, 1);
      await live([ann, dee], 70);
      expect(rows(dee)).toHaveLength(1);
      await goes();
      // (Ann's game isn't there to take it off the board.)
      ann.on(null);
      chain.block();
      await live([dee], 70);
      const before = asked();
      await live([dee], 130);
      expect(asked() - before).toBe(times);
      chain.block(6);
      await live([dee], 70);
      const from = asked();
      await live([dee], 130);
      expect([rows(dee), asked() - from]).toEqual([[], 0]);
      ann.on(chain);
    }
  });

  it('has nobody told that they didn\'t get theirs, as long as the chain says nothing of it', async () => {
    await sells(ann, 4);
    await finds();
    const [text] = texts();
    expect((await buys(dee))[2]).toBe(true);
    chain.block(8);
    for (const nothing of [null, 'unknown'] as const) {
      chain.unknown.set(text, nothing);
      for (let i = 0; i < 5; i += 1) {
        await skip(20 * MINUTE);
        await live([dee], 5);
      }
      expect([stand(dee), news(dee), deals(dee)[0].asOf === undefined]).toEqual([['buys 4: way'], [], nothing === null]);
    }
    chain.unknown.clear();
    await live([dee], 25);
    expect([stand(dee), news(dee)]).toEqual([['buys 4: done'], [expect.stringMatching(/^📜 The 4 shares of Acme that you bought are in your wallet\./)]]);
  });
});

describe('shares that go in parts', () => {
  let cid: Member;
  beforeEach(async () => {
    cid = await player('Cid');
  });
  /** Ann sells 20 of hers in parts of 4 or more, and these know the company's book. */
  async function lot(days = 3, who = [dee, cid]): Promise<void> {
    expect((await sells(ann, 20, EACH, days, 4))[2]).toBe(true);
    for (const one of who) await finds(one);
  }
  /** Somebody buys so many of those that are left. */
  const some = (one: Member, shares: number) => buys(one, here(one)[0], shares);
  const left = (one: Member) => here(one).map((sale) => [sale.left, sale.shares, sale.least]);
  const coinsOf = (one: Member): number => chain.has.get(one.name) ?? 1e12;
  const WAY = 'They are on their way to your wallet. That takes some minutes.';

  it('are bought by several, some each, and the seller hears of everybody', async () => {
    expect(await sells(ann, 20, EACH, 3, 4)).toEqual([
      expect.stringMatching(/^Sell 20 shares of Acme for 0\.4 TXCH\? Buyers can take 4 of them or more, until .*, also while you are away\. Everybody can see which wallet is yours then, and all that it does on Chia\. Once somebody has bought some, the others lie on Chia by themselves, and have no vote until they are sold or you take them back\. When the time is up, you have to take back what is left\.$/),
      'They are for sale.', true,
    ]);
    for (const one of [dee, cid]) await finds(one);
    expect([left(dee), rows(dee)]).toEqual([[[20, 20, 4]], [[20, 20, 'Ann', true, true]]]);
    expect(await stock(ann)).toEqual([['Acme', 60, 40]]);
    const had = [ann, dee, cid].map(coinsOf);

    expect(await some(dee, 5)).toEqual(['Buy 5 shares of Acme for 0.1 TXCH? The network takes 0.0006 TXCH on top.', WAY, true]);
    expect([stand(dee), stand(ann)]).toEqual([['buys 5: way'], ['sells 20: open']]);
    await blocks([ann, dee, cid], 2);
    // The others can have theirs right away. The seller is told once it is for good.
    expect([left(cid), stand(dee), stand(ann), news(ann)]).toEqual([[[15, 20, 4]], ['buys 5: way'], ['sells 20: open'], []]);
    expect(await some(cid, 7)).toEqual(['Buy 7 shares of Acme for 0.14 TXCH? The network takes 0.0007 TXCH on top.', WAY, true]);
    await blocks([ann, dee, cid], 5);
    expect([stand(dee), news(ann)]).toEqual([['buys 5: done'], ['📜 Somebody bought 5 of your 20 shares of Acme for 0.1 TXCH. The test coins are in your wallet.']]);
    expect(deals(ann)).toMatchObject([{ left: 8, told: 1, apart: expect.any(String), shares: 20 }]);
    // (What is left is no longer in her wallet, and nothing of what is there lies still for it.)
    expect(await stock(ann)).toEqual([['Acme', 40, 40]]);

    // Dee takes the others, too.
    await blocks([ann, dee, cid], 3);
    expect(await some(dee, 8)).toEqual(['Buy 8 shares of Acme for 0.16 TXCH? The network takes 0.0007 TXCH on top.', WAY, true]);
    expect(stand(dee)).toEqual(['buys 8: way', 'buys 5: done']);
    await blocks([ann, dee, cid]);
    expect([left(cid), stand(ann)]).toEqual([[], ['sells 20: way']]);
    await blocks([ann, dee, cid], 7);
    expect([stand(ann), stand(dee), stand(cid)]).toEqual([['sells 20: done'], ['buys 8: done', 'buys 5: done'], ['buys 7: done']]);
    expect(news(ann)).toEqual([
      '📜 Somebody bought 7 of your 20 shares of Acme for 0.14 TXCH. The test coins are in your wallet.',
      '📜 Somebody bought 8 of your 20 shares of Acme for 0.16 TXCH. Those were the last of them. The test coins are in your wallet.',
    ]);
    expect(news(dee).map((text) => text.slice(0, 40))).toEqual(['📜 The 5 shares of Acme that you bought ', '📜 The 8 shares of Acme that you bought ']);
    expect([ann, dee, cid].map((one, i) => coinsOf(one) - had[i])).toEqual([20 * EACH, -13 * EACH - 600_000_000 - 700_000_000, -7 * EACH - 700_000_000]);
    expect([await stock(ann), await stock(dee), await stock(cid)]).toEqual([[['Acme', 40, 40]], [['Acme', 13, 13]], [['Acme', 7, 7]]]);
    expect(entries(ann).map(({ state }) => state)).toEqual(['sold']);
    // Each of the two can be taken off the list by itself.
    dee.as(({ market }) => market.forgetDeal(market.dealKey(market.deals()[0])));
    expect(stand(dee)).toEqual(['buys 5: done']);
  });

  it('are told of together, where several bought while the seller was away', async () => {
    await lot();
    for (const [one, shares] of [[dee, 4], [cid, 6], [dee, 10]] as const) {
      expect((await some(one, shares))[2]).toBe(true);
      chain.block();
      await skip(MINUTE);
      await live([dee, cid], 3);
    }
    news(ann);
    await ann.reload();
    chain.block(8);
    await live([], 25);
    expect([stand(ann), news(ann)]).toEqual([['sells 20: done'], ['📜 Your 20 shares of Acme were bought in 3 parts for 0.4 TXCH. The test coins are in your wallet.']]);
    // One who buys all of them at once has bought just those.
    await sells(ben, 8, EACH, 3, 4);
    await live([ben, dee]);
    await some(dee, 8);
    await blocks([ben, dee], 8);
    expect([news(ben), stand(ben)]).toEqual([['📜 Somebody bought your 8 shares of Acme for 0.16 TXCH. The test coins are in your wallet.'], ['sells 8: done']]);
  });

  it('are counted right where another program bought parts of a share', async () => {
    await lot();
    const [{ text, give }] = [...chain.offers.values()];
    for (let i = 0; i < 3; i += 1) {
      expect(chain.trade('Cid', { op: 'take', text, give: { ...give, amount: 4_100 }, want: { amount: 82_000_000_000 }, fee: 1e9 }).ok).toBe(true);
      chain.block();
    }
    chain.block(8);
    await skip(2 * MINUTE);
    await live([ann, dee], 5);
    expect(news(ann)).toEqual(['📜 12.3 of your 20 shares of Acme were bought in 3 parts for 0.246 TXCH. The test coins are in your wallet.']);
    expect([left(dee), await some(dee, 4)]).toEqual([[[7.7, 20, 4]], ['', 'You can buy all 7.7 of them, and no fewer.', false]]);
    // Whoever takes all that is left has just that. (As shares it is 8.05, and 8.05 × 1,000 is a little more than 8,050.)
    await sells(ben, 20, EACH, 3, 4);
    const [other] = [...chain.offers.values()].slice(1);
    expect(chain.trade('Cid', { op: 'take', text: other.text, give: { ...give, amount: 11_950 }, want: { amount: 239_000_000_000 }, fee: 1e9 }).ok).toBe(true);
    chain.block();
    await live([ben, dee], 5);
    expect(await buys(dee, here(dee).find(({ text: of }) => of === other.text))).toEqual(['Buy 8.05 shares of Acme for 0.161 TXCH? The network takes 0.0007 TXCH on top.', WAY, true]);
    await blocks([ben, dee], 8);
    expect(stand(dee)).toEqual(['buys 8.05: done']);
  });

  it('go to whoever is first, and the other one pays nothing, and can have others at once', async () => {
    await lot();
    const had = coinsOf(cid);
    expect([(await some(dee, 5))[2], (await some(cid, 5))[2]]).toEqual([true, true]);
    await blocks([ann, dee, cid]);
    // (A block can still be undone. So nobody is told that it is over before Dee has hers for good.)
    expect([stand(dee), stand(cid), coinsOf(cid) - had, news(cid)]).toEqual([['buys 5: way'], ['buys 5: way'], 0, []]);
    expect([deals(dee)[0], deals(cid)[0]]).toMatchObject([{ word: 'landing', got: true }, { word: 'landing', got: false }]);
    expect(left(cid)).toEqual([[15, 20, 4]]);
    expect((await some(cid, 5))[2]).toBe(true);
    await blocks([ann, dee, cid], 6);
    expect([stand(cid), news(cid)]).toEqual([['buys 5: way', 'buys 5: lost'], ['📜 You did not get the 5 shares of Acme, as somebody else was first. You paid nothing.']]);
    // (Both are of one text. It is asked about once at a time.)
    expect(new Set(chain.askedOf.flatMap(({ ask: asked }) => (asked.op === 'look' ? [asked.offers.length] : [])))).toEqual(new Set([1]));
    await blocks([ann, dee, cid], 2);
    expect([stand(dee), stand(cid), await stock(cid)]).toEqual([['buys 5: done'], ['buys 5: done', 'buys 5: lost'], [['Acme', 5, 5]]]);
  });

  it('stay what they were while the chain gives no answer about them, and hide no others', async () => {
    await lot();
    await some(dee, 5);
    await blocks([ann, dee, cid], 2);
    expect((await sells(ann, 8, EACH, 3, 2))[2]).toBe(true);
    await live([ann, dee, cid], 5);
    expect(left(dee)).toEqual([[8, 8, 2], [15, 20, 4]]);
    const [fewer, more] = here(cid);
    for (const sale of [more, fewer]) {
      expect((await buys(cid, sale, 4))[2]).toBe(true);
      chain.unknown.set(more.text, null);
      await blocks([ann, dee, cid], 4);
    }
    const all = () => [left(dee), deals(ann).map((deal) => deal.left), stand(cid)];
    expect(all()).toEqual([[[4, 8, 2], [15, 20, 4]], [4, 15], ['buys 4: way', 'buys 4: way']]);
    chain.unknown.clear();
    await blocks([ann, dee, cid], 4);
    expect(all()).toEqual([[[4, 8, 2], [11, 20, 4]], [4, 11], ['buys 4: done', 'buys 4: done']]);
  });

  it('are as many as somebody can take, and leave as many as the next one has to take', async () => {
    await lot();
    const NO = 'You can buy 4 to 16 of them, or all 20.';
    const asked = chain.askedOf.length;
    for (const odd of [0, 3, 17, 19, 21, 4.5, NaN, -4]) expect([odd, await some(dee, odd)]).toEqual([odd, ['', NO, false]]);
    expect(chain.askedOf.length).toBe(asked);
    const [sale] = here(dee);
    // Somebody was faster, and Dee's game has not heard of it yet.
    expect((await some(cid, 10))[2]).toBe(true);
    chain.block();
    expect(await buys(dee, sale, 16)).toEqual(['', '10 shares are left by now. Look at it again.', false]);
    await live([dee], 3);
    expect(left(dee)).toEqual([[10, 20, 4]]);
    expect(await some(dee, 5)).toEqual([expect.any(String), WAY, true]);
    await blocks([ann, dee, cid]);
    // (Of five nobody can take four, as that would leave one.)
    expect([left(cid), await some(cid, 4), (await some(cid, 5))[2]]).toEqual([[[5, 20, 4]], ['', 'You can buy all 5 of them, and no fewer.', false], true]);
  });

  it('are bought for no more than the buyer was shown, also where some went meanwhile', async () => {
    await lot();
    const move = await ask(dee, (market) => market.buy(market.sharesNow()[0], 16)) as { go: () => Promise<{ say: string }> };
    expect((await some(cid, 10))[2]).toBe(true);
    chain.block();
    expect((await dee.as(move.go)).say).toBe('10 shares are left by now. Look at it again.');
    expect(deals(dee)).toEqual([]);
    // The network takes more of whoever buys once some are sold.
    await live([dee], 3);
    const next = await ask(dee, (market) => market.buy(market.sharesNow()[0], 5)) as { ask: string; go: () => Promise<{ say: string }> };
    expect(next.ask).toContain('The network takes 0.0007 TXCH on top.');
    expect((await dee.as(next.go)).say).toBe(WAY);
  });

  it('come home as far as nobody bought them, when the seller says so', async () => {
    await lot();
    const had = coinsOf(ann);
    await some(dee, 5);
    await blocks([ann, dee, cid], 8);
    expect(await back(ann)).toEqual(['Take back the rest, 15 shares of Acme? That takes 0.0003 TXCH for the network. Until Chia has it, in some minutes, somebody can still buy them.', 'They are on their way back.', true]);
    await live([ann, dee, cid], 5);
    expect([left(cid), entries(ann).map(({ state }) => state), stand(ann)]).toEqual([[], ['back'], ['sells 20: way']]);
    await blocks([ann, dee, cid], 7);
    expect([stand(ann), deals(ann)[0].left, await stock(ann)]).toEqual([['sells 20: back'], 15, [['Acme', 55, 55]]]);
    // (She did it herself, and has heard of the one who bought.)
    expect(news(ann)).toHaveLength(1);
    expect(coinsOf(ann) - had).toBe(5 * EACH - 300_000_000);
  });

  it('that somebody buys while the seller takes them back go one way, and the others come home', async () => {
    await lot();
    await some(dee, 5);
    await blocks([ann, dee, cid], 8);
    const sale = here(cid)[0];
    expect((await buys(cid, sale, 6))[2]).toBe(true);
    expect((await back(ann))[2]).toBe(true);
    await blocks([ann, dee, cid], 8);
    // Cid was first. It says so, and she can try again.
    expect([stand(ann), stand(cid), deals(ann)[0].left]).toEqual([['sells 20: open'], ['buys 6: done'], 9]);
    expect(await back(ann)).toEqual([expect.stringMatching(/^Take back the rest, 9 shares of Acme\?/), 'They are on their way back.', true]);
    // …and whoever is later than her has nothing, and paid nothing.
    const had = coinsOf(cid);
    expect((await buys(cid, { ...sale, left: 9 }, 5))[2]).toBe(true);
    await blocks([ann, dee, cid], 7);
    expect([stand(ann), stand(cid)[0], coinsOf(cid) - had, await stock(ann)]).toEqual([['sells 20: back'], 'buys 5: lost', 0, [['Acme', 49, 49]]]);
    expect(news(cid).at(-1)).toBe('📜 You did not get the 5 shares of Acme, as the seller took them back. You paid nothing.');
  });

  it('wait for the seller once their time is up, and the seller is told so, once', async () => {
    await lot(1);
    await some(dee, 12);
    await blocks([ann, dee, cid], 8);
    news(ann);
    await skip(DAY + 11 * MINUTE);
    chain.block();
    await live([ann, dee, cid], 25);
    expect([left(cid), stand(ann), deals(ann)[0].over]).toEqual([[], ['sells 20: rest'], undefined]);
    expect(news(ann)).toEqual(['📜 The time is up, and nobody bought 8 of your 20 shares of Acme. Take the rest back under MINE on the MARKET: until then it has no vote.']);
    expect(await stock(ann)).toEqual([['Acme', 40, 40]]);
    // A week later it is still so, also after the page was loaded anew, and nobody says it again.
    await skip(8 * DAY);
    await ann.reload();
    await live([ann], 25);
    expect([stand(ann), news(ann), entries(ann).filter(({ until }) => until > Date.now())]).toEqual([['sells 20: rest'], [], []]);
    // It didn't get through, …
    expect(await back(ann)).toEqual(['Take back the rest, 8 shares of Acme? That takes 0.0003 TXCH for the network.', 'They are on their way back.', true]);
    expect(stand(ann)).toEqual(['sells 20: way']);
    chain.lose('back');
    await live([ann], 25);
    expect([stand(ann), deals(ann)[0].back]).toEqual([['sells 20: rest'], true]);
    // …and then it does.
    await back(ann);
    await blocks([ann], 7);
    expect([stand(ann), news(ann), await stock(ann)]).toEqual([['sells 20: back'], [], [['Acme', 48, 48]]]);
  });

  it('that nobody bought any of are over by themselves, like others', async () => {
    await lot(1);
    await skip(DAY + 11 * MINUTE);
    chain.block();
    await live([ann, dee], 25);
    expect([stand(ann), news(ann), await stock(ann)]).toEqual([['sells 20: ended'], ['📜 Nobody bought your 20 shares of Acme in time. You can sell them again.'], [['Acme', 60, 60]]]);
  });

  it('are out of the wallet with the first buyer, and what was counted there before is old by then', async () => {
    await lot();
    expect(await stock(ann)).toEqual([['Acme', 60, 40]]);
    const has = (): number | undefined => dee.as(({ chain: { mineOf } }) => mineOf(co)?.units);
    expect(has()).toBe(0);
    await some(dee, 5);
    expect(has()).toBeUndefined(); // (what the page of the company says of her wallet is read anew, too)
    chain.block();
    await skip(2 * MINUTE);
    await live([ann, dee], 5);
    expect([deals(ann)[0].left, ann.as(({ market }) => market.sharesStock())]).toEqual([15, null]);
    expect([await stock(ann), has()]).toEqual([[['Acme', 40, 40]], 5_000]);
  });

  it('are told of once, also where the node falls some blocks behind', async () => {
    await lot();
    await some(dee, 5);
    await blocks([ann, dee], 8);
    expect(news(ann)).toHaveLength(1);
    for (const more of [-5, 5]) {
      chain.height += more;
      await skip(2 * MINUTE);
      await live([ann, dee], 5);
    }
    expect([news(ann), deals(ann)[0].told]).toEqual([[], 1]);
  });

  it('leave the seller as many votes as they have in their wallet, which they are told of first', async () => {
    const said = async (shares: number): Promise<string> => (await ask(ann, (market) => market.sell(co, shares, EACH, 3, 1)) as { ask: string }).ask;
    const alone = 'With fewer than 51 you no longer appoint its managers alone.';
    expect(await said(2)).toContain('Buyers can take any number of them, until ');
    await stock(ann);
    await lot();
    expect((await said(5)).includes(alone)).toBe(false); // (she would have 40 of them without the 20)
    await some(dee, 5);
    await blocks([ann, dee], 2);
    await stock(ann);
    // (40 in her wallet. What is left of the 20 doesn't count twice.)
    expect((await said(6)).includes('With fewer than 34 its modules can be sold without you.')).toBe(false);
    expect((await said(7)).includes('With fewer than 34 its modules can be sold without you.')).toBe(true);
  });

  it('are no lot where a buyer could only take all of them, or a part would cost nothing', async () => {
    const asked = chain.askedOf.length;
    for (const [shares, least] of [[20, 0], [20, 11], [20, 21], [20, 1.5], [1, 1], [3, 2], [20, NaN]]) {
      expect([shares, least, (await sells(ann, shares, EACH, 3, least))[1]]).toEqual([shares, least, 'They go in parts only if a buyer can take half of them, or fewer.']);
    }
    expect((await sells(ann, 20, 4e8, 3, 1))[1]).toBe('Ask for 0.001 TXCH at least for 1 share, or have a buyer take more of them.');
    expect((await sells(ann, 20, 4e8, 3, 2))[1]).toBe('Ask for 0.001 TXCH at least for 2 shares, or have a buyer take more of them.');
    expect(chain.askedOf.length).toBe(asked);
    expect((await sells(ann, 20, 4e8, 3, 3))[2]).toBe(true);
    expect((await sells(ann, 20, EACH, 3, 10))[2]).toBe(true);
  });

  it('that somebody bought are theirs, also where their node gave no answer', async () => {
    await lot();
    // Two alike, of which one was heard. Then the other one, as well.
    await some(dee, 5);
    await blocks([ann, dee, cid], 8);
    chain.insteadOf.set('take', ['unheard']);
    await ask(dee, (market) => market.buy(market.sharesNow()[0], 6)); // (She only asked, …)
    expect((await some(dee, 5))[1]).toMatch(/^Your node gave no answer\. It may have bought them all the same/);
    expect(deals(dee)[0]).toMatchObject({ unheard: true, after: 1 });
    expect(deals(dee)[0].coin).toBeUndefined();
    // (The first is over and off the list: it isn't taken for the second one.)
    dee.as(({ market }) => market.forgetDeal(market.dealKey(market.deals()[1])));
    await live([dee], 25);
    expect(stand(dee)).toEqual(['buys 5: way']);
    await blocks([ann, dee, cid], 8);
    expect([stand(dee), await stock(dee), deals(dee)[0].unheard]).toEqual([['buys 5: done'], [['Acme', 10, 10]], undefined]);
    // It wasn't reached at all, and somebody else bought just as many.
    chain.insteadOf.set('take', [null]);
    await some(dee, 5);
    await some(cid, 5);
    await blocks([ann, dee, cid], 3);
    expect([stand(dee)[0], stand(cid)]).toEqual(['buys 5: way', ['buys 5: way']]);
    await skip(30 * MINUTE);
    chain.block(6);
    await live([ann, dee, cid], 25);
    expect([stand(dee)[0], stand(cid), news(dee).at(-1)]).toEqual(['buys 5: lost', ['buys 5: done'], '📜 You did not get the 5 shares of Acme. You paid nothing.']);
  });

  it('that a node gave no answer about are theirs only as far as they came', async () => {
    await lot();
    const [sale] = here(dee);
    // Dee's wallet buys some at another computer. Here it buys five, of which nobody hears, and five that never leave: this
    // game knows of none of the others by then.
    expect(chain.trade('Dee', { op: 'take', text: sale.text, give: { asset: sale.asset, amount: 4_000 }, want: { amount: 4 * EACH }, fee: 1e9 }).ok).toBe(true);
    chain.block();
    chain.insteadOf.set('take', ['unheard', null]);
    for (let i = 0; i < 2; i += 1) {
      expect((await buys(dee, sale, 5))[1]).toMatch(/^Your node gave no answer\./);
      chain.block();
      await pass(1_000);
    }
    expect(deals(dee).map(({ coin, after }) => [coin, after])).toEqual([[undefined, 0], [undefined, 0]]);
    await blocks([ann, dee], 8);
    expect(stand(dee).sort()).toEqual(['buys 5: done', 'buys 5: way']);
    await skip(30 * MINUTE);
    await live([ann, dee], 25);
    expect([stand(dee).sort(), await stock(dee)]).toEqual([['buys 5: done', 'buys 5: lost'], [['Acme', 9, 9]]]);
  });

  it('are found again by the player who lost their computer: what is left of them comes home', async () => {
    await lot();
    await some(dee, 5);
    await blocks([ann, dee, cid], 8);
    const anew = await lost();
    expect(anew.key).not.toBe(ann.key);
    const looks = async (): Promise<void> => {
      await skip(MINUTE);
      anew.as(({ market }) => market.lookForOwn());
      await live([anew, dee, cid], 5);
    };
    await looks();
    expect(stand(anew)).toEqual(['sells 20: open']);
    // (Its text names no company, and this game has never heard of any.)
    expect(deals(anew)[0]).toMatchObject({ co: '', company: 'a company that this game does not know', code: '', left: 15, least: 4 });
    const listed = (): Signed[] => entries(anew).filter(({ seller, state }) => seller === anew.key && state === 'open');
    expect(listed()).toEqual([]);
    // Once it has the book, it knows whose they are, and they are on the board under her name, too. But nobody sees them twice.
    anew.as(({ books }) => books.lookFor(co));
    await allMeet([ben, anew], co);
    await looks();
    expect(deals(anew)).toMatchObject([{ co, company: 'Acme', code: 'ACME', left: 15 }]);
    expect(listed()).toHaveLength(1);
    expect(dee.as(({ market }) => dee.game.market.boardView()!.shares.length && market.sharesNow().length)).toBeGreaterThan(0);
    await live([anew, dee, cid], 5);
    expect([left(dee), dee.game.market.boardView()!.shares.length]).toEqual([[[15, 20, 4]], 2]);
    // They can still be bought, and the others come home.
    await some(cid, 5);
    await blocks([anew, dee, cid], 8);
    expect([stand(cid), deals(anew)[0].left]).toEqual([['buys 5: done'], 10]);
    expect(await back(anew)).toEqual([expect.stringMatching(/^Take back the rest, 10 shares of Acme\?/), 'They are on their way back.', true]);
    await blocks([anew, dee, cid], 7);
    expect([stand(anew), left(dee), await stock(anew)]).toEqual([['sells 20: back'], [], [['Acme', 50, 50]]]);
  });

  it('are found again also after their time, and are said to wait for the seller at once', async () => {
    await lot(1);
    await some(dee, 5);
    await blocks([ann, dee, cid], 8);
    await skip(DAY + 11 * MINUTE);
    chain.block();
    const [anew, node] = [await lost(), chain.trades('Ann')];
    // (The node is asked for all that it has of hers, and has no answer after that.)
    let isAnswering = false;
    anew.as(({ offers }) => offers.setOffersLane((asked) => (isAnswering || (asked.op === 'look' && !asked.offers.length) ? node(asked) : Promise.resolve(null))));
    anew.as(({ market }) => market.lookForOwn());
    await live([anew], 3);
    expect([stand(anew), deals(anew)]).toMatchObject([['sells 20: rest'], [{ left: 15, least: 4, apart: expect.any(String) }]]);
    isAnswering = true;
    await live([anew], 25);
    expect((await back(anew))[2]).toBe(true);
    await blocks([anew], 7);
    expect([stand(anew), chain.held(ann.company(co)!.chia!.asset, homeOf('Ann'))]).toEqual([['sells 20: back'], 55_000]);
  });

  it('keep the name that the page has for them, also where it lacks the company\'s book', async () => {
    await lot(1);
    await some(dee, 5);
    await blocks([ann, dee], 8);
    await skip(DAY + 11 * MINUTE);
    chain.block();
    const there = (await Member.make('Ann')).on(chain, 'Ann');
    all.push(there);
    there.game.kept.set('ssf-market-shares', JSON.stringify(deals(ann)));
    await there.reload();
    there.as(({ market }) => market.lookForOwn());
    await live([], 3);
    expect(chain.askedOf.filter(({ ask: asked }) => asked.op === 'look' && !asked.offers.length)).toHaveLength(1);
    expect(deals(there)).toMatchObject([{ co, company: 'Acme', code: 'ACME', left: 15 }]);
  });

  it('are told apart from others of the seller\'s that the page has not heard of', async () => {
    await lot();
    const [{ text, give, want, least, ends }] = [...chain.offers.values()];
    // Two that she put up at another computer: one just like it but for a later end, and one that ends at the same time.
    const others = [{ give, want, least, ends: ends + 60 }, { give: { ...give, amount: 10_000 }, want, least, ends }].map((terms) => chain.trade('Ann', { op: 'make', ...terms, holds: give.amount }).offer as { text: string });
    for (const [one, price] of [[text, 4 * EACH], [others[0].text, 4 * EACH], [others[1].text, 8 * EACH]] as const) expect(chain.trade('Cid', { op: 'take', text: one, give: { ...give, amount: 4_000 }, want: { amount: price }, fee: 1e9 }).ok).toBe(true);
    chain.block();
    chain.loseTexts('Ann');
    ann.as(({ market }) => market.lookForOwn());
    await live([ann], 5);
    expect(deals(ann).map(({ shares, left: rest }) => [shares, rest]).sort()).toEqual([[10, 6], [20, 16], [20, 16]]);
    expect(new Set(deals(ann).map(({ apart }) => apart)).size).toBe(3);
  });

  it('are there once, where the page still has what the node has lost', async () => {
    await lot();
    await some(dee, 5);
    await blocks([ann, dee, cid], 8);
    chain.loseTexts('Ann');
    // (Somebody buys more of them before her page has heard of it.)
    await some(cid, 5);
    chain.block();
    await skip(MINUTE);
    ann.as(({ market }) => market.lookForOwn());
    await live([ann], 5);
    expect([stand(ann), deals(ann)[0].left]).toEqual([['sells 20: open'], 10]);
    await back(ann);
    await blocks([ann], 7);
    expect(stand(ann)).toEqual(['sells 20: back']);
  });

  it('went for what each of them went for, among the past prices', async () => {
    await lot();
    for (const shares of [5, 7]) {
      await some(dee, shares);
      await blocks([ann, dee], 2);
    }
    const past = (): Past | null => ann.as(({ market }) => market.pastSales(ann.company(co)!.chia!.asset));
    for (let i = 0; i < 3; i += 1) {
      past();
      await live([], 1);
    }
    expect(past()!.sales.map(({ units, price }) => [units, price])).toEqual([[7_000, 7 * EACH], [5_000, 5 * EACH]]);
  });
});

it('says how many somebody can buy of those that are left', () => {
  const words = [[20, 4], [9.5, 4], [8, 4], [7, 4], [3, 1], [2, 1], [1, 1], [5.5, 1], [2.5, 1], [5]].map(([left, least]) => choiceWords({ left, least }));
  expect(words.map((text) => text.replace('You can buy ', ''))).toEqual([
    '4 to 16 of them, or all 20.', '4 to 5 of them, or all 9.5.', '4 of them, or all 8.', 'all 7 of them, and no fewer.', '1 to 3 of them.', '1 to 2 of them.',
    'the one that is left.', '1 to 4 of them, or all 5.5.', '1 of them, or all 2.5.', 'all 5 of them, and no fewer.',
  ]);
});

describe('how it stands with some of them', () => {
  const at = 1_800_000_000_000;
  const how = (over: Partial<Deal>, later = 0): Standing => standing({ k: 'sells', at, until: at + DAY, word: 'open', ...over } as Deal, at + later);

  it('goes by what the node says of those that the player sells', () => {
    expect([how({}), how({ moving: true }), how({ word: 'landing' }), how({ word: 'paid' }), how({ word: 'back' }), how({ word: 'ended' })]).toEqual(['open', 'way', 'way', 'done', 'back', 'ended']);
    expect(how({ word: 'back', moving: true })).toBe('way'); // (as Chia can still undo that)
    // (It may take a while, and nothing is over before the node says so.)
    expect([how({}, DAY), how({ word: 'landing' }, DAY), how({ word: 'unknown' }, DAY)]).toEqual(['open', 'way', 'open']);
    // (But for what Chia knows nothing of: that is over a day after its time is up.)
    expect([how({ word: 'unknown' }, 2 * DAY - 1), how({ word: 'unknown' }, 2 * DAY), how({}, 2 * DAY)]).toEqual(['open', 'ended', 'open']);
  });

  it('…and of those that they bought, until it hasn\'t heard of that for half an hour', () => {
    const buys = (over: Partial<Deal>, later = 0): Standing => how({ k: 'buys', ...over }, later);
    expect([buys({}), buys({ word: 'paid', got: true }), buys({ word: 'paid' }), buys({ word: 'back' }), buys({ word: 'ended' })]).toEqual(['way', 'done', 'lost', 'lost', 'lost']);
    expect(buys({ word: 'back', moving: true })).toBe('way');
    expect([buys({ word: 'unknown' }, 2 * DAY - 1), buys({ word: 'unknown' }, 2 * DAY)]).toEqual(['way', 'lost']);
    const after = (minutes: number): Standing[] => [{}, { moving: true }, { word: 'landing' } as const].map((over) => buys({ ...over, asOf: at + minutes * MINUTE }, DAY));
    expect([after(25), after(35)]).toEqual([['way', 'way', 'way'], ['lost', 'way', 'way']]);
    // (However late it is, nobody knows before the node says something.)
    expect(buys({}, DAY)).toBe('way');
  });
});

describe('what the player keeps of it', () => {
  const kept = (one: Member): string => one.game.kept.get('ssf-market-shares')!;

  it('is only what a game wrote there', async () => {
    await sells(ann);
    const [deal] = JSON.parse(kept(ann)) as Deal[];
    for (const odd of ['no JSON', 'null', '{}', '7']) {
      ann.game.kept.set('ssf-market-shares', odd);
      await ann.reload();
      expect([odd, deals(ann)]).toEqual([odd, []]);
    }
    ann.game.kept.set('ssf-market-shares', JSON.stringify([null, 7, {}, { ...deal, k: 'has' }, { ...deal, text: 7 }, { ...deal, co: undefined }, deal]));
    await ann.reload();
    expect(deals(ann)).toEqual([deal]);
  });

  it('stays for as long as it goes on, and what is over for a week, or a hundred of those', async () => {
    await sells(ann, 2);
    ann.as(({ market }) => market.forgetDeal(deals(ann)[0].text)); // (nobody can forget what goes on)
    expect(stand(ann)).toEqual(['sells 2: open']);
    await back(ann);
    await blocks([ann], 7);
    /** A day goes by, and they sell some for a week. */
    const day = async (shares: number, days = 1): Promise<string[]> => {
      await skip(days * DAY);
      await live([ann], 25);
      expect((await sells(ann, shares, EACH, 7))[2]).toBe(true);
      return stand(ann);
    };
    expect(await day(1)).toEqual(['sells 1: open', 'sells 2: back']);
    expect(await day(3, 5)).toEqual(['sells 3: open', 'sells 1: open', 'sells 2: back']);
    expect(await day(4)).toEqual(['sells 4: open', 'sells 3: open', 'sells 1: open']);
    // A hundred and more that are over, and one that isn't.
    const [open, over] = [deals(ann)[0], { ...deals(ann)[0], word: 'back', over: Date.now() }];
    ann.game.kept.set('ssf-market-shares', JSON.stringify([...Array.from({ length: 120 }, (_, i) => ({ ...over, text: `offer${i}` })), open]));
    await ann.reload();
    await sells(ann, 5);
    expect([deals(ann).length, deals(ann).at(-1)!.text === open.text, deals(ann)[0].shares]).toEqual([101, true, 5]);
  });
});

describe('what a seller is told first', () => {
  it('is what lies still for it, and what they no longer can do in the company', async () => {
    chain.inOne.add('Ann');
    await stock(ann);
    expect((await ask(ann, (market) => market.sell(co, 5, EACH, 3)) as { ask: string }).ask).toContain('60 shares of yours lie still for that, as they are in one piece.');
    chain.inOne.clear();
    const said = async (shares: number): Promise<string> => (await ask(ann, (market) => market.sell(co, shares, EACH, 3)) as { ask: string }).ask;
    const [managers, modules] = ['With fewer than 51 you no longer appoint its managers alone.', 'With fewer than 34 its modules can be sold without you.'];
    expect([await said(9), await said(10), await said(27)].map((text) => [text.includes(managers), text.includes(modules)])).toEqual([[false, false], [true, false], [true, true]]);
    // Those that are for sale already count as gone.
    await sells(ann, 20);
    expect([await said(6), await said(7)].map((text) => [text.includes(managers), text.includes(modules)])).toEqual([[false, false], [false, true]]);
  });

  it('is why it can\'t be', async () => {
    const no = async (shares: number, each = EACH): Promise<string> => (await sells(ann, shares, each))[1];
    for (const odd of [0, -1, 1.5, NaN]) expect(await no(odd)).toBe('Say how many, in whole shares.');
    expect(await no(61)).toBe('You can offer 60 shares at once just now, and no more.');
    for (const odd of [0, 0.5, NaN, -EACH]) expect([odd, await no(5, odd)]).toEqual([odd, 'Ask for 0.001 TXCH in all at least.']);
    expect(await no(5, 1e15)).toMatch(/for 5,000 TXCH\?|They are for sale/);
    expect(await no(5, Number.MAX_SAFE_INTEGER)).toBe('Nobody has that much.');
    expect(await no(56)).toBe('You can offer 55 shares at once just now, and no more.');
    await sells(ann, 55);
    expect(await no(1)).toBe('All of its shares in your wallet are for sale already, or on their way somewhere.');
    expect((await sure(dee, (market) => market.sell(co, 1, EACH, 3)))[1]).toBe("This game can't tell just now how its shares stand on Chia.");
    ann.on(chain, '');
    expect(await no(1)).toBe('Your node has no wallet on Chia. The Bank can make you one.');
    await skip(2 * 60 * MINUTE); // (the game has not looked at Chia since)
    expect(await no(1)).toBe("This game can't tell just now how its shares stand on Chia.");
    ann.on(null);
    expect(await no(1)).toBe("Shares are on Chia's test network only, and your node is not on that.");
  });

  it('is that there are so many already, before anything is signed', async () => {
    for (let i = 0; i < MOST_OPEN; i += 1) expect((await sells(ann, 1))[2]).toBe(true);
    const asked = chain.askedOf.length;
    expect((await sells(ann, 1))[1]).toBe(`You have shares up for sale ${MOST_OPEN} times. Take some back first.`);
    expect([chain.askedOf.length - asked, chain.offers.size]).toEqual([0, MOST_OPEN]);
    // …and once some are back there is room again.
    await back(ann);
    await blocks([ann], 7);
    expect((await sells(ann, 1))[2]).toBe(true);
  });
});

describe('a node of another version', () => {
  it('has nothing done by what the game can\'t read, and says so', async () => {
    const odd = 'Your node answers in a way that this game doesn\'t know. One of the two is out of date.';
    chain.insteadOf.set('weigh', [{ ok: true }]);
    expect(await sells(ann)).toEqual(['', odd, false]);
    chain.insteadOf.set('make', [{ ok: true, holds: 5_000 }]);
    expect((await sells(ann)).slice(1)).toEqual([odd, false]);
    expect(deals(ann)).toEqual([]);
    await sells(ann);
    await finds();
    const { id, give, want, ends } = [...chain.offers.values()].at(-1)!;
    for (const answer of [{ ok: true }, { ok: true, offer: { id, give, want, ends } }]) {
      chain.insteadOf.set('check', [answer]);
      expect(await buys(dee)).toEqual(['', odd, false]);
      chain.insteadOf.set('check', [answer]);
      expect(await back(ann)).toEqual(['', odd, false]);
    }
    // (It would say of the player's own that they are not.)
    chain.insteadOf.set('check', [{ ok: true, offer: { id, give, want, ends, fee: 5 } }]);
    expect(await back(ann)).toEqual(['', odd, false]);
    chain.insteadOf.set('check', [{ ok: true, offer: { id, give, want, ends, fee: 5, own: true } }]);
    expect(await buys(dee)).toEqual(['', 'These are your own. You can take them back under MINE.', false]);
    // Of a lot it has to say what the part costs, and how much is left.
    await sells(ann, 20, EACH / 2, 3, 4);
    await live([ann, dee]);
    const lot = [...chain.offers.values()].at(-1)!;
    const said = { id, give: lot.give, want: lot.want, ends: lot.ends, least: 4_000, fee: 5, left: 20_000, cost: EACH };
    for (const missing of ['cost', 'left', 'fee']) {
      chain.insteadOf.set('check', [{ ok: true, offer: { ...said, [missing]: undefined } }]);
      expect([missing, await buys(dee, here(dee)[0], 5)]).toEqual([missing, ['', odd, false]]);
    }
    chain.insteadOf.set('check', [{ ok: true, offer: { ...said, least: undefined } }]);
    expect(await buys(dee, here(dee)[0], 5)).toEqual(['', 'What the seller has signed is not what it says here.', false]);
    expect(chain.askedOf.filter(({ ask: { op } }) => op === 'take' || op === 'back')).toEqual([]);
  });
});

describe('a node that gives no answer', () => {
  it('may have made it all the same: then it is under MINE, and on the board', async () => {
    chain.insteadOf.set('make', ['unheard']);
    expect(await sells(ann)).toEqual([expect.any(String), 'Your node gave no answer. Look under MINE if they are for sale before you try it again.', false]);
    expect(deals(ann)).toEqual([]);
    await live([ann], 3);
    expect(stand(ann)).toEqual(['sells 5: open']);
    here(dee);
    await live([ann, dee]);
    expect(rows(dee)).toEqual([[5, 5, 'Ann', false, true]]);
    // Nothing is there twice, however often they look, …
    const mine = (): Deal[] => deals(ann).map(({ asOf: _, ...deal }) => deal);
    const before = mine();
    await skip(MINUTE);
    ann.as(({ market }) => market.lookForOwn());
    await live([ann], 3);
    expect([mine(), entries(ann).length]).toEqual([before, 1]);
    // …and nothing comes back that they took off their list.
    here(dee);
    await finds();
    await buys(dee);
    await blocks([ann, dee], 8);
    ann.as(({ market }) => market.forgetDeal(deals(ann)[0].text));
    ann.as(({ market }) => market.lookForOwn());
    await live([ann], 3);
    expect(deals(ann)).toEqual([]);
  });

  it('may have made another one just like the last: then both are there', async () => {
    await sells(ann);
    chain.insteadOf.set('make', ['unheard']);
    await sells(ann); // (in the same second)
    await live([ann], 3);
    expect([stand(ann), new Set(deals(ann).map(({ text }) => text)).size, new Set(deals(ann).map(({ until }) => Math.floor(until / 1000))).size]).toEqual([['sells 5: open', 'sells 5: open'], 2, 1]);
  });

  it('has more of the player\'s own than shares for test coins, which the game leaves alone', async () => {
    const [{ asset }, ends] = [ann.company(co)!.chia!, Math.floor(Date.now() / 1000) + 24 * 60 * 60];
    // Shares of something that this game knows nothing of.
    const [company, line] = ['Z'.repeat(43), 'y'.repeat(43)];
    const made = chain.answer('Ann', {
      op: 'found', company, line, by: ann.key, sig: ann.as(({ keypair }) => keypair.signIdentity(markBytes('testnet11', company, line))), code: 'ZZZ', hands: [{ to: homeOf('Ann'), shares: 100 }], fee: 1e10,
    });
    chain.block();
    const other = (made.sent as { asset: string }).asset;
    for (const [of, amount, want] of [[asset, 1_500, {}], [asset, 1_000, { asset: other }], [other, 1_000, {}], [asset, 2_000, {}]] as const) {
      expect(chain.trade('Ann', { op: 'make', give: { asset: of, amount }, want: { amount: EACH, ...want }, ends, holds: 5_000 }).ok).toBe(true);
    }
    ann.as(({ market }) => market.lookForOwn());
    await live([ann], 3);
    expect(stand(ann)).toEqual(['sells 2: open']);
  });

  it('is asked one thing at a time', async () => {
    await sells(ann);
    const waiting: ((answer: null) => void)[] = [];
    dee.as(({ offers }) => offers.setOffersLane(() => new Promise((done) => waiting.push(done))));
    here(dee);
    await live([ann, dee], 10);
    expect(waiting).toHaveLength(1);
    waiting[0](null);
    await live([dee], 5);
    expect(waiting).toHaveLength(1); // (a rest, as there was no answer)
    await live([dee], 10);
    expect(waiting).toHaveLength(2);
  });

  it('has said nothing where its answer lacks some of what was asked', async () => {
    await sells(ann);
    await live([ann], 3);
    here(dee);
    chain.insteadOf.set('look', [{ ok: true, seen: [] }]);
    await live([ann, dee], 3);
    expect(rows(dee)).toEqual([[5, 5, 'Ann', false, false]]);
    await live([dee], 22);
    expect(rows(dee)).toEqual([[5, 5, 'Ann', false, true]]);
  });

  it('may have bought them, or taken them back', async () => {
    await sells(ann);
    await finds();
    chain.insteadOf.set('take', ['unheard']);
    expect(await buys(dee)).toEqual([expect.any(String), 'Your node gave no answer. It may have bought them all the same: this page says so in some minutes.', true]);
    await blocks([ann, dee], 8);
    expect(stand(dee)).toEqual(['buys 5: done']);
    await sells(ann, 2);
    chain.insteadOf.set('back', ['unheard']);
    expect((await back(ann))[1]).toMatch(/^Your node gave no answer\. It may have taken them back/);
    await blocks([ann, dee], 7);
    expect(stand(ann)[0]).toBe('sells 2: back');
  });

  it('is not said any more once it knows of it, one way or the other', async () => {
    const isUnheard = (one: Member): boolean[] => deals(one).map(({ unheard }) => unheard === true);
    await sells(ann);
    await finds();
    chain.insteadOf.set('take', ['unheard']);
    await buys(dee);
    expect(isUnheard(dee)).toEqual([true]);
    await live([dee], 3);
    expect([isUnheard(dee), stand(dee)]).toEqual([[false], ['buys 5: way']]);
    // The same for a seller who wants them back.
    await sells(ben, 3);
    await live([ben], 3);
    chain.insteadOf.set('back', ['unheard']);
    await back(ben);
    expect(isUnheard(ben)).toEqual([true]);
    await live([ben], 3);
    expect([isUnheard(ben), stand(ben)]).toEqual([[false], ['sells 3: way']]);
    // Ann wants hers back while Dee buys them, and was not heard: that stays so until somebody has them.
    chain.insteadOf.set('back', [null]);
    await back(ann);
    await live([ann], 25);
    expect([isUnheard(ann), stand(ann)]).toEqual([[true], ['sells 5: open']]);
    await blocks([ann, dee], 2);
    expect([isUnheard(ann), stand(ann)]).toEqual([[false], ['sells 5: way']]);
  });

  it('has bought nothing where it wasn\'t reached at all: the player hears so after half an hour', async () => {
    await sells(ann);
    await finds();
    chain.insteadOf.set('take', [null]);
    expect((await buys(dee))[2]).toBe(true);
    await blocks([ann, dee], 3);
    expect([stand(dee), deals(dee)[0].unheard]).toEqual([['buys 5: way'], true]);
    await skip(30 * MINUTE);
    await live([ann, dee], 25);
    expect([stand(dee), news(dee)]).toEqual([['buys 5: lost'], ['📜 You did not get the 5 shares of Acme. You paid nothing.']]);
    // They are for sale still, and can be bought.
    expect((await buys(dee))[2]).toBe(true);
    await blocks([ann, dee], 8);
    expect(stand(dee)).toEqual(['buys 5: done']);
  });

  it('is asked again a little later, and nothing is made up meanwhile', async () => {
    await sells(ann);
    await finds();
    expect((await buys(dee))[2]).toBe(true);
    const asked = (): number => chain.askedOf.filter(({ wallet, ask: { op } }) => wallet === 'Dee' && op === 'look').length;
    chain.insteadOf.set('look', Array(200).fill(null));
    chain.block(8);
    await live([dee], 5);
    const from = asked();
    await live([dee], 60);
    expect([asked() - from <= 4, stand(dee)]).toEqual([true, ['buys 5: way']]);
    chain.insteadOf.clear();
    await live([dee], 25);
    expect(stand(dee)).toEqual(['buys 5: done']);
  });
});

describe('somebody who cheats', () => {
  /** Says that of some shares, on the board. */
  const says = (one: Member, over: Partial<ShareTerms>): void => {
    const deal = ann.as(({ market }) => market.deals()[0]);
    const { company, code, asset, net, shares, price, least, text, until } = deal;
    one.as(() => one.game.market.tellBoard(sharesIn({ co, company, code, asset, net, shares, price, ...(least && { least }), text, until, ...over }), { until }));
  };

  it('finds no one who sees more in it than what the seller signed', async () => {
    const eve = await player('Eve');
    await sells(ann, 5);
    for (const one of [eve, dee]) here(one);
    await live(all);
    says(eve, { shares: 50 });
    says(eve, { price: 5 });
    says(eve, { text: `offer1${'q'.repeat(140)}` });
    says(eve, {}); // (Just what Ann says: it leads to the same shares, and is there once.)
    await pass(100);
    await live(all, 1);
    expect(rows(dee).length).toBeGreaterThan(1);
    await live(all, 8);
    expect(rows(dee)).toEqual([[5, 5, 'Ann', false, true]]);
  });

  it('is told so by the node, if it is asked to buy at once', async () => {
    const eve = await player('Eve');
    await sells(ann, 5);
    chain.insteadOf.set('look', Array(50).fill(null));
    await finds();
    here(eve);
    await live(all);
    says(eve, { price: 1e9 });
    await live(all, 2);
    expect(rows(dee)).toEqual([[5, 0.05, 'Eve', true, false], [5, 5, 'Ann', true, false]]);
    expect(await buys(dee)).toEqual(['', 'What the seller has signed is not what it says here.', false]);
    // (From then on their game knows what the text comes to, whoever puts it up.)
    expect(rows(dee)).toEqual([[5, 5, 'Ann', true, true]]);
    expect(chain.askedOf.filter(({ ask: { op } }) => op === 'take')).toEqual([]);
  });

  it('has shares of another kind for sale under the company\'s name: whoever has its book sees none of those', async () => {
    const eve = await player('Eve');
    // Eve founded another Acme, and wants the same short name.
    const other = eve.found('Acme');
    await expect(toChia(chain, [eve], other)).rejects.toThrow('Another company has this short name already. Pick another one.');
    await sells(ann, 5);
    for (const one of [eve, dee]) here(one);
    await live(all);
    says(eve, { asset: 'ee'.repeat(32), text: `offer1${'z'.repeat(140)}` });
    await live(all, 1);
    const asOffered = (one: Member): [string, boolean | undefined][] => here(one).map((sale) => [sale.name, one.as(({ market }) => market.isFirst(sale))]);
    // (Somebody without the book hears from Chia whose the short name is.)
    chain.insteadOf.set('look', Array(50).fill(null));
    await live(all, 30);
    expect(asOffered(dee).sort()).toEqual([['Ann', true], ['Eve', false]]);
    expect(asOffered(ann)).toEqual([['Ann', true]]);
  });
});

describe('whose the short name is', () => {
  it('isn\'t known as long as the node can\'t say, and is asked once an hour', async () => {
    await sells(ann);
    const isFirst = (): boolean | undefined => dee.as(({ market }) => market.isFirst(market.sharesNow()[0]));
    const asked = (): number => chain.asked.filter(({ wallet, ask: { op } }) => wallet === 'Dee' && op === 'code').length;
    here(dee);
    chain.instead.set('code', [null, { ok: false, why: 'chain', error: 'x' }]);
    await live([ann, dee], 25);
    expect([asked(), isFirst()]).toEqual([2, undefined]);
    await live([dee], 25);
    expect([asked(), isFirst()]).toEqual([3, true]);
    await live([dee], 60);
    expect(asked()).toBe(3);
    await skip(60 * MINUTE);
    await live([dee], 5);
    expect(asked()).toBe(4);
  });

  it('is nobody\'s where the node refuses it, and that isn\'t asked again at once', async () => {
    dee.as(({ market }) => market.lookInto([{ text: 'offer1q', code: 'BEAM', known: null }]));
    for (let i = 0; i < 50; i += 1) {
      dee.as(({ market }) => market.lookInto([{ text: 'offer1q', code: 'BEAM', known: null }]));
      await live([], 1);
    }
    expect(chain.asked.filter(({ wallet, ask: { op } }) => wallet === 'Dee' && op === 'code')).toHaveLength(1);
    expect(dee.as(({ market }) => market.isFirst({ known: null, code: 'BEAM', asset: 'x' }))).toBe(false);
  });
});

describe('what stands against buying any', () => {
  it('is what the founder did wrong, by the company\'s book', async () => {
    const why = (one: Member, asset = one.company(co)!.chia!.asset): string | null => one.as(({ market }) => market.whyNotBuy(co, asset));
    expect(why(ann)).toBeNull();
    expect(why(ann, 'ee'.repeat(32))).toBe('By the book of the company these are none of its shares.');
    expect(dee.as(({ market }) => market.whyNotBuy(co, 'ee'))).toBe('Whose shares these are is in the book of the company. Look that up first.');
    ann.on(null);
    await skip(2 * 60 * MINUTE);
    ann.as(({ books }) => books.tendCompanies());
    expect(why(ann, 'x')).toBe("This game can't tell just now how its shares stand on Chia.");
  });

  it('is that there are others, which the founder made before them', async () => {
    const cid = await player('Cid');
    const best = cid.found('Best');
    const line = 'x'.repeat(43);
    chain.leave({ company: best, line, sig: cid.as(({ keypair }) => keypair.signIdentity(markBytes('testnet11', best, line))), from: homeOf('Cid'), made: { asset: 'aa'.repeat(32), code: 'BESTE', hands: `${homeOf('Cid')}:100` } });
    chain.block();
    await skip(MINUTE);
    await toChia(chain, [cid], best, 'BEST');
    const { doubts, chia } = cid.company(best)!;
    expect(doubts).toMatchObject([{ k: 'before' }]);
    const said = cid.as(({ market }) => market.whyNotBuy(best, chia!.asset));
    expect(said).toMatch(/^Whoever founded it made other shares for it before these, on .*, by something that this game has never heard of\. It may be those that count\.$/);
    // …nor can anybody sell them.
    expect((await sure(cid, (market) => market.sell(best, 1, EACH, 3)))[1]).toBe(said);
  });

  it('is that the company is closed', async () => {
    const end = ann.sign(({ book }) => book.askToClose(ann.company(co)!, ann.me(), ann.key, 'Ann'));
    await allMeet([ann, ben], co);
    ben.sign(({ book }) => book.sayYes(ben.company(co)!, ben.me(), ben.company(co)!.asks.find(({ id }) => id === end)!));
    await decided(chain, [ann, ben], co, end);
    const why = (): string | null => ann.as(({ market }) => market.whyNotBuy(co, ann.company(co)!.chia!.asset));
    await skip(6 * DAY);
    await allMeet([ann, ben], co);
    expect(why()).toBeNull();
    await skip(DAY + MINUTE);
    await allMeet([ann, ben], co);
    expect(why()).toBe('This company is closed. Its shares are good for nothing any more.');
    expect((await sells(ann, 1))[1]).toBe(why());
  });

  it('is said in the question as well, where it is only a warning; and what comes up after it counts, too', async () => {
    await sells(ann);
    await finds();
    // Something was decided that is in nobody's book.
    const line = 'x'.repeat(43);
    chain.leave({ company: co, line, sig: ann.as(({ keypair }) => keypair.signIdentity(markBytes('testnet11', co, line))), from: homeOf('Ann') });
    chain.block();
    await skip(11 * MINUTE);
    await live([ann, dee], 20);
    const move = await ask(dee, (market) => market.buy(here(dee)[0])) as { ask: string; go: () => Promise<{ say: string }> };
    expect(move.ask).toMatch(/^Buy 5 shares of Acme for 0\.1 TXCH\? The network takes 0\.0006 TXCH on top\. But: Something was decided in it on .* that this game has not heard of\. Somebody who is in it can tell\.$/);
    // Dee is sure only hours later, when the game can't tell any more how the company stands.
    dee.on(null);
    await skip(2 * 60 * MINUTE);
    expect((await dee.as(move.go)).say).toBe("This game can't tell just now how its shares stand on Chia.");
    expect([deals(dee), chain.askedOf.filter(({ ask: { op } }) => op === 'take')]).toEqual([[], []]);
  });
});

describe('what else a page asks for', () => {
  const past = (one: Member): Past | null => one.as(({ market }) => market.pastSales(one.company(co)!.chia!.asset));
  const whyNone = (one: Member, of: 'stock' | 'past'): string => one.as(({ market }) => market.whyNone(of));
  /** So many seconds, in which they look at that. */
  async function look(what: () => unknown, seconds = 2): Promise<void> {
    for (let i = 0; i < seconds; i += 1) {
      what();
      await live([], 1);
    }
  }

  it('is what they went for, the latest first, and what sold meanwhile a minute later', async () => {
    expect(past(ann)).toBeNull();
    await look(() => past(ann));
    expect(past(ann)).toMatchObject({ sales: [], isMore: false });
    await finds();
    for (const [shares, each] of [[5, EACH], [2, 3 * EACH]]) {
      await sells(ann, shares, each);
      await live([ann, dee]);
      expect((await buys(dee))[2]).toBe(true);
      await blocks([ann, dee], 7);
    }
    await look(() => past(ann), 3);
    const sales = past(ann)!.sales.map(({ units, price }) => [units, price]);
    expect(sales).toEqual([[2_000, 6 * EACH], [5_000, 5 * EACH]]);
    expect(past(ann)!.sales[0].at).toBeGreaterThan(past(ann)!.sales[1].at);
    const asked = (): number => chain.asked.filter(({ ask: { op } }) => op === 'sales').length;
    const from = asked();
    await look(() => past(ann), 55);
    expect(asked()).toBe(from);
    await look(() => past(ann), 10);
    expect(asked()).toBe(from + 1);
    // Nobody looks any more.
    await live([], 130);
    expect(asked()).toBe(from + 1);
    // What is there is of these shares, and not of others that somebody looks at next.
    expect(ann.as(({ market }) => market.pastSales('ee'))).toBeNull();
    chain.instead.set('sales', [{ ok: true, height: 7, sales: [], more: 'there are more' }]);
    await look(() => ann.as(({ market }) => market.pastSales('ee')), 2);
    expect(ann.as(({ market }) => market.pastSales('ee'))).toMatchObject({ sales: [], isMore: true });
  });

  it('is no old count of what is in the wallet, once anything of theirs was for sale or bought since', async () => {
    const free = (): number | undefined => ann.as(({ market }) => market.sharesStock()?.map((one) => one.free)[0]);
    await look(free);
    expect(free()).toBe(60_000);
    // They look at something else for some minutes, and come back.
    await live([], 5 * 60);
    expect(free()).toBe(60_000);
    await live([], 5);
    await sells(ann, 20);
    expect(free()).toBeUndefined();
    await look(free);
    expect(free()).toBe(40_000);
    // As long as they look at it, it stays until there is another count, and that comes at once.
    await sells(ann, 5);
    expect(free()).toBe(40_000);
    await look(free);
    expect(free()).toBe(35_000);
    // Somebody buys them, and Ann hears of it on another page.
    await finds();
    expect((await buys(dee))[2]).toBe(true);
    await blocks([ann, dee], 8);
    expect(news(ann)).toHaveLength(1);
    expect(free()).toBeUndefined();
    // What is sold while the node is still counting makes that an old count, too.
    const node = chain.lane('Ann');
    ann.as(({ shares }) => shares.setSharesLane(async (asked) => {
      const says = await node(asked);
      await new Promise<void>((done) => setTimeout(done, 5_000));
      return says;
    }));
    await look(free, 3);
    await sells(ann, 1);
    await look(free, 12);
    expect(free()).toBe(34_000);
  });

  it('is counted anew every twenty seconds as long as they look at it, as some can come from elsewhere', async () => {
    const units = (): number | undefined => ann.as(({ market }) => market.sharesStock()?.map((one) => one.units)[0]);
    await look(units);
    expect(units()).toBe(60_000);
    chain.move(ann.company(co)!.chia!.asset, 'Ben', 'Ann', 3_000);
    chain.block();
    await look(units, 15);
    expect(units()).toBe(60_000);
    await look(units, 10);
    expect(units()).toBe(63_000);
  });

  it('comes with the reason why there is none, for as long as that is so', async () => {
    const stockOf = (): unknown => ann.as(({ market }) => market.sharesStock());
    expect([whyNone(ann, 'stock'), whyNone(ann, 'past')]).toEqual(['', '']);
    ann.on(chain, '');
    await look(stockOf);
    expect([stockOf(), whyNone(ann, 'stock'), whyNone(ann, 'past')]).toEqual([null, 'Your node has no wallet on Chia. The Bank can make you one.', '']);
    chain.instead.set('sales', [{ ok: true, height: 7 }]);
    await skip(MINUTE);
    await look(() => past(ann));
    expect([past(ann), whyNone(ann, 'past')]).toEqual([null, 'Your node answers in a way that this game doesn\'t know. One of the two is out of date.']);
    ann.on(chain);
    chain.instead.set('have', [{ ok: true, have: [] }]);
    await skip(MINUTE);
    await look(stockOf);
    expect([stockOf(), whyNone(ann, 'stock')]).toEqual([null, 'Your node answers in a way that this game doesn\'t know. One of the two is out of date.']);
    await skip(MINUTE);
    await look(() => (stockOf(), past(ann)), 3);
    expect([stockOf(), past(ann)]).toMatchObject([[{ units: 60_000 }], { sales: [] }]);
    expect([whyNone(ann, 'stock'), whyNone(ann, 'past')]).toEqual(['', '']);
  });

  it('of the player\'s own is asked more often while they look at it', async () => {
    await sells(ann);
    await live([ann], 25);
    const looks = (): number => chain.askedOf.filter(({ wallet, ask: { op } }) => wallet === 'Ann' && op === 'look').length;
    let from = looks();
    await live([], 60);
    expect(looks() - from).toBeLessThanOrEqual(1);
    from = looks();
    await look(() => ann.as(({ market }) => market.lookForOwn()), 60);
    // (All that the node has of theirs once, and then theirs every twenty seconds.)
    expect(chain.askedOf.filter(({ ask: asked }) => asked.op === 'look' && !asked.offers.length)).toHaveLength(1);
    expect([looks() - from >= 3, looks() - from <= 5]).toEqual([true, true]);
  });
});

describe('the node is asked', () => {
  const asked = (one: Member, op = 'look'): number => [...chain.askedOf, ...chain.asked].filter(({ wallet, ask: is }) => wallet === one.name && is.op === op).length;
  /** How often in so many seconds in which nobody looks at anything. */
  const during = async (one: Member, seconds: number, op?: string): Promise<number> => {
    const from = asked(one, op);
    await live([], seconds);
    return asked(one, op) - from;
  };

  it('of what is on its way every twenty seconds, also while nobody looks, and of nothing that is over', async () => {
    await sells(ann);
    await finds();
    await live([], 5);
    expect(await during(ann, 115)).toBeLessThanOrEqual(1);
    expect((await buys(dee))[2]).toBe(true);
    chain.block();
    await live([], 25);
    expect(deals(dee)[0].word).toBe('landing');
    expect(await during(dee, 60)).toBe(3);
    chain.block(7);
    await skip(2 * MINUTE);
    await live([], 25);
    expect([stand(ann), stand(dee)]).toEqual([['sells 5: done'], ['buys 5: done']]);
    expect([await during(ann, 150), await during(dee, 150)]).toEqual([0, 0]);
  });

  it('of what is on the screen, once a minute, and no longer than it is there', async () => {
    const codes = asked(ann, 'code');
    await sells(ann);
    here(dee);
    await live([ann, dee], 5);
    const from = asked(dee);
    await live([dee], 61);
    expect(asked(dee) - from).toBe(1);
    expect(await during(dee, 130)).toBeLessThanOrEqual(1);
    expect(await during(dee, 130)).toBe(0);
    // Whose the short name is, it asks of those alone whose book this game lacks.
    await live([ann, dee], 5);
    expect([asked(ann, 'code') - codes, asked(dee, 'code')]).toEqual([0, 1]);
  });

  it('of all of them in turn, where there are more than it can be asked at once', async () => {
    const [{ asset }, ends] = [ann.company(co)!.chia!, Math.floor(Date.now() / 1000) + 24 * 60 * 60];
    for (let i = 0; i < 40; i += 1) expect(chain.trade('Ann', { op: 'make', give: { asset, amount: 1_000 }, want: { amount: EACH + i }, ends, holds: 1_000 }).ok).toBe(true);
    // Dee is after all of them, and they are taken just then.
    const texts = [...chain.offers.keys()];
    dee.game.kept.set('ssf-market-shares', JSON.stringify(texts.map((text, i) => ({ k: 'buys', at: Date.now(), word: 'open', co, company: 'Acme', code: 'ACME', asset, net: 'testnet11', shares: 1, price: EACH + i, text, until: ends * 1000 }))));
    await dee.reload();
    chain.has.set('Dee', 1e15);
    for (const { text, give, want } of chain.offers.values()) chain.trade('Dee', { op: 'take', text, give, want, fee: 1e9 });
    chain.block();
    await live([], 4);
    expect(deals(dee).map(({ word }) => word)).toEqual(Array(40).fill('landing'));
    expect(chain.askedOf.flatMap(({ wallet, ask: is }) => (wallet === 'Dee' && is.op === 'look' ? [is.offers.length] : []))).toEqual([32, 32]);
    // …and the same for what is on the screen.
    here(ann);
    ann.as(({ market }) => market.lookInto(texts.map((text) => ({ text, code: 'ACME', known: null }))));
    const from = asked(ann);
    await live([], 3);
    expect(asked(ann) - from).toBe(2);
  });

  it('of others without a word on what the player just did', async () => {
    await sells(ann);
    await sells(ben, 3);
    await live([], 3);
    expect((await back(ann))[2]).toBe(true);
    // (What it said of it last is older than that, and it isn't asked again so soon.)
    for (let i = 0; i < 5; i += 1) {
      await live([ann, ben], 1);
      expect(stand(ann)).toEqual(['sells 5: way']);
    }
    expect(rows(ann)).toEqual([[3, 3, 'Ben', true, true]]);
  });

  it('and tells of each thing once, also while the player stays at its page', async () => {
    await sells(ann);
    await finds();
    const [sale] = here(dee);
    await buys(dee, sale);
    const stays = async (seconds: number): Promise<void> => {
      for (let i = 0; i < seconds; i += 1) {
        dee.as(({ market }) => market.lookInto([sale]));
        await live([], 1);
      }
    };
    await stays(5);
    chain.block(8);
    await stays(150);
    expect([stand(dee), news(dee).length]).toEqual([['buys 5: done'], 1]);
  });

  it('at once where they want something back that is gone', async () => {
    const takes = (): void => {
      const { text, give, want } = [...chain.offers.values()].at(-1)!;
      expect(chain.trade('Cid', { op: 'take', text, give, want, fee: 1e9 }).ok).toBe(true);
      chain.block();
    };
    await sells(ann);
    await live([], 25);
    takes();
    expect(await back(ann)).toEqual(['', 'Somebody has taken this offer.', false]);
    await live([], 2);
    expect(stand(ann)).toEqual(['sells 5: way']);
    // …or somebody was faster while they thought about it.
    await sells(ann, 3);
    await live([], 25);
    const move = await ask(ann, (market) => market.takeBack(market.deals()[0])) as { go: () => Promise<{ say: string }> };
    takes();
    expect((await ann.as(move.go)).say).toBe('Somebody has taken this offer.');
    await live([], 2);
    expect(stand(ann)[0]).toBe('sells 3: way');
  });
});

describe('a player who is blocked', () => {
  it('has nothing for sale here, whatever they say', async () => {
    await sells(ann);
    await finds();
    expect(rows(dee)).toHaveLength(1);
    dee.game.kept.set('ssf-chat-blocked', JSON.stringify([ann.key]));
    expect(rows(dee)).toEqual([]);
    dee.game.kept.set('ssf-chat-blocked', '[]');
    expect(rows(dee)).toHaveLength(1);
  });
});

describe('outside of the game', () => {
  /** A Splash program runs beside the nodes of these. */
  const splash = (...who: Member[]): void => who.forEach(({ name }) => void chain.splashes.set(name, { port: 4000, peers: 1 }));
  const shows = (one: Member, shares = 5, least?: number) => sure(one, (market) => market.sell(co, shares, EACH, 3, least, true));
  const told = (one: Member) => one.as(({ market }) => market.deals().map(({ outside }) => outside === true));
  const asked = (one: Member): string[] => chain.askedOf.flatMap(({ wallet, ask: is }) => (wallet === one.name && ['show', 'splash'].includes(is.op) ? [is.op] : []));
  /** Zoe doesn't play. She buys it with another program, by its text alone. */
  const zoeBuys = (text: string): boolean => {
    const { give, want } = chain.offers.get(text)!;
    return chain.trade('Zoe', { op: 'take', text, give, want, fee: 1e9 }).ok;
  };
  /** …and has shares of her own, out of Ben's. */
  const zoeHas = async (shares: number): Promise<string> => {
    const { asset } = ann.company(co)!.chia!;
    chain.move(asset, 'Ben', 'Zoe', shares * 1_000);
    chain.block();
    return asset;
  };
  const outside = (one: Member) => here(one).filter(({ isOutside }) => isOutside);

  it('somebody who does not play buys what the seller shows there', async () => {
    splash(ann);
    const [question, , isDone] = await shows(ann);
    expect(question).toContain('and all that it does on Chia. Your Splash program tells others outside of the game, too: whoever hears of it there can buy with any wallet.');
    expect([isDone, told(ann)]).toEqual([true, [true]]);
    await live([], 2);
    expect(chain.outside).toEqual([deals(ann)[0].text]);
    expect(zoeBuys(chain.outside[0])).toBe(true);
    await blocks([], 8);
    await live([], 25);
    expect([stand(ann), news(ann)]).toEqual([['sells 5: done'], ['📜 Somebody bought your 5 shares of Acme for 0.1 TXCH. The test coins are in your wallet.']]);
    // …and it is told no more.
    await skip(DAY);
    await live([], 60);
    expect(chain.outside).toHaveLength(1);
  });

  it('nobody hears of anything that the seller has not said so of', async () => {
    splash(ann, ben);
    await sells(ann);
    await live([ann, ben], 130);
    expect([chain.outside, asked(ann), told(ann)]).toEqual([[], [], [false]]);
    // They can say so later, …
    const move = await ask(ann, (market) => market.showOutside(market.deals()[0]));
    expect(move).toMatchObject({ ask: 'Show 5 shares of Acme outside of the game as well? Your Splash program tells others outside of the game, too: whoever hears of it there can buy with any wallet. Once told, only taking the shares back ends it.' });
    await live([], 3);
    expect(chain.outside).toEqual([]);
    await ann.as((move as { go: () => Promise<unknown> }).go);
    await live([], 3 * 60);
    expect([told(ann), chain.outside.length]).toEqual([[true], 2]);
    // …also after their page was loaded again: it is told at once then, as nobody knows any more when it was the last time.
    await ann.reload();
    await live([], 2);
    expect(chain.outside).toHaveLength(3);
    // …and have it told no more.
    ann.as(({ market }) => market.hideOutside(market.deals()[0]));
    await live([], 5 * 60);
    expect([told(ann), chain.outside.length]).toEqual([[false], 3]);
    // Whoever heard of it can buy it all the same.
    expect(zoeBuys(chain.outside[0])).toBe(true);
  });

  it('nobody hears of it any more once the seller takes it back, or its time is up', async () => {
    splash(ann);
    await shows(ann);
    await shows(ann, 3);
    await live([], 3);
    expect(chain.outside).toHaveLength(2);
    expect((await back(ann))[2]).toBe(true);
    await live([], 3 * 60);
    expect(chain.outside.slice(2)).toEqual([deals(ann).find(({ shares }) => shares === 5)!.text]);
    // Taking it back came to nothing: they said that they want it back, so nobody is told until that is done.
    chain.lose();
    await skip(DAY);
    await live([], 60);
    expect(stand(ann)).toEqual(['sells 3: open', 'sells 5: open']);
    const [three, five] = deals(ann);
    expect(chain.outside.filter((text) => text === three.text)).toHaveLength(1);
    const before = chain.outside.filter((text) => text === five.text).length;
    await skip(2 * DAY);
    await live([], 60);
    expect(chain.outside.filter((text) => text === five.text)).toHaveLength(before);
  });

  it('what goes in parts goes to a wallet that knows such offers, and is told as long as some are left', async () => {
    splash(ann);
    expect((await shows(ann, 20, 5))[0]).toContain('whoever hears of it there can buy with a wallet that takes offers in parts. Once somebody has bought some,');
    await live([], 2);
    const [text] = chain.outside;
    const { give, want } = chain.offers.get(text)!;
    const buysTen = (): boolean => chain.trade('Zoe', { op: 'take', text, give: { ...give, amount: 10_000 }, want: { amount: want.amount / 2 }, fee: 1e9 }).ok;
    expect(buysTen()).toBe(true);
    await blocks([], 8);
    await live([], 25);
    expect(deals(ann)).toMatchObject([{ left: 10, outside: true }]);
    const before = chain.outside.length;
    await skip(30 * MINUTE);
    await live([], 3);
    expect(chain.outside.length).toBe(before + 1);
    expect(await ask(ann, (market) => market.showOutside(market.deals()[0]))).toMatchObject({ ask: expect.stringMatching(/^Show 10 shares of Acme outside/) });
    expect(buysTen()).toBe(true);
    await blocks([], 8);
    await live([], 25);
    expect(stand(ann)).toEqual(['sells 20: done']);
  });

  it('others sell some as well, and the player buys them like those of the game', async () => {
    splash(ben);
    const asset = await zoeHas(10);
    const text = chain.sellOutside('Zoe', asset, 5_000, 4 * EACH);
    expect(outside(ben)).toEqual([]);
    await live([ben], 3);
    const [sale] = here(ben);
    expect(rows(ben)).toEqual([[5, 4, '', true, true]]);
    expect(sale).toMatchObject({ text, isOutside: true, who: '', until: Infinity, company: 'Acme' });
    expect(await buys(ben)).toEqual(['Buy 5 shares of Acme for 0.08 TXCH? The network takes 0.0006 TXCH on top.', 'They are on their way to your wallet. That takes some minutes.', true]);
    // (What is kept of it has an end, as that is written down.)
    expect(deals(ben)[0].until).toBeCloseTo(Date.now() + 7 * DAY, -4);
    await blocks([ben], 8);
    await live([ben], 25);
    expect([stand(ben), rows(ben)]).toEqual([['buys 5: done'], []]);
    await ben.reload();
    expect(stand(ben)).toEqual(['buys 5: done']);
  });

  it('others\' are not here where no Splash program runs, or whose shares they are is not known', async () => {
    splash(dee);
    const asset = await zoeHas(10);
    chain.sellOutside('Zoe', asset, 5_000, 4 * EACH);
    chain.sellOutside('Zoe', 'ab'.repeat(32), 5_000, 4 * EACH);
    await live([ben, dee], 25);
    expect([rows(ben), rows(dee)]).toEqual([[], []]);
    await finds();
    await live([dee], 3);
    expect(rows(dee)).toEqual([[5, 4, '', true, true]]);
  });

  it('what is there no more is never on the screen, and what may be there again is looked at', async () => {
    splash(ben);
    const asset = await zoeHas(10);
    const text = chain.sellOutside('Zoe', asset, 5_000, 4 * EACH);
    const { give, want } = chain.offers.get(text)!;
    expect(chain.trade('Cid', { op: 'take', text, give, want, fee: 1e9 }).ok).toBe(true);
    chain.block();
    const looks = (): number => chain.askedOf.filter(({ wallet, ask: is }) => wallet === 'Ben' && is.op === 'look').length;
    for (let i = 0; i < 70; i += 1) {
      expect(rows(ben)).toEqual([]);
      await live([ben], 1);
    }
    // (Somebody is about to have it. That can still be undone.)
    expect(looks()).toBe(2);
    chain.undo();
    chain.lose();
    chain.block();
    await live([ben], 61);
    expect(rows(ben)).toEqual([[5, 4, '', true, true]]);
  });

  it('what a player of the game sells has their name, also where it comes in from there', async () => {
    splash(ann, ben);
    await shows(ann);
    await live([ann, ben], 25);
    expect(chain.outside).toHaveLength(1);
    expect(rows(ben)).toEqual([[5, 5, 'Ann', true, true]]);
    // …and whoever has BLOCKed them sees nothing of it.
    ben.game.kept.set('ssf-chat-blocked', JSON.stringify([ann.key]));
    expect(rows(ben)).toEqual([]);
    await live([ben], 25);
    expect(rows(ben)).toEqual([]);
    ben.game.kept.set('ssf-chat-blocked', '[]');
    expect(rows(ben)).toHaveLength(1);
  });

  it('is there, whatever somebody else says of it on the board', async () => {
    splash(ben);
    const asset = await zoeHas(10);
    const text = chain.sellOutside('Zoe', asset, 5_000, 4 * EACH);
    const eve = await player('Eve');
    here(eve);
    await live([ben, eve], 25);
    expect(rows(ben)).toEqual([[5, 4, '', true, true]]);
    // Eve says that these cost next to nothing. (That Ben has BLOCKed somebody makes no difference, as it isn't Eve.)
    ben.game.kept.set('ssf-chat-blocked', JSON.stringify([ann.key]));
    const { until } = here(ben)[0];
    eve.as(() => eve.game.market.tellBoard(sharesIn({ co, company: 'Acme', code: 'ACME', asset, net: 'testnet11', shares: 5, price: 1e9, text, until: Date.now() + DAY }), { until: Math.min(until, Date.now() + DAY) }));
    await live([ben, eve], 5);
    expect(rows(ben)).toEqual([[5, 4, '', true, true]]);
  });

  it('is looked at by the node before it is on the screen, and nothing else is that nobody looks at', async () => {
    splash(ben);
    const asset = await zoeHas(10);
    await sells(ann);
    await sells(ann, 3);
    const text = chain.sellOutside('Zoe', asset, 5_000, 4 * EACH);
    const looked = (): string[] => [...new Set(chain.askedOf.flatMap(({ wallet, ask: is }) => (wallet === 'Ben' && is.op === 'look' ? is.offers : [])))];
    const five = deals(ann).find(({ shares }) => shares === 5)!;
    here(ann);
    for (let i = 0; i < 25; i += 1) {
      // Ben looks at one of the three.
      ben.as(({ market }) => (ben.game.market.wantBoard(), market.lookInto(market.sharesNow().filter((sale) => sale.text === five.text))));
      await live([ann], 1);
      ben.game.meet(ann.game);
    }
    expect(looked().sort()).toEqual([five.text, text].sort());
  });

  it('the game hears of it all while the MARKET is open, and only then', async () => {
    splash(ben);
    const asset = await zoeHas(10);
    const heard = (): number => chain.askedOf.filter(({ wallet, ask: is }) => wallet === 'Ben' && is.op === 'heard').length;
    await live([], 60);
    expect(heard()).toBe(0);
    // (Also where nothing else is for sale.)
    await live([ben], 41);
    expect(heard()).toBe(3);
    chain.sellOutside('Zoe', asset, 5_000, 4 * EACH);
    await live([ben], 21);
    expect(rows(ben)).toHaveLength(1);
    const before = heard();
    await live([], 60);
    expect(heard()).toBe(before);
    // The player's own Splash is asked nothing for that.
    expect(asked(ben)).toEqual([]);
  });
});

describe('a node on no test network', () => {
  it('has nothing for sale, and says that somebody has', async () => {
    await sells(ann);
    dee.on(null);
    const isElsewhere = (one: Member): boolean => one.as(({ market }) => market.isElsewhere());
    here(dee);
    expect(isElsewhere(dee)).toBe(false);
    await live([ann, dee]);
    expect([here(dee), isElsewhere(dee), isElsewhere(ann)]).toEqual([[], true, false]);
    expect(chain.askedOf.filter(({ wallet }) => wallet === 'Dee')).toEqual([]);
  });
});

it('asks its node for nothing as long as nobody looks and the player sells nothing', async () => {
  const from = chain.asked.length;
  for (let i = 0; i < 60; i += 1) {
    for (const one of all) void one.as(({ market }) => market.tendShares());
    await skip(i * MINUTE);
  }
  expect([chain.askedOf, chain.asked.length - from]).toEqual([[], 0]);
});
