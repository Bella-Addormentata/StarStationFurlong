// companyStores.ts: crates that belong to a company, who takes how much out of them, and who carries them.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Right } from './companyBook';
import { Trader, some } from './dealTestKit';
import type { GoodKind } from './market';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { bayOf } from './racks';

const HOUR = 60 * 60_000;
let ann: Trader;
let ben: Trader;
let cid: Trader;
let co: string;
let n = 0;
beforeEach(async () => {
  beginGames();
  n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
  [ann, ben, cid] = [await Trader.make('Ann'), await Trader.make('Ben'), await Trader.make('Cid')];
  for (const one of all()) come(one, 'store');
  co = ann.as(({ books, book }) => signed(books.sign(book.found({ key: ann.key, now: Date.now() }, 'Ann', 'Acme', 'salt'))));
});
afterEach(() => {
  for (const one of all()) one.as(() => one.game.market.closeBoard());
  endGames();
});

const all = (): Trader[] => [ann, ben, cid];
const signed = (done: { id: string } | { error: string }): string => {
  if ('error' in done) throw new Error(done.error);
  return done.id;
};
/** They come to this room, where the others can see that they were there, and read the books that lie in it. */
function come(one: Trader, room: string): Trader {
  one.enter(room);
  const doc = one.rooms.get(room)!;
  doc.getMap('players').set(one.name, { name: one.name, keyB64: one.key });
  one.as(({ books }) => books.bindCompanyRoom(doc, room));
  return one;
}
/** Everybody in the room hears of all that the others know. */
async function round(room = 'store'): Promise<void> {
  for (let i = 0; i < 2; i++) {
    for (const one of all()) for (const other of all()) if (one !== other) one.meet(other, room);
    await pass(100);
  }
}
/** Ann lets them do that. */
async function lets(who: Trader, may: readonly Right[], day?: number): Promise<void> {
  ann.as(({ books, book }) => signed(books.sign(book.letDo(books.companyBook(co)!, { key: ann.key, now: Date.now() }, who.key, who.name, may, day))));
  await round();
}
const give = (one: Trader, crate: string, to = co) => one.as(({ cratesHere }) => cratesHere.giveToCompany(crate, to));
/** A crate that is the company's, with this in it. */
async function companys(holds: Partial<Record<GoodKind, number>>, bay?: string): Promise<string> {
  const id = ann.crate(holds, [], bay);
  expect(await give(ann, id)).toBe(true);
  await round();
  return id;
}
/** At a crate: what they put in since they came to it stays theirs to take out. */
const goTo = (one: Trader, id: string) => {
  const at = { left: () => Infinity, editsRoom: () => false, back: one.code.ore.noOre() };
  const move = (way: 'in' | 'out', kind: 'iron' | 'copper' | 'ice', most = Infinity) => one.as(({ cratesHere }) => cratesHere.moveCargo(id, way, kind, most, at));
  return { put: (kind: 'iron' | 'copper' | 'ice', most?: number) => move('in', kind, most), take: (kind: 'iron' | 'copper' | 'ice', most?: number) => move('out', kind, most) };
};
const crateAt = (one: Trader, id: string) => one.as(({ cratesDoc }) => cratesDoc.crateOf(id)!);
const left = (one: Trader, id: string): number => one.as(({ stores }) => stores.allowanceOf(crateAt(one, id)).left);

