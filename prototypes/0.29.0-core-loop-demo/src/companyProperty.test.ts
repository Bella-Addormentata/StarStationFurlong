// companyProperty.ts: a module that is given to a company, sold to whoever bids most for it, and paid for with crates;
// and what is left as the company is closed. Each player has a game of their own.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { Company, Line, Me, Written } from './companyBook';
import { Trader } from './dealTestKit';
import type { GoodKind } from './market';
import { beginGames, chanceIs, endGames, newDoc, pass, skip } from './marketTestKit';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
let ann: Trader;
let ben: Trader;
let cid: Trader;
let dee: Trader;
let co: string;
const all = (): Trader[] => [ann, ben, cid, dee];
/** Ann, Ben and Cid have 40, 30 and 30 shares; Dee has none. The hall is Ann's, and all of them are in it. */
beforeEach(async () => {
  beginGames();
  let n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  [ann, ben, cid, dee] = [await Trader.make('Ann'), await Trader.make('Ben'), await Trader.make('Cid'), await Trader.make('Dee')];
  for (const one of all()) come(one, 'hall');
  own(ann, 'hall');
  co = sign(ann, ({ book }, me) => book.found(me, 'Ann', 'Acme', 'salt'));
  for (const one of [ben, cid]) sign(ann, ({ book }, me) => book.giveShares(books(ann), me, one.key, one.name, 30, 0));
  await round();
});
afterEach(() => {
  for (const one of all()) one.as(() => one.game.market.closeBoard());
  endGames();
});

const idOf = (one: Trader): string => one.as(({ identity }) => identity.getPlayerId());
function come(one: Trader, room: string): void {
  one.enter(room);
  const doc = one.rooms.get(room)!;
  doc.getMap('players').set(idOf(one), { name: one.name, keyB64: one.key });
  one.as((code) => code.books.bindCompanyRoom(doc, room));
}
const own = (one: Trader, room: string): void => {
  const doc = one.rooms.get(room)!;
  doc.getMap('roomInfo').set('owner', idOf(one));
  one.as(({ deeds }) => deeds.beginDeed(doc, room));
};
const sign = <L extends Line>(one: Trader, write: (code: Trader['code'], me: Me) => Written<L>): string => {
  const done = one.as((code) => code.books.sign(write(code, { key: one.key, now: Date.now() })));
  if ('error' in done) throw new Error(done.error);
  return done.id;
};
const books = (one: Trader): Company => one.as((code) => code.books.companyBook(co)!);
/** Everybody hears of all that the others know. */
async function round(room = 'hall'): Promise<void> {
  for (let i = 0; i < 2; i++) {
    for (const one of all()) for (const other of all()) if (one !== other) one.meet(other, room);
    await pass(100);
  }
  for (const one of all()) one.as((code) => code.books.tendCompanies());
}
const wait = async (ms: number): Promise<void> => {
  await skip(ms);
  await round();
};

const deed = (one: Trader, room = 'hall') => one.as(({ deeds }) => deeds.deedIn(one.rooms.get(room)!, room));
const nameOf = (key: string | null | undefined): string | undefined => all().find((one) => one.key === key)?.name;
/** Whose it is for each of them: a player's, or kept by them for the company. */
const whose = (room = 'hall'): string[] => all().map((one) => {
  const is = deed(one, room);
  return is?.co ? `Acme, ${nameOf(is.owner)}` : `${nameOf(is?.owner)}`;
});
const give = (one: Trader, to = co): boolean => one.as(({ property }) => property.giveModule(to, 'Hall'));
const toTake = (one: Trader) => one.as(({ property }) => property.toTakeHere());
const take = (one: Trader): Promise<string | null> => {
  const what = toTake(one);
  return what ? one.as(({ property }) => property.takeModule(what)) : Promise.resolve('nothing to take');
};
const may = (one: Trader): boolean => one.as((code) => code.books.letHere('build'));
/** Ann and Ben say yes to selling it. */
async function sells(good: GoodKind = 'iron', least = 20): Promise<string> {
  const ask = sign(ann, ({ book }, me) => book.askToSell(books(ann), me, books(ann).owns[0], good, least));
  await round();
  sign(ben, ({ book }, me) => book.sayYes(books(ben), me, books(ben).asks.find(({ id }) => id === ask)!));
  await round();
  return ask;
}
const bid = (one: Trader, ask: string, units: number): string => sign(one, ({ book }, me) => book.bidFor(books(one), me, one.name, books(one).asks.find(({ id }) => id === ask)!, units));

