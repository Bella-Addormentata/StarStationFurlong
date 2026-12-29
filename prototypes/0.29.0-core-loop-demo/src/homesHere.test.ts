// homesHere.ts: a module that a company sells is on the market's board by itself, and somebody who never had to do with
// the company finds it there, looks up its book, and bids. Each player has a game of their own.

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Member, allMeet, readCode } from './companyTestKit';
import type { Signed } from './market';
import type { HomeTerms } from './marketHomes';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';

const DAY = 24 * 60 * 60_000;
let ann: Member;
let ben: Member;
let dee: Member;
let co: string;
beforeAll(readCode, 60_000);
/** Ann and Ben have 60 and 40 shares of Acme, which has the den for its own. Dee is nobody to it. */
beforeEach(async () => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  [ann, ben, dee] = [await Member.make('Ann'), await Member.make('Ben'), await Member.make('Dee')];
  ann.own('den').enter('den');
  ben.enter('den');
  dee.enter('hall');
  co = ann.found('Acme');
  ann.give(co, ben, 40);
  expect(ann.as(({ property }) => property.giveModule(co, 'Den'))).toBe(true);
  ann.meet(ben, 'den');
  await pass(100);
  ben.enter('hall');
  await allMeet([ann, ben], co);
  expect(ben.company(co)!.owns).toHaveLength(1);
});
afterEach(() => {
  for (const one of [ann, ben, dee]) one.as(() => one.game.market.closeBoard());
  endGames();
});

/** So many seconds, in which these hear of each other's books, and of what is on the board. */
async function live(members: readonly Member[], seconds: number, board: readonly Member[] = members): Promise<void> {
  for (let i = 0; i < seconds; i += 1) {
    for (const one of members) one.as(({ books, homes }) => (books.tendCompanies(), homes.tendHomes()));
    for (const one of members) for (const other of members) if (one !== other) one.link(other, co);
    for (const one of board) for (const other of board) if (one !== other) one.game.meet(other.game);
    await pass(1_000);
  }
}
/** Ann asks to sell it, and Ben says yes, if he is to. */
async function sells(least = 20, isDecided = true): Promise<string> {
  const ask = ann.sign(({ book }) => book.askToSell(ann.company(co)!, ann.me(), ann.company(co)!.owns[0], 'iron', least));
  await allMeet([ann, ben], co);
  if (isDecided) ben.sign(({ book }) => book.sayYes(ben.company(co)!, ben.me(), ben.company(co)!.asks[0]));
  await allMeet([ann, ben], co);
  return ask;
}
const entries = (one: Member): Signed[] => [...one.game.entries.values()] as Signed[];
const by = (one: Member): (string | undefined)[] => entries(one).map(({ seller }) => [ann, ben, dee].find(({ key }) => key === seller)?.name);
const homes = (one: Member) => one.as(({ homes: here }) => here.homesNow());
const looks = (one: Member): void => one.as(({ homes: here }) => { one.game.market.wantBoard(); here.tendHomes(); });