describe('making a crate the company\'s', () => {
  it('is for whose it is, if they are in the company, and for good', async () => {
    const id = ann.crate({ iron: 5 }, [{ key: 'some-friend', name: 'Dan' }]);
    await round();
    expect(await give(ben, id)).toBe(false); // it is Ann's
    const own = ben.crate({ ice: 3 });
    expect(await give(ben, own)).toBe(false); // Ben is not in it
    expect(await give(ann, id, 'some-other')).toBe(false);
    expect(ann.as(({ stores }) => stores.companiesToGive().map(({ name }) => name))).toEqual(['Acme']);
    expect(await give(ann, id)).toBe(true);
    expect(crateAt(ann, id)).toMatchObject({ label: { by: { key: co, name: 'Acme' }, opens: [], co: true }, ore: { iron: 5 }, stands: true });
    expect([ann.as(({ cratesHere }) => cratesHere.isMine(crateAt(ann, id))), await give(ann, id)]).toEqual([false, false]);
    // Nor can she say who opens it, or send it anywhere.
    ann.as(({ cratesHere }) => {
      cratesHere.letOpen(id, 'all');
      cratesHere.sendTo(id, { station: 'moon', room: 'moon-dock', name: 'Moon' });
    });
    expect(crateAt(ann, id).label).toEqual({ by: { key: co, name: 'Acme' }, at: expect.any(Number), opens: [], co: true });
  });

  it('is not for who has nothing to do with the company any more', async () => {
    const id = ann.crate({ iron: 5 });
    ann.as(({ books, book }) => {
      const [company, me] = [() => books.companyBook(co)!, () => ({ key: ann.key, now: Date.now() })];
      signed(books.sign(book.askToFire(company(), me(), ann.key)));
      signed(books.sign(book.giveShares(company(), me(), ben.key, 'Ben', 100, 0)));
    });
    // Her game still keeps its book, for the others to hear of that.
    expect(ann.as(({ books, stores }) => [books.myCompanies().length, stores.companiesToGive().length])).toEqual([1, 0]);
    expect(await give(ann, id)).toBe(false);
  });

  it('is not for gas cans, nor for one that was put away', async () => {
    expect(await give(ann, ann.can({ H2: 5 } as never))).toBe(false);
    const id = ann.crate({ iron: 5 });
    ann.as(({ furnitureDoc }) => furnitureDoc.deleteFurnitureItem(id));
    expect(await give(ann, id)).toBe(false);
  });

  it('calls off where it was sent', async () => {
    const id = ann.crate({ iron: 5 });
    ann.as(({ cratesHere }) => cratesHere.sendTo(id, { station: 'moon', room: 'moon-dock', name: 'Moon' }));
    expect(crateAt(ann, id).label.to).toBeDefined();
    expect(await give(ann, id)).toBe(true);
    expect(crateAt(ann, id).label.to).toBeUndefined();
    await pass(10);
    expect(ann.as(({ orePack }) => orePack.waysOver().size)).toBe(1);
  });

  it('stays so where the room loses its records', async () => {
    ann.carry({ iron: 9 });
    const id = ann.crate({});
    await goTo(ann, id).put('iron');
    await give(ann, id);
    ann.rooms.delete('store');
    come(ann, 'store');
    ann.tend();
    expect(crateAt(ann, id)).toMatchObject({ label: { by: { key: co }, co: true }, ore: { iron: 9 }, stands: false });
    // A manager puts it out again; nobody else does.
    ann.meet(ben);
    await pass(100);
    const may = (one: Trader) => one.as(({ cratesHere }) => cratesHere.mayPutOut(crateAt(one, id), false));
    expect([may(ann), may(ben)]).toEqual([true, false]);
  });
});