describe('a module that is given to a company', () => {
  it('is its own for everybody, and its managers may do there what they do elsewhere', async () => {
    expect(give(ben)).toBe(false); // it is Ann's
    expect(give(ann, 'no-company')).toBe(false);
    expect(give(ann)).toBe(true);
    expect(give(ann)).toBe(false); // once
    await round();
    expect(whose()).toEqual(['Acme, Ann', 'Acme, Ann', 'Acme, Ann', 'Acme, Ann']);
    expect(all().map((one) => one.as((code) => [code.books.companyHere()?.name, code.books.isOwnHere(), code.books.isCompanys('hall')]))).toEqual(Array(4).fill(['Acme', true, true]));
    expect(books(dee).owns).toEqual([{ room: 'hall', name: 'Hall', by: ann.key, at: expect.any(Number), deed: deed(dee)!.co!.by }]);
    expect(ann.as((code) => code.books.lentTo('hall')?.name)).toBe('Acme');
    sign(ann, ({ book }, me) => book.letDo(books(ann), me, dee.key, 'Dee', ['build']));
    await round();
    expect([may(ben), may(dee)]).toEqual([false, true]);
  });

  it('is no longer lent to another one', async () => {
    const other = sign(ann, ({ book }, me) => book.found(me, 'Ann', 'Better', 'salt'));
    sign(ann, ({ book, books: b }, me) => book.lend(b.companyBook(other)!, me, 'hall', 'Hall', deed(ann)!.head, true));
    expect(ann.as((code) => code.books.companyHere()?.name)).toBe('Better');
    expect(give(ann)).toBe(true);
    expect(ann.as((code) => code.books.companyBook(other)!.lent.map(({ on }) => on))).toEqual([false]);
    expect(ann.as((code) => code.books.companyHere()?.name)).toBe('Acme');
  });

  it('is kept by another manager once who brought it is none any more', async () => {
    give(ann);
    sign(ann, ({ book }, me) => book.askToHire(books(ann), me, cid.key, 'Cid'));
    await round();
    sign(ben, ({ book }, me) => book.askToHire(books(ben), me, cid.key, 'Cid'));
    await wait(DAY + 1);
    expect(whose()[1]).toBe('Acme, Ann');
    sign(ben, ({ book }, me) => book.askToFire(books(ben), me, ann.key));
    await round();
    sign(cid, ({ book }, me) => book.askToFire(books(cid), me, ann.key));
    await round();
    expect(whose()).toEqual(Array(4).fill('Acme, Cid'));
    expect([may(ann), may(cid)]).toEqual([false, true]);
    // His game puts the plain line right.
    const doc = cid.rooms.get('hall')!;
    cid.as(({ deeds }) => deeds.deedToMend(doc, 'hall')!());
    expect(doc.getMap('roomInfo').get('owner')).toBe(idOf(cid));
  });

  it('is not taken from somebody who has nothing to do with the company', async () => {
    sign(ann, ({ book }, me) => book.lend(books(ann), me, 'hall', 'Hall', deed(ann)!.head, true));
    await round(); // so Dee knows it
    ann.as(({ deeds }) => deeds.giveDeed(ann.rooms.get('hall')!, 'hall', dee.key));
    await round();
    expect([whose()[3], books(dee).name, give(dee)]).toEqual(['Dee', 'Acme', false]);
    sign(ann, ({ book }, me) => book.askToHire(books(ann), me, dee.key, 'Dee'));
    await round();
    sign(ben, ({ book }, me) => book.askToHire(books(ben), me, dee.key, 'Dee'));
    await round();
    expect(give(dee)).toBe(false); // not a manager yet
    await wait(DAY + 1);
    expect([give(dee), whose()[3], books(dee).owns.map(({ by }) => by)]).toEqual([true, 'Acme, Dee', [dee.key]]);
  });

  it('is not theirs to give who are not in the room with it', () => {
    come(ann, 'elsewhere');
    expect(give(ann)).toBe(false);
  });
});

