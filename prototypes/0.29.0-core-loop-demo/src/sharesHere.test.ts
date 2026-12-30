// sharesHere.ts: a player sells shares of a company on the market's board, and somebody who never had to do with the
// company finds them there, looks up its book, and buys. Each player has a game of their own, and a node and a wallet on
// a pretended chain (sharesTestKit.ts).

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Move } from './companyMoves';
import { Member, allMeet, readCode, toChia } from './companyTestKit';
import type { Signed } from './market';
import { MOST_OPEN } from './market';
import { sharesIn, type ForSale, type ShareTerms } from './marketShares';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import type { Deal } from './sharesHere';
import { SharesChain } from './sharesTestKit';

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
const sells = (one: Member, shares = 5, each = EACH, days = 3) => sure(one, (market) => market.sell(co, shares, each, days));
const buys = (one: Member, sale = here(one)[0]) => sure(one, (market) => market.buy(sale));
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

describe('shares that somebody sells', () => {
  it('are bought by a stranger, who has a vote by them, and may do nothing', async () => {
    expect(await stock(ann)).toEqual([['Acme', 60, 60]]);
    expect(await sells(ann)).toEqual([
      expect.stringMatching(/^Sell 5 shares of Acme for 0\.1 TXCH\? Whoever pays first has them, until .*, also while you are away\.$/), 'They are for sale.', true,
    ]);
    expect(stand(ann)).toEqual(['sells 5: open']);
    here(dee);
    await live([ann, dee]);
    // (Dee's game knows only what Ann's says, and what its node reads in it.)
    expect(rows(dee)).toEqual([[5, 5, 'Ann', false, true]]);
    expect(rows(ann)).toEqual([[5, 5, 'Ann', true, true]]);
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

  it('are taken back, but not from whoever was faster', async () => {
    await sells(ann, 3);
    await finds();
    expect(await back(ann)).toEqual(['Take 3 shares of Acme back? That takes 0.0003 TXCH for the network. Until Chia has it, in some minutes, somebody can still buy them.', 'They are on their way back.', true]);
    expect(stand(ann)).toEqual(['sells 3: way']);
    expect(await back(ann)).toEqual([expect.any(String), 'Your wallet waits for something else to reach Chia. Try again in a few minutes.', false]);
    await live([ann, dee], 5);
    expect([rows(dee), entries(ann).map(({ state }) => state)]).toEqual([[], ['back']]); // no longer offered to anybody
    await blocks([ann, dee], 2);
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
    await blocks([ann], 2);
    expect((await sells(ann, 1))[2]).toBe(true);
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
    // Nothing is there twice, however often they look.
    ann.as(({ market }) => market.lookForOwn());
    await live([ann], 3);
    expect([stand(ann).length, entries(ann).length]).toEqual([1, 1]);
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
    await blocks([ann, dee], 2);
    expect(stand(ann)[0]).toBe('sells 2: back');
  });

  it('has bought nothing where it wasn\'t reached at all: the player hears so after half an hour', async () => {
    await sells(ann);
    await finds();
    chain.insteadOf.set('take', [null]);
    expect((await buys(dee))[2]).toBe(true);
    await blocks([ann, dee], 3);
    expect(stand(dee)).toEqual(['buys 5: way']);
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
    const { company, code, asset, net, shares, price, text, until } = deal;
    one.as(() => one.game.market.tellBoard(sharesIn({ co, company, code, asset, net, shares, price, text, until, ...over }), { until }));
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