describe('taking something out', () => {
  it('is for managers, without end, and for others up to so much a day, out of all of its crates', async () => {
    const [one, two] = [await companys({ iron: 30, copper: 20 }), await companys({ ice: 50 })];
    expect([left(ann, one), left(ben, one)]).toEqual([Infinity, 0]);
    expect(await goTo(ben, one).take('iron')).toBe(0);
    await lets(ben, ['stores'], 12);
    await lets(cid, ['build', 'fly']);
    expect([left(ben, one), left(cid, one)]).toEqual([12, 0]);
    expect(await goTo(ben, one).take('iron', 5)).toBe(5);
    expect(await goTo(ben, one).take('copper')).toBe(7);
    expect([await goTo(ben, one).take('iron'), await goTo(ben, two).take('ice'), await goTo(cid, two).take('ice')]).toEqual([0, 0, 0]);
    expect([ben.pack(), left(ben, two)]).toEqual([{ iron: 5, copper: 7 }, 0]);
    // Nor in another room.
    for (const who of [ann, ben]) come(who, 'attic');
    const three = ann.crate({ ice: 9 });
    await give(ann, three);
    await round('attic');
    expect(await goTo(ben, three).take('ice')).toBe(0);
    expect(await goTo(ann, three).take('ice')).toBe(9);
    // What they took counts for a day, by the hour.
    await skip(23 * HOUR - 1);
    expect(left(ben, three)).toBe(0);
    await skip(HOUR + 1);
    expect(left(ben, three)).toBe(12);
  });

  it('counts for each hour that it was in', async () => {
    const id = await companys({ iron: 50 });
    await lets(ben, ['stores'], 10);
    expect(await goTo(ben, id).take('iron', 4)).toBe(4);
    expect(await goTo(ben, id).take('iron', 2)).toBe(2);
    expect(JSON.parse(ben.game.kept.get('ssf-company-took')!)).toHaveLength(1);
    await skip(5 * HOUR);
    expect(await goTo(ben, id).take('iron')).toBe(4);
    await skip(19 * HOUR);
    expect(left(ben, id)).toBe(6);
    await lets(ben, ['stores'], 3);
    expect(left(ben, id)).toBe(0); // the four from before are more than that
    await skip(5 * HOUR);
    expect(left(ben, id)).toBe(3);
  });

  it('leaves everybody what they just put in, on top of that', async () => {
    const id = await companys({ iron: 10 });
    await lets(ben, ['stores'], 3);
    for (const who of [ben, cid]) who.carry({ iron: 5, ice: 2 });
    const [bens, cids] = [goTo(ben, id), goTo(cid, id)];
    expect([await bens.put('iron'), await cids.put('iron', 4)]).toEqual([5, 4]);
    expect(await cids.take('iron')).toBe(4); // back, and no more
    await round();
    expect(await bens.take('iron', 2)).toBe(2);
    expect(left(ben, id)).toBe(3);
    expect(await bens.take('iron')).toBe(6); // three that he put in, and three of the company's
    expect([left(ben, id), await bens.take('iron')]).toEqual([0, 0]);
    // Somebody who comes back to it has put in nothing yet.
    expect([await goTo(cid, id).put('ice'), await goTo(cid, id).take('ice')]).toEqual([2, 0]);
  });

  it('ends as soon as the game hears that they may not any more', async () => {
    const id = await companys({ iron: 40 });
    await lets(ben, ['stores'], 30);
    expect(await goTo(ben, id).take('iron', 10)).toBe(10);
    await lets(ben, ['build']);
    expect([left(ben, id), await goTo(ben, id).take('iron')]).toEqual([0, 0]);
    // The founder, once the shares have sent them off.
    ann.as(({ books, book }) => signed(books.sign(book.askToFire(books.companyBook(co)!, { key: ann.key, now: Date.now() }, ann.key))));
    expect([left(ann, id), await goTo(ann, id).take('iron')]).toEqual([0, 0]);
  });

  it('is nobody\'s where the game doesn\'t know its book, or it is no crate', async () => {
    const id = await companys({ iron: 10 });
    const crate = crateAt(ann, id);
    const allowed = (over: object) => ann.as(({ stores }) => stores.allowanceOf({ ...crate, ...over }).left);
    const { co: _, ...plain } = crate.label;
    expect([allowed({}), allowed({ label: { ...crate.label, by: { key: 'other', name: 'Acme' } } }), allowed({ label: plain }), allowed({ id: 'can-1' })]).toEqual([Infinity, 0, 0, 0]);
  });

  it('copes with whatever is written on the computer', async () => {
    const id = await companys({ iron: 10 });
    await lets(ben, ['stores'], 5);
    const hour = Math.floor(ben.as(() => Date.now()) / HOUR);
    for (const text of ['nonsense', '{}', '[1,["x"],["y",1.5,2]]', JSON.stringify([[co, hour, '5'], [co, hour, 2.5], [co, `${hour}`, 5]]), JSON.stringify([[co, hour - 24, 5], ['other', hour, 5]])]) {
      ben.game.kept.set('ssf-company-took', text);
      expect(left(ben, id), text).toBe(5);
    }
    expect(await goTo(ben, id).take('iron', 2)).toBe(2);
    expect(JSON.parse(ben.game.kept.get('ssf-company-took')!)).toEqual([['other', hour, 5], [co, hour, 2]]);
  });
});