describe('a module that is sold', () => {
  it('goes to whoever bid most, for what is in their crates there', async () => {
    give(ann);
    const ask = await sells('iron', 60);
    bid(dee, ask, 70);
    await round();
    bid(cid, ask, 80);
    await round();
    bid(dee, ask, 90);
    await round();
    expect(all().map(toTake)).toEqual([null, null, null, null]);
    await wait(8 * DAY + HOUR);
    expect([ann, ben, cid].map(toTake)).toEqual([null, null, null]);
    expect(toTake(dee)).toMatchObject({ ask, price: { good: 'iron', units: 90, until: books(dee).asks[0].sale!.until! + 3 * DAY } });
    expect(await take(dee)).toBe('There is not enough in your crates here.');
    // As few crates as hold enough, with nothing else in them, and of those the smallest that will do.
    const [, last, , , full] = [dee.crate({ iron: 39 }), dee.crate({ iron: 40 }), dee.crate({ iron: 45 }), dee.crate({ iron: 50, ice: 1 }), dee.crate({ iron: 50 })];
    dee.crate({});
    ann.crate({ iron: 50 });
    await round();
    expect(dee.as(({ property }) => property.toPayWith({ good: 'iron', units: 90 }))).toEqual({ units: 90, crates: 2 });
    expect(dee.as(({ property }) => property.toPayWith({ good: 'iron', units: 91 }))).toEqual({ units: 95, crates: 2 });
    expect(dee.as(({ property }) => property.toPayWith({ good: 'iron', units: 500 }))).toEqual({ units: 174, crates: 4 });
    expect(await take(dee)).toBeNull();
    expect(whose()[3]).toBe('Dee');
    await round();
    expect(whose()).toEqual(Array(4).fill('Dee'));
    expect(ann.rooms.get('hall')!.getMap('roomInfo').get('owner')).toBe(idOf(dee));
    expect(all().map((one) => one.as((code) => code.books.companyHere()))).toEqual(Array(4).fill(null));
    expect(ann.as(({ stores }) => stores.storesHere(co).map(({ id }) => id)).sort()).toEqual([full, last].sort());
    expect(books(ben).owns[0].gone).toEqual({ to: dee.key, at: expect.any(Number) });
    expect(toTake(dee)).toBeNull();
    // She can lend it, or give it to a friend.
    expect(dee.as(({ deeds }) => deeds.giveDeed(dee.rooms.get('hall')!, 'hall', ben.key))).toBe(true);
    await round();
    expect(whose()).toEqual(Array(4).fill('Ben'));
  });

  it('is the next one\'s to take, once the first let their time go by', async () => {
    give(ann);
    const ask = await sells();
    bid(dee, ask, 40);
    await round();
    bid(cid, ask, 41);
    await wait(8 * DAY + HOUR);
    for (const one of [dee, cid]) one.crate({ iron: 50 });
    expect(await take(dee)).toBe('nothing to take');
    const his = toTake(cid)!;
    await wait(2 * DAY);
    expect(await cid.as(({ property }) => property.takeModule(his))).toBe('It is not yours to take any more.');
    expect(cid.as(({ stores }) => stores.storesHere(co))).toEqual([]); // and he paid nothing
    expect(await take(dee)).toBeNull();
    await round();
    expect(whose()).toEqual(Array(4).fill('Dee'));
  });

  it('has the page painted anew as the bids end, and as somebody\'s turn begins and ends', async () => {
    give(ann);
    const ask = await sells();
    bid(dee, ask, 40);
    await round();
    const paint = vi.fn();
    cid.as((code) => code.books.onBooksChange(paint));
    const painted = async (ms: number): Promise<number> => {
      paint.mockClear();
      await skip(ms);
      cid.as((code) => code.books.tendCompanies());
      return paint.mock.calls.length;
    };
    expect([await painted(6 * DAY), await painted(DAY), await painted(DAY), await painted(DAY), await painted(DAY)]).toEqual([0, 1, 1, 0, 1]);
  });

  it('is told to those who have to do with it, each once', async () => {
    give(ann);
    await round();
    for (const one of all()) one.as((code) => code.books.newsToTell());
    const news = (one: Trader): string[] => one.as((code) => code.books.newsToTell().map(({ text }) => text));
    const ask = await sells('beam');
    expect(news(cid)).toEqual([expect.stringMatching(/^🚀 Acme sells Hall\. Everybody can bid until /)]);
    bid(dee, ask, 21);
    await round();
    bid(cid, ask, 22);
    await round();
    expect([news(dee), news(cid)]).toEqual([[expect.stringMatching(/^🚀 Somebody bids more than you for Hall: 22 steel beams\. You can bid until /)], []]);
    expect(news(ben)).toEqual([expect.stringMatching(/^🚀 Acme sells Hall\./)]);
    await wait(8 * DAY + HOUR);
    expect([news(cid), news(cid), news(dee)]).toEqual([[expect.stringMatching(/^🚀 Hall goes to you for 22 steel beams\. Bring them there in crates and take it over by /)], [], []]);
    expect(news(ann)).toEqual([]); // the bids are over: that is no news any more
    cid.crate({ beam: 22 });
    expect(await take(cid)).toBeNull();
    await round();
    expect([news(ben), news(cid)]).toEqual([expect.arrayContaining(['🚀 Hall is sold to Cid, and is no longer a module of Acme.']), []]);
  });

  it('is still Dee\'s for somebody who comes there later and never heard of the company', async () => {
    give(ann);
    const ask = await sells();
    bid(dee, ask, 40);
    await wait(8 * DAY + HOUR);
    dee.crate({ iron: 40 });
    await take(dee);
    await wait(60 * DAY);
    const eve = await Trader.make('Eve');
    come(eve, 'hall');
    dee.meet(eve, 'hall');
    await pass(200);
    expect(nameOf(deed(eve)?.owner)).toBe('Dee');
    eve.as(() => eve.game.market.closeBoard());
  });

  it('stays with the company where the room is another one by then', async () => {
    give(ann);
    const ask = await sells();
    bid(dee, ask, 40);
    await wait(8 * DAY + HOUR);
    dee.crate({ iron: 40 });
    const what = toTake(dee)!;
    // Another tab of hers is at the pack, and she goes out and comes in again meanwhile.
    let go = (): void => {};
    const free = new Promise<void>((done) => { go = done; });
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { await free; return dee.as(run); } } });
    const early = dee.as(({ property }) => property.takeModule(what));
    const again = newDoc();
    Y.applyUpdate(again, Y.encodeStateAsUpdate(dee.rooms.get('hall')!));
    dee.rooms.set('hall', again);
    come(dee, 'hall');
    go();
    expect(await early).toMatch(/^Not everything in this room has loaded yet/);
    vi.stubGlobal('navigator', undefined);
    expect([whose()[3], dee.as(({ stores }) => stores.storesHere(co))]).toEqual(['Acme, Ann', []]);
    come(dee, 'elsewhere');
    expect(toTake(dee)).toBeNull();
    expect(await dee.as(({ property }) => property.takeModule(what))).not.toBeNull();
    come(dee, 'hall');
    expect(await dee.as(({ property }) => property.takeModule(what))).toBeNull();
  });

  it('is taken in that one, and in no other one of the company\'s', async () => {
    give(ann);
    for (const one of all()) come(one, 'den');
    own(ann, 'den');
    ann.as(({ property }) => property.giveModule(co, 'Den'));
    await round('den');
    const ask = sign(ann, ({ book }, me) => book.askToSell(books(ann), me, books(ann).owns.find(({ name }) => name === 'Den')!, 'iron', 20));
    await round('den');
    sign(ben, ({ book }, me) => book.sayYes(books(ben), me, books(ben).asks[0]));
    await round('den');
    bid(dee, ask, 40);
    await skip(8 * DAY + HOUR);
    await round('den');
    expect(toTake(dee)?.ask).toBe(ask);
    come(dee, 'hall');
    await round();
    expect([whose()[3], toTake(dee)]).toEqual(['Acme, Ann', null]);
  });

  it('is not taken by the next one who heard that somebody has it, but not yet in the room', async () => {
    give(ann);
    const ask = await sells();
    bid(cid, ask, 30);
    await round();
    bid(dee, ask, 40);
    await wait(8 * DAY + HOUR);
    dee.crate({ iron: 40 });
    expect(await take(dee)).toBeNull();
    const [id, line] = [...dee.rooms.get('hall')!.getMap<Line>('company').entries()].find(([, { k }]) => k === 'took')!;
    cid.rooms.get('hall')!.getMap('company').set(id, line);
    await skip(2 * DAY);
    await pass(100);
    cid.as(({ books: b }) => b.tendCompanies());
    expect([whose()[2], books(cid).asks[0].sale!.taken!.by === dee.key, toTake(cid)]).toEqual(['Acme, Ann', true, null]);
  });
});