describe('a module that a company sells', () => {
  it('is on the board as soon as that is decided, by whoever asked for it, and once', async () => {
    const ask = await sells(20, false);
    await live([ann, ben], 100);
    expect(by(ann)).toEqual([]);
    ben.sign(({ book }) => book.sayYes(ben.company(co)!, ben.me(), ben.company(co)!.asks[0]));
    await live([ann, ben], 5);
    expect(by(ann)).toEqual([]);
    await live([ann, ben], 100);
    expect(by(ann)).toEqual(['Ann']);
    const { until } = ann.company(co)!.asks[0].sale!;
    expect(entries(ann)[0]).toMatchObject({
      until, name: 'Ann', home: { co, ask, module: 'Den', company: 'Acme', good: 'iron', least: 20, until, at: { place: { room: 'den' } } },
    });
    looks(dee);
    dee.game.meet(ann.game);
    await pass(500);
    expect(homes(dee)).toMatchObject([{ co, ask, module: 'Den', name: 'Ann', known: null }]);
  });

  it('is put there by any other of them whose game knows where it is, if whoever asked is away', async () => {
    await sells();
    await live([ben], 60);
    expect(by(ben)).toEqual([]); // (he has been there, but his game doesn't know where that is)
    ben.game.kept.set('ssf-station-atlas', JSON.stringify({ den: { roomId: 'den', name: 'The den', lastSeen: 1, doors: {} } }));
    await live([ben], 30);
    expect(by(ben)).toEqual([]);
    await live([ben], 32);
    expect(by(ben)).toEqual(['Ben']);
    expect(homes(ben)).toMatchObject([{ at: { place: { room: 'den', roomName: 'The den' } }, known: { company: { id: co } } }]);
    // Ann finds it there, and has nothing to add.
    await live([ann, ben], 60);
    expect([by(ann), homes(ann).length]).toEqual([['Ben'], 1]);
  });

  it('is there again as it is by the book, if what the player said of it isn\'t', async () => {
    const ask = await sells();
    looks(ann);
    await pass(500);
    const wrong = (one: Member, least: number): void => one.as(() => {
      const { until } = ann.company(co)!.asks[0].sale!;
      const terms: HomeTerms = { co, ask, module: 'Den', company: 'Acme', good: 'iron', least, until: until!, at: { region: 'x', place: { room: 'den', roomName: 'Den', station: '', stationName: '' } } };
      one.game.market.tellBoard({ home: terms as unknown as Record<string, unknown> });
    });
    wrong(ann, 7);
    await live([ann], 10);
    expect(entries(ann).map(({ rev, home }) => [rev, (home as HomeTerms).least])).toEqual([[2, 20]]);
    // What somebody else says that is wrong stands beside it, for whoever doesn't have the book.
    looks(dee);
    await pass(500);
    wrong(dee, 1);
    await live([ann], 60, [ann, dee]);
    expect(entries(ann)).toHaveLength(2);
    expect([homes(ann), homes(dee)].map((all) => all.map(({ least, known }) => [least, !!known]))).toEqual([[[20, true]], [[1, false], [20, false]]]);
  });

  it('has a place of its own beside another one of the same company', async () => {
    await sells();
    ann.enter('attic').own('attic').enter('attic');
    expect(ann.as(({ property }) => property.giveModule(co, 'Attic'))).toBe(true);
    ann.as(() => ann.game.kept.set('ssf-station-atlas', JSON.stringify({ den: { roomId: 'den', name: 'Den', lastSeen: 1, doors: {} } })));
    const attic = ann.company(co)!.owns.find(({ room }) => room === 'attic')!;
    const ask = ann.sign(({ book }) => book.askToSell(ann.company(co)!, ann.me(), attic, 'ice', 5));
    await allMeet([ann, ben], co);
    ben.sign(({ book }) => book.sayYes(ben.company(co)!, ben.me(), ben.company(co)!.asks.find(({ id }) => id === ask)!));
    await live([ann, ben], 20);
    expect(homes(ann).map(({ module }) => module).sort()).toEqual(['Attic', 'Den']);
    expect(entries(ann).map(({ rev }) => rev)).toEqual([1, 1]);
  });

  it('is off it as the bids are over', async () => {
    await sells();
    await live([ann, ben], 10);
    expect(homes(ben)).toHaveLength(1);
    await skip(7 * DAY + 1_000);
    await live([ann, ben], 100);
    expect([homes(ann), homes(ben), by(ann)]).toEqual([[], [], ['Ann']]);
  });
});