describe('the crate itself', () => {
  it('is carried by who manages the company, and stays the company\'s', async () => {
    const id = await companys({ iron: 10 });
    await lets(ben, ['build', 'stores'], 50);
    expect(await ben.lift(id)).toBe('shut');
    expect(await ann.lift(id)).toBeNull();
    come(ann, 'attic');
    const put = await ann.setDown();
    expect([put.got, put.came]).toEqual([{}, false]);
    come(ben, 'attic');
    ann.meet(ben);
    await pass(100);
    expect(crateAt(ben, put.id)).toMatchObject({ label: { by: { key: co }, co: true }, ore: { iron: 10 } });
    const here = (one: Trader): number => one.as(({ stores }) => stores.storesHere(co).length);
    expect(here(ben)).toBe(1);
    ann.enter('store');
    expect(here(ann)).toBe(0); // it was taken along
    expect(await goTo(ben, put.id).take('iron')).toBe(10);
  });

  it('is taken away empty by a manager, and by who may edit the room', async () => {
    const [id, full] = [await companys({}), await companys({ iron: 1 })];
    const may = (one: Trader, crate: string, edits = false) => one.as(({ cratesHere }) => cratesHere.mayTakeAway(crateAt(one, crate), edits));
    expect([may(ann, id), may(ben, id), may(ben, id, true), may(ann, full)]).toEqual([true, false, true, false]);
  });

  it('goes into a rack by a manager, though the room gets a share there', async () => {
    const id = await companys({ iron: 20 });
    await lets(ben, ['stores'], 5);
    ann.as(({ furnitureDoc, warehouseDoc }) => {
      furnitureDoc.writeFurnitureItem({ id: 'rack', kind: 'cargo-rack', pos: { x: 8, z: 8 }, rot: 0, movable: true });
      warehouseDoc.noteShare(10);
    });
    await ann.lift(id);
    const around = { editsRoom: () => false, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
    const why = (one: Trader): string | null => one.as(({ arms }) => arms.whyNotDown(around, { kind: 'cargo-crate', id, room: 'store', crate: { label: crateAt(one, id).label, ore: one.code.ore.noOre() } }, 'rack'));
    await round();
    expect(why(ben)).toBe('share');
    expect(why(ann)).toBeNull();
    const down = await ann.as(({ arms }) => arms.setDown(() => ({ x: 8, z: 8, bay: bayOf('rack', 0) }), around));
    expect(down).toMatchObject({ what: { id } });
    const rack = (down as { id: string }).id;
    expect(ann.inCrate(rack)).toEqual({ iron: 18 });
    // The room's share is not the company's, so it isn't in what is written down for that.
    await round();
    await pass(1000);
    ben.carry({ ice: 20 });
    await goTo(ben, rack).put('ice');
    expect(ben.as(({ stores }) => stores.storesLog(co)).slice(0, 2).map(({ did, what }) => [did, some(what)])).toEqual([['in', { ice: 18 }], ['put', { iron: 18 }]]);
  });
});

describe('what is written down of it', () => {
  it('says who put in and took out what, the newest first', async () => {
    const id = await companys({ iron: 40 });
    await lets(ben, ['stores'], 30);
    cid.carry({ ice: 5 });
    await goTo(cid, id).put('ice');
    await pass(1000);
    await goTo(ben, id).take('iron', 10);
    await goTo(ben, id).take('iron', 3);
    await round();
    await pass(1000);
    await ann.lift(id);
    await pass(1000);
    await ann.setDown();
    const plain = ann.crate({ iron: 1 });
    await goTo(ann, plain).take('iron');
    await round();
    const log = ben.as(({ stores }) => stores.storesLog(co)).map(({ by, did, crate, what }) => [all().find(({ key }) => key === by.key)?.name, did, crate === id, some(what)]);
    expect(log).toEqual([['Ann', 'put', true, { iron: 27, ice: 5 }], ['Ann', 'took', true, { iron: 27, ice: 5 }], ['Ben', 'out', true, { iron: 13 }], ['Cid', 'in', true, { ice: 5 }]]);
    expect(ben.as(({ stores }) => [stores.storesHere(co).map((crate) => crate.id), stores.storesHere('other'), stores.storesLog('other'), stores.storesLog(ann.key)])).toEqual([[id], [], [], []]);
  });

  it('is on the panel of that crate, where its owner gives it away in two steps', async () => {
    const [id, other] = [ann.crate({ iron: 40 }), await companys({ ice: 5 })];
    const panel = ann.as(({ storesUI }) => storesUI.storesAt(id));
    const state = () => ann.as(() => panel.state(crateAt(ann, id), performance.now()));
    expect(state()).toMatchObject({ companies: [{ id: co, name: 'Acme' }], sure: '', log: [] });
    const press = (what: string) => ann.as(() => panel.press(what));
    await press(`company:sure:${co}`); // it asks first
    await press(`company:ask:${co}`);
    expect([state().sure, crateAt(ann, id).label.co]).toEqual([co, undefined]);
    await press('amount:10');
    expect(state().sure).toBe('');
    await press(`company:sure:${co}`);
    await press(`company:ask:${co}`);
    await press('company:');
    expect([state().sure, crateAt(ann, id).label.co]).toEqual(['', undefined]);
    await press(`company:ask:${co}`);
    await press(`company:sure:${co}`);
    expect([crateAt(ann, id).label.co, panel.refused(), state().companies]).toEqual([true, '', []]);
    await goTo(ann, other).take('ice');
    await goTo(ann, id).take('iron', 5);
    await pass(1000);
    expect(state()).toMatchObject({ companies: [], sure: '', log: [{ did: 'out', crate: id, what: { iron: 5 } }] });
    // Somebody was faster, or it is another player's by now.
    await press(`company:ask:${co}`);
    await press(`company:sure:${co}`);
    expect(panel.refused()).toMatch(/not yours to give/);
    ann.as(() => panel.leave());
  });
});