describe('a company that is closed', () => {
  it('leaves its modules to whom the shares named, without pay', async () => {
    give(ann);
    sign(ann, ({ book }, me) => book.askToClose(books(ann), me, dee.key, 'Dee'));
    await round();
    for (const one of [ben, cid]) {
      sign(one, ({ book }, me) => book.askToClose(books(one), me, dee.key, 'Dee'));
      await round();
    }
    expect(toTake(dee)).toBeNull();
    expect(ben.as((code) => code.books.newsToTell().map(({ text }) => text))).toContainEqual(expect.stringMatching(/^🚀 The shares of Acme close it on .*\. Dee has what is left of it then\.$/));
    // Not even with a line of the deed that says it was signed by then.
    const { id, at } = books(dee).closes!;
    expect(dee.as(({ deeds }) => deeds.takeFromCompany(dee.rooms.get('hall')!, 'hall', id, at))).toBe(false);
    await wait(7 * DAY + 1);
    expect(whose()).toEqual(Array(4).fill('Acme, Dee'));
    expect([may(ann), may(dee)]).toEqual([false, true]);
    expect(give(ann)).toBe(false);
    expect(toTake(dee)).toEqual({ company: expect.anything(), ask: books(dee).closes!.id, deed: deed(dee)!.co!.by });
    expect(toTake(ann)).toBeNull();
    expect(await take(dee)).toBeNull();
    await round();
    expect(whose()).toEqual(Array(4).fill('Dee'));
    expect(books(ann).owns[0].gone!.to).toBe(dee.key);
  });
});

describe('paying', () => {
  it('is nothing where the module is not theirs to take, or the room is still on its way', async () => {
    const id = dee.crate({ iron: 50 });
    const get = vi.fn(() => false);
    await round();
    const pay = (): Promise<string | null> => dee.as(({ cratesHere }) => cratesHere.payCompany(co, 'iron', 50, get));
    expect(await pay()).toBe('It is not yours to take any more.');
    dee.code.croupier.setRoomStateArrivedCheck(() => false);
    expect(await pay()).toMatch(/^Not everything in this room has loaded yet/);
    dee.code.croupier.setRoomStateArrivedCheck(() => true);
    expect(get).toHaveBeenCalledTimes(1);
    expect(dee.as(({ cratesDoc }) => cratesDoc.crateOf(id)!.label.co)).toBeUndefined();
  });
});