describe('somebody who finds it there', () => {
  it('sees nothing of players who are blocked', async () => {
    await sells();
    await live([ann, ben], 10);
    looks(dee);
    dee.game.meet(ann.game);
    await pass(500);
    expect(homes(dee)).toHaveLength(1);
    dee.game.kept.set('ssf-chat-blocked', JSON.stringify([ann.key]));
    expect(homes(dee)).toEqual([]);
  });

  it('has the book looked up, bids, and hears what becomes of that', async () => {
    const ask = await sells();
    await live([ann, ben], 10);
    looks(dee);
    dee.game.meet(ann.game);
    await pass(500);
    const [found] = homes(dee);
    const bid = (units: number): string | null => dee.as(({ homes: here }) => here.bidOn(found, units, 'Dee'));
    expect(bid(25)).toBe('Your game does not have its book.');
    dee.as(({ homes: here }) => here.lookUp(found));
    const watched = (): string[] => dee.as(({ books }) => books.watched().map(({ name }) => name));
    expect([dee.as(({ books }) => books.lookedFor()), watched()]).toEqual([[co], []]);
    await allMeet([ann, ben, dee], co);
    expect([dee.as(({ books }) => books.lookedFor()), watched()]).toEqual([[], ['Acme']]);
    expect(homes(dee)[0].known!.sale.bids).toEqual([]);
    expect(bid(19)).toBe('Say how many, in whole units, 20 at least and 1000 at most.');
    expect(bid(25)).toBeNull();
    await allMeet([ann, ben, dee], co);
    expect([ann, ben, dee].map((one) => homes(one)[0].known!.sale.bids.map(({ by: who, units }) => [who === dee.key, units]))).toEqual(Array(3).fill([[true, 25]]));
    expect(bid(30)).toBe('Yours is the highest bid.');
    ben.sign(({ book }) => book.bidFor(ben.company(co)!, ben.me(), 'Ben', ben.company(co)!.asks.find(({ id }) => id === ask)!, 40));
    await allMeet([ann, ben, dee], co);
    expect(homes(dee)[0].known!.sale.bids.map(({ units }) => units)).toEqual([40, 25]);
    expect(watched()).toEqual([]); // she has to do with it now
  });

  it('puts it up nowhere themselves, also if they have bid', async () => {
    const ask = await sells();
    dee.enter('den').as(({ books }) => books.lookFor(co));
    await allMeet([ann, dee], co);
    dee.sign(({ book }) => book.bidFor(dee.company(co)!, dee.me(), 'Dee', dee.company(co)!.asks.find(({ id }) => id === ask)!, 25));
    expect(dee.as(({ books }) => books.myCompanies())).toHaveLength(1);
    await live([dee], 100);
    expect(entries(dee)).toEqual([]);
  });

  it('hears of it as the bids are over', async () => {
    await sells();
    dee.as(({ books }) => books.lookFor(co));
    await allMeet([ann, dee], co);
    let told = 0;
    dee.as(({ books }) => books.onBooksChange(() => { told += 1; }));
    dee.tend();
    expect(told).toBe(0);
    await skip(7 * DAY + 1_000);
    dee.tend();
    expect(told).toBe(1);
  });

  it('has the book again after the page was loaded anew, until they no longer want it', async () => {
    await sells();
    dee.as(({ books }) => books.lookFor(co));
    await allMeet([ann, dee], co);
    await dee.reload();
    expect(dee.company(co)?.name).toBe('Acme');
    // (Also if their game had the book before that, from a room of the company's.)
    dee.as(({ books }) => books.forgetCompany(co));
    dee.enter('den');
    dee.meet(ann, 'den');
    await pass(500);
    expect(dee.company(co)?.name).toBe('Acme');
    dee.as(({ books }) => books.lookFor(co));
    await dee.reload();
    expect(dee.company(co)?.name).toBe('Acme');
    dee.as(({ books }) => books.forgetCompany(co));
    expect(dee.as(({ books }) => [books.watched(), books.lookedFor()])).toEqual([[], []]);
    await dee.reload();
    expect(dee.company(co)).toBeNull();
  });
});
