// companyBooks.ts: how the books of companies get from one game to the next, and which company a room is lent to.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { Line } from './companyBook';
import { Member, allMeet, decided, readCode, toChia } from './companyTestKit';
import { beginGames, chanceIs, endGames, newDoc, pass, skip } from './marketTestKit';
import { deedLineId, nextDeedLine, signDeedLine } from './roomDeed';
import { SharesChain } from './sharesTestKit';

const DAY = 24 * 60 * 60_000;
let n = 0;
beforeAll(readCode, 60_000);
beforeEach(() => {
  beginGames();
  n = 0;
  chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
});
afterEach(endGames);

const lines = (member: Member, room: string): Line[] => [...member.rooms.get(room)!.getMap<Line>('company').values()];
/** Everything has been looked at. */
const settle = (): Promise<void> => pass(100);

describe('the book of a company', () => {
  it('is kept on the computers of those who are in it, and is there after a reload', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.give(co, ben, 10);
    await allMeet([ann, ben], co);
    expect(ben.company(co)).toBeNull(); // Ben's game knows of no such company, so it doesn't have its record open
    ann.own('hall').enter('hall').lend(co, 'hall');
    ben.enter('hall');
    ann.meet(ben, 'hall');
    await settle();
    expect(ben.company(co)?.shares.get(ben.key)).toBe(10);
    for (const one of [ann, ben]) {
      await one.reload();
      expect(one.company(co)?.shares.get(ben.key), one.name).toBe(10);
    }
    // From here on they need no room for it.
    ann.let(co, ben, 'fly');
    await allMeet([ann, ben], co);
    expect(ben.company(co)?.may.get(ben.key)?.rights).toEqual(['fly']);
  });

  it('is not kept by somebody who only came by', async () => {
    const [ann, cid] = [await Member.make('Ann'), await Member.make('Cid')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall').lend(co, 'hall');
    cid.enter('hall');
    ann.meet(cid, 'hall');
    await settle();
    expect([cid.company(co)?.name, cid.here(), cid.may()]).toEqual(['Acme', 'Acme', '']);
    expect(cid.as(({ books }) => books.myCompanies())).toEqual([]);
    expect(cid.game.kept.get('ssf-company-books') ?? '[]').toBe('[]');
    cid.tend();
    expect(cid.records.size).toBe(0);
  });

  it('stays the same whatever somebody without a word in it writes into the room', async () => {
    const [ann, eve] = [await Member.make('Ann'), await Member.make('Eve')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall').lend(co, 'hall');
    const room = ann.rooms.get('hall')!.getMap<unknown>('company');
    const good = [...room.keys()].sort();
    expect(good.length).toBe(2);
    const made = ann.company(co)!;
    // Eve's own word, signed by herself; Ann's, not signed by her; under another name; and rubbish.
    const eves = eve.as(({ book }) => {
      const line: Line = { v: 1, k: 'lets', co, by: eve.key, at: made.foundedAt + 1, who: eve.key, as: 'Eve', may: ['build'], from: co, sig: '' };
      const own = { ...line, sig: 'x'.repeat(86) };
      return { [book.lineId({ ...line, by: ann.key })]: { ...own, by: ann.key }, other: { ...(room.get(co) as object) }, junk: 'junk', [book.lineId(own)]: own };
    });
    for (const [key, line] of Object.entries(eves)) room.set(key, line);
    await settle();
    expect([...room.keys()].sort()).toEqual([...good, 'junk'].sort()); // (what is no object at all is passed over)
    // …and signed as it says: it stays where it is, and counts for nothing.
    const { signIdentity } = await eve.game.run(() => import('./keypair'));
    const signed = eve.as(({ book }) => {
      const line = book.signLine({ v: 1, k: 'lets', co, by: eve.key, at: made.foundedAt + 1, who: eve.key, as: 'Eve', may: ['build'], from: co }, signIdentity);
      return [book.lineId(line), line] as const;
    });
    room.set(...signed);
    await settle();
    expect(room.has(signed[0])).toBe(true);
    expect(ann.company(co)!.may.size).toBe(0);
    expect(ann.game.kept.get('ssf-company-books')).not.toContain('Eve');
  });

  it('has no line that somebody signed over, also where this game knows the right one', async () => {
    const ann = await Member.make('Ann');
    const co = ann.found('Acme');
    ann.own('hall').enter('hall').lend(co, 'hall');
    const room = ann.rooms.get('hall')!.getMap<Line>('company');
    const right = room.get(co)!;
    room.set(co, { ...right, sig: 'x'.repeat(86) });
    await settle();
    expect(room.has(co)).toBe(false);
    await skip(5 * 60_000 + 1);
    ann.tend();
    expect(room.get(co)).toEqual(right);
  });

  it('is put back where somebody deleted it, at once and then not all the time', async () => {
    const ann = await Member.make('Ann');
    const co = ann.found('Acme');
    ann.own('hall').enter('hall').lend(co, 'hall');
    const room = ann.rooms.get('hall')!.getMap('company');
    room.delete(co);
    expect(room.has(co)).toBe(false); // it was put there only just now
    await skip(5 * 60_000 + 1);
    ann.tend();
    expect(room.has(co)).toBe(true);
    room.clear();
    ann.tend();
    expect(room.size).toBe(1); // the word on the room is older
    await skip(5 * 60_000 + 1);
    ann.tend();
    expect(room.size).toBe(2);
  });

  it('loses what came to nothing once it is long over, by the dates in the book', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.give(co, ben, 51);
    ann.own('hall').enter('hall').lend(co, 'hall');
    const asked = ann.hire(co, ben);
    const room = ann.rooms.get('hall')!.getMap('company');
    expect(room.has(asked)).toBe(true);
    await skip(41 * DAY);
    ann.tend();
    expect(ann.company(co)!.asks).toEqual([]);
    expect(room.has(asked)).toBe(true); // it may be this clock that is wrong
    // (Nor what a later game has written there, whose kind this one doesn't know.)
    const later = ann.as(({ book, keypair }) => book.signLine({ v: 1, k: 'plan', co, by: ann.key, at: ann.company(co)!.foundedAt } as never, keypair.signIdentity));
    room.set(ann.as(({ book }) => book.lineId(later)), later);
    await settle();
    ann.let(co, ben, 'fly');
    expect(room.has(asked)).toBe(false);
    expect(room.size).toBe(5);
    expect(ann.game.kept.get('ssf-company-books')).not.toContain('"k":"hire"');
  });

  it('can be found by whoever is in it, through a record that has nothing of theirs in its name', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.tend();
    await settle();
    expect(ann.records.size).toBe(0); // nobody else is in it
    ann.give(co, ben, 10);
    ann.tend();
    await settle();
    expect([ann.records.size, ann.as(({ books }) => books.isOpen(co))]).toEqual([1, true]);
    // The link goes away, and is there again a minute later.
    ann.drop();
    await settle();
    expect(ann.as(({ books }) => books.isOpen(co))).toBe(false);
    ann.tend();
    await skip(60_000);
    ann.tend();
    await settle();
    expect(ann.as(({ books }) => books.isOpen(co))).toBe(true);
    // Without a share, and nothing to manage any more, there is no need for it, once Ben can have heard of that.
    ann.fire(co, ann);
    ann.give(co, ben, 90);
    ann.tend();
    expect(ann.as(({ books }) => books.isOpen(co))).toBe(true);
    await skip(30 * DAY);
    ann.tend();
    expect(ann.as(({ books }) => books.isOpen(co))).toBe(false);
  });

  it('lies for a while in a room where two of them were, so that the other one hears of it', async () => {
    const [ann, ben, cid] = [await Member.make('Ann'), await Member.make('Ben'), await Member.make('Cid')];
    cid.own('pub').enter('pub');
    ann.enter('pub').meet(cid, 'pub');
    await skip(1000);
    const [co, alone] = [ann.found('Acme'), ann.found('Alone')];
    ann.give(co, ben, 10);
    ann.tend();
    const lying = (member: Member): string[] => [...new Set(lines(member, 'pub').map((line) => (line.k === 'made' ? line.name : 'more')))].sort();
    expect(lying(ann)).toEqual([]);
    ben.own('den').enter('pub').meet(ann, 'pub');
    ben.rooms.get('pub')!.getMap('players').set('Ben', { name: 'Ben', keyB64: ben.key });
    ann.meet(ben, 'pub');
    ann.tend();
    expect([lying(ann), ann.company(alone)?.name]).toEqual([['Acme', 'more'], 'Alone']);
    ann.meet(cid, 'pub');
    ben.meet(cid, 'pub'); // Ann is gone by now
    await settle();
    expect(ben.company(co)?.shares.get(ben.key)).toBe(10);
    expect([cid.here(), cid.may()]).toEqual([undefined, '']); // it is lent to nobody
    // A month later it goes from there, and what the room is lent to stays.
    const own = cid.found('Pub Ltd');
    cid.lend(own, 'pub');
    await skip(31 * DAY);
    cid.tend();
    expect(lines(cid, 'pub').map((line) => line.k).sort()).toEqual(['lent', 'made']);
    expect(cid.here()).toBe('Pub Ltd');
    ann.tend();
    expect(lying(ann)).toEqual([]);
    let writes = 0;
    ann.rooms.get('pub')!.on('update', () => (writes += 1));
    await skip(10 * 60_000);
    ann.tend();
    expect(writes).toBe(0); // …for good
    // Somebody who has heard only half of the room doesn't take what the other half says for left over.
    const dan = await Member.make('Dan');
    dan.enter('pub');
    const part = dan.rooms.get('pub')!;
    part.transact(() => cid.rooms.get('pub')!.getMap('company').forEach((line, id) => part.getMap('company').set(id, line)));
    await settle();
    dan.tend();
    expect([dan.company(own)?.name, lines(dan, 'pub').length]).toEqual(['Pub Ltd', 2]);
  });

  it('is asked for again a minute after there was no link, and not before', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.let(co, ben, 'fly');
    ann.let(co, ben); // he still has to hear of that
    let tries = 0;
    ann.as(({ books }) => books.setBookTransport(() => {
      tries += 1;
      return Promise.reject(new Error('OFF'));
    }));
    for (const ms of [0, 1000, 58_000]) {
      await skip(ms);
      ann.tend();
      await settle();
    }
    expect(tries).toBe(1);
    await skip(1000);
    ann.tend();
    expect(tries).toBe(2);
  });

  it('is closed again where its record opens too late', async () => {
    const ann = await Member.make('Ann');
    let [there, closed]: [() => void, number] = [() => {}, 0];
    ann.as(({ books }) => books.setBookTransport(() => new Promise((resolve) => {
      there = () => resolve({ doc: new Y.Doc(), close: async () => void (closed += 1) });
    })));
    const co = 'A'.repeat(42) + '0';
    ann.as(({ books }) => books.lookFor(co));
    await skip(31 * DAY);
    ann.tend();
    there();
    await settle();
    expect([closed, ann.as(({ books }) => books.isOpen(co))]).toEqual([1, false]);
  });

  it('is not lost where another window of the game keeps one, too', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const other = await Member.make('Ann', ann);
    const [one, two] = [ann.found('One'), other.found('Two')];
    const KEY = 'ssf-company-books';
    ann.game.kept.set(KEY, other.game.kept.get(KEY)!);
    ann.give(one, ben, 1);
    await ann.reload();
    expect([one, two].map((co) => ann.company(co)?.name)).toEqual(['One', 'Two']);
  });

  it('takes no line that is longer than the others read', async () => {
    const ann = await Member.make('Ann');
    const co = ann.found('Acme');
    const said = Array.from({ length: 400 }, () => co);
    expect(() => ann.sign(() => ({ line: { v: 1, k: 'gave', co, by: ann.key, at: 5, to: 'B'.repeat(43), as: 'Ben', of: [[co, 1, 1]], said } }))).toThrow(/more than one line/);
  });

  it('is looked for by a link that says which company it is', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.give(co, ben, 10);
    const link = ann.as(({ books }) => books.companyLink(co));
    expect(ben.as(({ books }) => [link, ` ${link}\n`, co, 'ssf://company?c=x', `${link}x`].map(books.companyInLink))).toEqual([co, co, null, null, null]);
    ben.as(({ books }) => books.lookFor(co));
    await ben.reload();
    expect(ben.as(({ books }) => books.lookedFor())).toEqual([co]);
    await allMeet([ann, ben], co);
    expect(ben.company(co)?.shares.get(ben.key)).toBe(10);
    expect([ben.as(({ books }) => books.lookedFor()), ben.as(({ books }) => books.isOpen(co))]).toEqual([[], true]);
    // One that nobody ever answers for is given up.
    const none = 'A'.repeat(42) + '0';
    for (const one of ['B'.repeat(42) + '0', none, none]) ben.as(({ books }) => books.lookFor(one));
    expect(ben.as(({ books }) => books.lookedFor())).toEqual([none, 'B'.repeat(42) + '0']);
    await skip(31 * DAY);
    ben.tend();
    expect(ben.as(({ books }) => books.lookedFor())).toEqual([]);
    ben.game.kept.set('ssf-company-links', '[7, ["x"], null');
    expect(ben.as(({ books }) => books.lookedFor())).toEqual([]);
  });

  it('stays on the list for as long as there are shares of it in the player\'s wallet', async () => {
    const [ann, ben, dee] = [await Member.make('Ann'), await Member.make('Ben'), await Member.make('Dee')];
    const co = ann.found('Acme');
    ann.give(co, ben, 10);
    const has = (is: boolean): void => dee.as(({ books }) => books.walletHas(co, is));
    const list = (): string[] => dee.as(({ books }) => [...books.watched().map(({ name }) => name), ...books.lookedFor().map((one) => one.slice(-2))]);
    has(false);
    expect(list()).toEqual([]);
    dee.as(({ books }) => books.lookFor(co));
    await allMeet([ann, dee], co);
    has(true);
    await skip(40 * DAY);
    // Ten others are looked for at most, and it isn't one of those.
    for (let i = 10; i < 23; i += 1) dee.as(({ books }) => books.lookFor(`${'A'.repeat(41)}${i}`));
    expect(list()).toEqual(['Acme', '22', '21', '20', '19', '18', '17', '16', '15', '14', '13']);
    has(false);
    expect(list()).toEqual(['Acme', '22', '21', '20', '19', '18', '17', '16', '15', '14']);
    has(true);
    dee.as(({ books }) => books.lookFor(co));
    await skip(40 * DAY);
    await dee.reload();
    expect(list()).toEqual(['Acme']);
    // Once there are none any more it is as if they had just looked it up.
    has(false);
    await skip(29 * DAY);
    has(false);
    expect(list()).toEqual(['Acme']);
    await skip(2 * DAY);
    expect(list()).toEqual([]);
    // There are some after all: it is there again, and its book, too.
    dee.as(({ books }) => books.lookFor('B'.repeat(43)));
    has(true);
    await dee.reload();
    expect(list()).toEqual(['Acme', 'BB']);
    dee.as(({ books }) => books.forgetCompany(co));
    expect(list()).toEqual(['BB']);
  });

  it('goes to the four that the player signed something in, if they are in more', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const all: string[] = [];
    for (const name of ['One', 'Two', 'Three', 'Four', 'Five']) {
      await skip(1000);
      all.push(ann.found(name));
      ann.give(all.at(-1)!, ben, 10);
    }
    ann.own('hall').enter('hall');
    ben.enter('hall');
    for (const co of all) {
      ann.lend(co, 'hall');
      ann.meet(ben, 'hall');
      await settle();
      await skip(1000);
    }
    ben.sign(({ book }) => book.askToHire(ben.company(all[0])!, ben.me(), ben.key, 'Ben'));
    await skip(1000);
    ann.rooms.get('hall')!.getMap('players').set('Ben', { name: 'Ben', keyB64: ben.key });
    ann.let(all[1], ben, 'fly'); // it isn't where something happened last that counts most
    ann.meet(ben, 'hall');
    await settle();
    ben.tend();
    await settle();
    const names = (member: Member): string[] => member.as(({ books }) => books.myCompanies().map(({ name }) => name));
    expect(names(ben)).toEqual(['One', 'Two', 'Five', 'Four', 'Three']);
    expect(all.map((co) => ben.records.has(co))).toEqual([true, true, false, true, true]);
    // All five are kept on his computer.
    await ben.reload();
    expect(names(ben).length).toBe(5);
  });
});

describe('a room', () => {
  it('is lent to a company by who has its deed, until they take it back', async () => {
    const [ann, ben, cid] = [await Member.make('Ann'), await Member.make('Ben'), await Member.make('Cid')];
    const co = ann.found('Acme');
    ann.give(co, ben, 60);
    ann.let(co, cid, 'build');
    ann.own('hall').enter('hall').lend(co, 'hall');
    for (const one of [ben, cid]) {
      one.enter('hall');
      ann.meet(one, 'hall');
    }
    await settle();
    // A share alone opens nothing.
    expect([ann, ben, cid].map((one) => [one.here(), one.may()])).toEqual([['Acme', 'build,fly'], ['Acme', ''], ['Acme', 'build']]);
    // In a room that isn't lent, nobody may do anything by the company.
    cid.own('home').enter('home');
    expect([cid.here(), cid.may()]).toEqual([undefined, '']);
    cid.enter('hall');
    expect([ann, ben].map((one) => one.as(({ books }) => books.lentTo('hall')?.name))).toEqual(['Acme', undefined]); // it isn't Ben's
    ann.lend(co, 'hall', false);
    ann.meet(cid, 'hall');
    await settle();
    expect([cid.here(), cid.may()]).toEqual([undefined, '']);
  });

  it('is not lent by anybody else, nor by who had it before', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const [acme, bens] = [ann.found('Acme'), ben.found('Bens')];
    ann.own('hall').enter('hall').lend(acme, 'hall');
    ben.enter('hall');
    ann.meet(ben, 'hall');
    await settle();
    // Ben says that the hall is lent to his company. It isn't his.
    ben.lend(bens, 'hall');
    ben.rooms.get('hall')!.transact(() => {
      for (const id of ben.company(bens)!.counts) ben.rooms.get('hall')!.getMap('company').set(id, ben.as(({ books }) => JSON.parse(ben.game.kept.get('ssf-company-books')!).flat().find((line: Line) => books && ben.as(({ book }) => book.lineId(line)) === id)));
    });
    ann.meet(ben, 'hall');
    await settle();
    expect([ann.company(bens)?.lent.length, ann.here(), ben.here(), ben.may()]).toEqual([1, 'Acme', 'Acme', '']);
    // Ann gives it to him: it isn't lent to Acme any more, and to his only by a word of his after that.
    ann.as(({ deeds }) => deeds.giveDeed(ann.rooms.get('hall')!, 'hall', ben.key));
    ann.rooms.get('hall')!.getMap('players').set('Ben', { name: 'Ben', keyB64: ben.key });
    ann.rooms.get('hall')!.getMap('roomInfo').set('owner', 'Ben');
    ann.meet(ben, 'hall');
    await settle();
    expect([ann.here(), ben.here(), ann.may()]).toEqual([undefined, undefined, '']);
    ben.lend(bens, 'hall');
    ann.meet(ben, 'hall');
    await settle();
    expect([ann.here(), ben.here(), ben.may()]).toEqual(['Bens', 'Bens', 'build,fly']);
  });

  it('that is a company\'s own has a game look for the book, where that isn\'t in it', async () => {
    const [ann, cid] = [await Member.make('Ann'), await Member.make('Cid')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall');
    const hall = ann.rooms.get('hall')!;
    expect(ann.as(({ deeds }) => deeds.bringToCompany(hall, 'hall', co))).toBe(true);
    ann.sign(({ book, deeds }) => book.bring(ann.company(co)!, ann.me(), 'hall', 'Hall', deeds.deedIn(hall, 'hall')!.co!.by));
    // Somebody took the book out, and Cid comes when nobody is there to put it back.
    const doc = newDoc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(hall));
    doc.getMap('company').clear();
    cid.rooms.set('hall', doc);
    cid.enter('hall');
    await settle();
    const seen = () => cid.as(({ books, deeds }) => [deeds.deedIn(doc, 'hall')?.owner ?? null, books.companyHere()?.name, books.isOwnHere()]);
    expect(seen()).toEqual([null, undefined, true]);
    await allMeet([ann, cid], co);
    expect(seen()).toEqual([ann.key, 'Acme', true]);
    // It lies there again, for the next one who comes. And it is no longer looked for.
    await skip(6 * 60_000);
    expect(lines(cid, 'hall').map(({ k }) => k).sort()).toEqual(['brings', 'made']);
    cid.tend();
    expect(cid.as(({ books }) => books.isOpen(co))).toBe(false);
  });

  it('is lent to the last of several, and to none once that one is over', async () => {
    const ann = await Member.make('Ann');
    const [one, two] = [ann.found('One'), ann.found('Two')];
    ann.own('hall').enter('hall').lend(one, 'hall');
    await skip(1000);
    ann.lend(two, 'hall');
    expect(ann.here()).toBe('Two');
    expect(lines(ann, 'hall').some(({ k }) => k === 'made')).toBe(true);
    await skip(1000);
    ann.lend(two, 'hall', false);
    expect(ann.here()).toBeUndefined();
  });
});

describe('who could build in a room', () => {
  const HOUR = 60 * 60_000;
  const could = (one: Member, who: Member, need: 'build' | 'deed', at?: number): number | null =>
    one.as(({ books }) => books.couldSince(one.rooms.get('hall')!, 'hall', who.key, need, at));

  it('is told by its deed and the company\'s book, for now and for any time before', async () => {
    const [ann, ben, cid] = [await Member.make('Ann'), await Member.make('Ben'), await Member.make('Cid')];
    const now = (): number => ann.me().now;
    const start = now();
    const co = ann.found('Acme');
    ann.own('hall').enter('hall');
    await skip(HOUR);
    const lent = now();
    ann.lend(co, 'hall');
    ann.let(co, ben, 'fly');
    await skip(HOUR);
    const let1 = now();
    ann.let(co, ben, 'build');
    await skip(HOUR);
    const left = now();
    ann.let(co, ben);
    await skip(HOUR);
    cid.enter('hall');
    ann.meet(cid, 'hall');
    await settle();
    for (const one of [ann, cid]) {
      expect([could(one, ann, 'build'), could(one, ann, 'deed'), could(one, ann, 'deed', start)]).toEqual([0, 0, 0]);
      expect([start, lent, let1 - 1, let1, left - 1, left, undefined].map((at) => could(one, ben, 'build', at))).toEqual([null, null, null, let1, let1, null, null]);
      expect([could(one, ben, 'deed', let1), could(one, cid, 'build')]).toEqual([null, null]);
    }
    // Ann takes the hall back: from then on nobody of Acme may, whatever they are let do.
    ann.let(co, ben, 'build');
    const again = now();
    await skip(HOUR);
    ann.lend(co, 'hall', false);
    const back = now();
    expect([could(ann, ben, 'build'), could(ann, ben, 'build', back - 1), could(ann, ben, 'build', back)]).toEqual([null, again, null]);
    await skip(HOUR);
    ann.lend(co, 'hall');
    expect(could(ann, ben, 'build')).toBe(now()); // (since it is lent again)
  });

  it('is told of a time to come as soon as a line from then counts, and not before', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall').lend(co, 'hall');
    ann.game.ahead = 3 * HOUR;
    ann.let(co, ben, 'build');
    const at = ann.me().now;
    ann.game.ahead = 0;
    expect(could(ann, ben, 'build', at)).toBeNull();
    await skip(2 * HOUR + 1);
    expect(could(ann, ben, 'build', at)).toBe(at);
  });

  it('is told by who has the deed and what they lent it to, not by what somebody had before, or says', async () => {
    const [ann, ben, cid, eve] = [await Member.make('Ann'), await Member.make('Ben'), await Member.make('Cid'), await Member.make('Eve')];
    const now = (): number => ann.me().now;
    const [one, two] = [ann.found('One'), ann.found('Two')];
    ann.own('hall').enter('hall').lend(one, 'hall');
    ann.let(one, cid, 'build');
    ann.let(two, eve, 'build');
    expect([could(ann, cid, 'build'), could(ann, eve, 'build')]).toEqual([now(), null]);
    await skip(HOUR);
    ann.lend(two, 'hall');
    expect([could(ann, cid, 'build'), could(ann, eve, 'build')]).toEqual([null, now()]);
    // Eve says that it is lent to a company of hers.
    await skip(HOUR);
    ann.let(two, eve);
    eve.enter('hall');
    ann.meet(eve, 'hall');
    eve.lend(eve.found('Evil'), 'hall');
    ann.meet(eve, 'hall');
    await settle();
    expect([could(ann, eve, 'build'), could(eve, eve, 'build')]).toEqual([null, null]); // (nor by her own game)
    // Ben gets it, and gives it back: that it was lent is over.
    ann.lend(one, 'hall');
    expect(could(ann, cid, 'build')).toBe(now());
    await skip(HOUR);
    const give = (from: Member, to: Member): void => {
      const hall = from.rooms.get('hall')!;
      expect(from.as(({ deeds }) => deeds.giveDeed(hall, 'hall', to.key))).toBe(true);
      hall.getMap('players').set(to.name, { name: to.name, keyB64: to.key }); // (which names the owner of an old room)
      hall.getMap('roomInfo').set('owner', to.name);
    };
    const given = now();
    give(ann, ben);
    expect([could(ann, ben, 'deed'), could(ann, ben, 'deed', given - 1), could(ann, ann, 'build'), could(ann, cid, 'build')]).toEqual([given, null, null, null]);
    ben.enter('hall');
    ann.meet(ben, 'hall');
    await skip(HOUR);
    const back = now();
    give(ben, ann);
    ann.meet(ben, 'hall');
    expect([could(ann, ann, 'build'), could(ann, cid, 'build'), could(ann, cid, 'build', given - 1)]).toEqual([back, null, given - HOUR]);
  });

  it('is told of a company\'s own as well, whose deed one of its managers keeps, and of who had it before', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall');
    const start = ann.me().now;
    ann.hire(co, ben);
    await skip(HOUR);
    const hall = ann.rooms.get('hall')!;
    const given = ann.me().now;
    ann.as(({ deeds }) => deeds.bringToCompany(hall, 'hall', co));
    ann.sign(({ book, deeds }) => book.bring(ann.company(co)!, ann.me(), 'hall', 'Hall', deeds.deedIn(hall, 'hall')!.co!.by));
    expect([could(ann, ben, 'build'), could(ann, ben, 'deed'), could(ann, ann, 'deed')]).toEqual([given, null, given]);
    expect([could(ann, ben, 'build', given - 1), could(ann, ann, 'build', start)]).toEqual([null, 0]);
    expect(ann.as(({ books }) => books.couldSince(newDoc(), 'den', ann.key, 'build'))).toBeNull();
  });
});

describe('everybody who could ever build in a room', () => {
  const HOUR = 60 * 60_000;
  /** Whom this game has there, and how many hours after `start` it may have changed for them last. */
  const ever = (one: Member, start: number): Record<string, number> => {
    const all = one.as(({ books }) => books.everCould(one.rooms.get('hall')!, 'hall'));
    return Object.fromEntries([...all].map(([who, at]) => [names.get(who) ?? who, Math.round((at - start) / HOUR)]).sort());
  };
  const names = new Map<string, string>();
  async function some(...who: string[]): Promise<Member[]> {
    const all = [];
    for (const name of who) all.push(await Member.make(name));
    for (const one of all) names.set(one.key, one.name);
    return all;
  }

  it('is who had it, and who managed the company it was lent to, with all whom those let do something', async () => {
    const [ann, ben, cid, dee, eve] = await some('Ann', 'Ben', 'Cid', 'Dee', 'Eve');
    const start = ann.me().now;
    const co = ann.found('Acme');
    ann.own('hall').enter('hall');
    expect(Object.keys(ever(ann, start))).toEqual(['Ann']);
    await skip(HOUR);
    ann.lend(co, 'hall');
    ann.hire(co, ben);
    await skip(HOUR);
    ann.let(co, cid, 'build');
    ann.meet(ben.enter('hall'), 'hall');
    await settle();
    ben.let(co, dee, 'fly');
    ben.meet(ann, 'hall');
    await settle();
    expect(ever(ann, start)).toEqual({ Ann: 1, Ben: 1, Cid: 2, Dee: 2 });
    // With Ben all go whom he let do something, so it may have changed for each of them.
    await skip(HOUR);
    ann.fire(co, ben);
    expect(ever(ann, start)).toEqual({ Ann: 3, Ben: 3, Cid: 3, Dee: 3 });
    await skip(HOUR);
    ann.lend(co, 'hall', false);
    expect(ever(ann, start)).toEqual({ Ann: 4, Ben: 4, Cid: 4, Dee: 4 });
    // Eve says that it was lent to a company of hers. That it isn't.
    await skip(HOUR);
    ann.meet(eve.enter('hall'), 'hall');
    await settle();
    eve.lend(eve.found('Evil'), 'hall');
    expect(ever(eve, start)).toEqual({ Ann: 4, Ben: 4, Cid: 4, Dee: 4 });
  });

  it('is told of a company\'s own as well, also once that is closed, and of who has it next', async () => {
    const [ann, ben, cid, eve] = await some('Ann', 'Ben', 'Cid', 'Eve');
    const start = ann.me().now;
    const co = ann.found('Acme');
    ann.own('hall').enter('hall');
    const hall = ann.rooms.get('hall')!;
    await skip(HOUR);
    ann.as(({ deeds }) => deeds.bringToCompany(hall, 'hall', co));
    ann.sign(({ book, deeds }) => book.bring(ann.company(co)!, ann.me(), 'hall', 'Hall', deeds.deedIn(hall, 'hall')!.co!.by));
    ann.let(co, ben, 'build');
    expect(ever(ann, start)).toEqual({ Ann: 1, Ben: 1 });
    await skip(HOUR);
    ann.sign(({ book }) => book.askToClose(ann.company(co)!, ann.me(), cid.key, 'Cid'));
    expect(ever(ann, start)).toEqual({ Ann: 1, Ben: 1, Cid: 1 });
    // (Eve has never let anybody do anything there.)
    ann.meet(eve.enter('hall'), 'hall');
    await settle();
    eve.as(({ book, keypair }) => {
      const line = book.signLine({ v: 1, k: 'lets', co, by: eve.key, at: Date.now(), who: eve.key, as: 'Eve', may: ['build'], from: co }, keypair.signIdentity);
      eve.rooms.get('hall')!.getMap('company').set(book.lineId(line), line);
    });
    ann.meet(eve, 'hall');
    await settle();
    expect(ever(ann, start)).toEqual({ Ann: 1, Ben: 1, Cid: 1 });
    await skip(8 * 24 * HOUR);
    expect(ever(ann, start)).toEqual({ Ann: 2 + 7 * 24, Ben: 2 + 7 * 24, Cid: 2 + 7 * 24 });
  });
});

describe('a company whose shares are on Chia', () => {
  let chain: SharesChain;
  beforeEach(() => { chain = new SharesChain(() => Date.now()); });

  it('has its record open for whoever thinks of buying some, also as long as one player has all of them', async () => {
    const ann = (await Member.make('Ann')).on(chain);
    const co = ann.found('Acme');
    const isOpen = async (): Promise<boolean> => (ann.tend(), await settle(), ann.as(({ books }) => books.isOpen(co)));
    expect(await isOpen()).toBe(false);
    await toChia(chain, [ann], co);
    expect(await isOpen()).toBe(true);
  });

  it('goes by Chia for whoever hears of that and of a gift that says something else at the same time', async () => {
    const [ann, ben, cid] = [(await Member.make('Ann')).on(chain), (await Member.make('Ben')).on(chain), (await Member.make('Cid')).on(chain)];
    const elsewhere = await Member.make('Ann', ann); // another computer of hers
    const co = ann.found('Acme');
    ann.own('hall').enter('hall').lend(co, 'hall');
    ann.meet(elsewhere.enter('hall'), 'hall');
    for (const one of [ben, cid]) one.as(({ books }) => books.lookFor(co));
    await settle();
    elsewhere.give(co, ben, 30);
    await skip(1000);
    await toChia(chain, [ann], co);
    // Ben knows of the gift before the rest gets to him: for him that counts.
    await allMeet([elsewhere, ben], co);
    await allMeet([ann, ben], co);
    expect(ben.company(co)).toMatchObject({ chia: undefined, shares: new Map([[ann.key, 70], [ben.key, 30]]), doubts: [{ k: 'left-out', to: ben.key, shares: 30 }] });
    await allMeet([ben, cid], co);
    expect(cid.company(co)).toMatchObject({ unread: false, chia: { code: 'ACME' }, shares: new Map([[ann.key, 100]]), doubts: [{ k: 'twice', by: ann.key, to: ben.key, shares: 30 }] });
  });

  it('…also where it takes a while to look through a long book, and more comes in meanwhile', async () => {
    const ann = (await Member.make('Ann')).on(chain);
    const [elsewhere, ben] = [await Member.make('Ann', ann), await Member.make('Ben')];
    const co = ann.found('Acme');
    ann.own('hall').enter('hall').lend(co, 'hall');
    ann.meet(elsewhere.enter('hall'), 'hall');
    await settle();
    const gift = elsewhere.give(co, ben, 30);
    await skip(1000);
    await toChia(chain, [ann], co);
    // Cid comes to a room where all of it lies, the founder's word that the shares are on Chia last.
    const cid = (await Member.make('Cid')).on(chain);
    const room = newDoc();
    const map = room.getMap<unknown>('company');
    const all = [elsewhere, ann].flatMap((one) => [...one.rooms.get('hall')!.getMap('company')]);
    const isMoved = ([, line]: [string, unknown]): boolean => (line as { k: string }).k === 'moved';
    expect([all.filter(isMoved).length > 0, all.some(([id]) => id === gift)]).toEqual([true, true]);
    for (const [id, line] of [...all.filter((one) => !isMoved(one)), ...all.filter(isMoved)]) map.set(id, line);
    cid.rooms.set('den', room);
    // (On a slow computer: a signature takes all the time that there is for them at once.)
    let time = 0;
    const slow = vi.spyOn(performance, 'now').mockImplementation(() => (time += 100));
    cid.enter('den');
    cid.as(({ books }) => books.lookFor(co));
    for (let nth = 0; nth < 60; nth += 1) {
      cid.as(() => map.set(`x${nth}`, nth));
      await pass(1);
    }
    slow.mockRestore();
    await settle();
    cid.tend();
    await settle();
    expect(cid.company(co)).toMatchObject({ unread: false, chia: { code: 'ACME' }, doubts: [{ k: 'twice', to: ben.key, shares: 30 }] });
  });

  /** Ann founded it and gave it the hall, where all of them are. Ben has 40 of its shares. Eve's node is on no test network,
   *  so her game can't tell what became of it on Chia. */
  async function ours(): Promise<{ co: string; ann: Member; ben: Member; eve: Member; doc: (one: Member) => Y.Doc; meet: () => Promise<void> }> {
    const [ann, ben, eve] = [(await Member.make('Ann')).on(chain), (await Member.make('Ben')).on(chain), await Member.make('Eve')];
    const all = [ann, ben, eve];
    const doc = (one: Member): Y.Doc => one.rooms.get('hall')!;
    const co = ann.found('Acme');
    ann.give(co, ben, 40);
    ann.own('hall').enter('hall');
    for (const one of [ben, eve]) doc(ann).getMap('players').set(one.name, { name: one.name, keyB64: one.key });
    ann.as(({ deeds }) => deeds.bringToCompany(doc(ann), 'hall', co));
    ann.sign(({ book, deeds }) => book.bring(ann.company(co)!, ann.me(), 'hall', 'Hall', deeds.deedIn(doc(ann), 'hall')!.co!.by));
    const meet = async (): Promise<void> => {
      for (let round = 0; round < 2; round += 1) {
        for (const one of all) for (const other of all) if (one !== other) one.meet(other, 'hall');
        await settle();
        for (const one of all) one.tend();
        await settle();
      }
    };
    for (const one of [ben, eve]) one.enter('hall');
    await meet();
    await toChia(chain, [ann, ben], co);
    await meet();
    expect(all.map((one) => one.company(co)?.unread)).toEqual([false, false, true]);
    return { co, ann, ben, eve, doc, meet };
  }

  it('is looked up there by whoever comes to a module of its own, or one that is lent to it', async () => {
    const { co, ann, doc } = await ours();
    const cid = (await Member.make('Cid')).on(chain).enter('hall');
    ann.meet(cid, 'hall');
    await settle();
    expect(cid.company(co)).toMatchObject({ unread: true });
    cid.tend();
    await settle();
    expect(cid.company(co)).toMatchObject({ unread: false, chia: { code: 'ACME' } });
    expect(doc(ann).getMap('company').size).toBe(cid.company(co)!.counts.size);
    ann.own('den').enter('den').lend(co, 'den');
    const dee = (await Member.make('Dee')).on(chain).enter('den');
    ann.meet(dee, 'den');
    await settle();
    dee.tend();
    await settle();
    expect([dee.here(), dee.company(co)?.unread]).toEqual(['Acme', false]);
  });

  it('has who keeps its module changed by a vote there, and a game that can\'t look leaves that as it is', async () => {
    const { co, ann, ben, eve, doc, meet } = await ours();
    await decided(chain, [ann, ben], co, ann.hire(co, ben));
    await skip(2 * DAY);
    await meet();
    await decided(chain, [ann, ben], co, ann.fire(co, ann));
    const owner = (one: Member): unknown => doc(one).getMap('roomInfo').get('owner');
    /** Their game puts the owner's plain line right, if it says something else than the deed does for it. */
    const mend = (one: Member): boolean => {
      const what = one.as(({ deeds }) => deeds.deedToMend(doc(one), 'hall'));
      one.as(() => what?.());
      return what !== null;
    };
    expect([mend(ben), owner(ben)]).toEqual([true, 'Ben']);
    await meet();
    expect([eve.as(({ deeds }) => deeds.deedIn(doc(eve), 'hall')?.owner), owner(eve)]).toEqual([ann.key, 'Ben']);
    expect([mend(ann), mend(ben), mend(eve), owner(eve)]).toEqual([false, false, false, 'Ben']);
  });

  it('is the only one that can say whether a module was sold by a vote there: a game that can\'t look says so', async () => {
    const { co, ann, ben, eve, doc, meet } = await ours();
    const module = ann.company(co)!.owns[0];
    const sale = ann.sign(({ book }) => book.askToSell(ann.company(co)!, ann.me(), module, 'iron', 5));
    await allMeet([ann, ben], co);
    const ask = (one: Member) => one.company(co)!.asks.find(({ id }) => id === sale)!;
    ben.sign(({ book }) => book.sayYes(ben.company(co)!, ben.me(), ask(ben)));
    await decided(chain, [ann, ben], co, sale);
    ben.sign(({ book }) => book.bidFor(ben.company(co)!, ben.me(), 'Ben', ask(ben), 5));
    await meet();
    await skip(9 * DAY);
    await meet();
    const seen = (one: Member) => one.as(({ deeds }) => deeds.deedIn(doc(one), 'hall'));
    // Eve says that it was sold to her. It wasn't, and a game that can't look knows that, as she never bid for it.
    const lie = eve.as(({ keypair }) => signDeedLine(nextDeedLine(seen(eve)!, { k: 'sold', to: eve.key, ask: sale }, Date.now()), keypair.signIdentity));
    doc(eve).getMap('deed').set(deedLineId(lie), lie);
    await meet();
    for (const one of [ann, ben, eve]) expect(seen(one), one.name).toMatchObject({ owner: ann.key, co: { id: co } });
    // Ben did, and takes it.
    expect(ben.as(({ deeds }) => deeds.takeFromCompany(doc(ben), 'hall', sale))).toBe(true);
    await meet();
    expect([ann, ben, eve].map((one) => [seen(one)?.owner, seen(one)?.co, seen(one)?.lacks])).toEqual([[ben.key, undefined, undefined], [ben.key, undefined, undefined], [null, undefined, co]]);
    eve.on(chain);
    await meet();
    expect(seen(eve)).toMatchObject({ owner: ben.key });
  });

  it('loses no module to who only says that it was sold, or before that can be, also in a game that can\'t look', async () => {
    const { co, ann, ben, eve, doc, meet } = await ours();
    const module = ann.company(co)!.owns[0];
    const seen = (one: Member) => one.as(({ deeds }) => deeds.deedIn(doc(one), 'hall'));
    /** They write that it is theirs by this sale, as of then: it stays the company's. */
    const lie = async (one: Member, ask: string, at: number, what: string): Promise<void> => {
      const line = one.as(({ keypair }) => signDeedLine(nextDeedLine(seen(one)!, { k: 'sold', to: one.key, ask }, at), keypair.signIdentity));
      doc(one).getMap('deed').set(deedLineId(line), line);
      await meet();
      for (const each of [ann, ben, eve]) expect(seen(each), `${what}, for ${each.name}`).toMatchObject({ owner: ann.key, co: { id: co } });
      for (const each of [ann, ben, eve]) doc(each).getMap('deed').delete(deedLineId(line));
    };
    /** …and what they need for that, written into the book by hand. */
    const write = (one: Member, line: object): string => one.as(({ book, keypair }) => {
      const signed = book.signLine({ v: 1, co, by: one.key, ...line } as never, keypair.signIdentity);
      doc(one).getMap('company').set(book.lineId(signed), signed);
      return book.lineId(signed);
    });
    const asks = (one: Member, at: number): string => write(one, { k: 'sell', at, room: 'hall', name: 'Hall', deed: module.deed, good: 'iron', least: 1, of: [] });
    const bids = (one: Member, to: string, at: number): string => write(one, { k: 'bid', at, to, as: one.name, units: 5 });
    await skip(20 * DAY);
    const start = ann.me().now;
    // Eve has no share, …
    const eves = asks(eve, start - 10 * DAY);
    bids(eve, eves, start - 5 * DAY);
    await lie(eve, eves, start, 'a sale that a stranger asked for');
    // …Ben has 40, which are not enough, …
    const bens = asks(ben, start - 10 * DAY);
    bids(ben, bens, start - 5 * DAY);
    await lie(ben, bens, start, 'a sale that only some said yes to');
    // …and with Ann's they are, but there is a time for bids.
    ann.sign(() => ({ line: { v: 1, k: 'yes', co, by: ann.key, at: start, to: bens, of: [] } }));
    await meet();
    await lie(ben, bens, start - 10 * DAY + 7 * DAY, 'a sale before the end of it');
    await lie(ben, bens, start + DAY, 'a sale of tomorrow');
    await meet();
    // (What may be so, for all that Eve's game knows, leaves the module without anybody there. Nobody can lie that far
    // without the shares for it.)
    const line = ben.as(({ keypair }) => signDeedLine(nextDeedLine(seen(ben)!, { k: 'sold', to: ben.key, ask: bens }, start), keypair.signIdentity));
    doc(ben).getMap('deed').set(deedLineId(line), line);
    await meet();
    expect([ann, ben, eve].map((each) => seen(each)?.owner ?? null)).toEqual([ann.key, ann.key, null]);
  });

  it('is closed by a vote there, and whoever they named takes what is left', async () => {
    const { co, ann, ben, eve, doc, meet } = await ours();
    const end = ann.sign(({ book }) => book.askToClose(ann.company(co)!, ann.me(), ben.key, 'Ben'));
    await allMeet([ann, ben], co);
    ben.sign(({ book }) => book.sayYes(ben.company(co)!, ben.me(), ben.company(co)!.asks.find(({ id }) => id === end)!));
    await decided(chain, [ann, ben], co, end);
    await skip(8 * DAY);
    await meet();
    expect(ben.as(({ deeds }) => deeds.takeFromCompany(doc(ben), 'hall', end))).toBe(true);
    await meet();
    const seen = (one: Member) => one.as(({ deeds }) => deeds.deedIn(doc(one), 'hall'));
    expect([seen(ann)?.owner, seen(ben)?.owner, seen(eve)?.owner, seen(eve)?.lacks]).toEqual([ben.key, ben.key, null, co]);
  });

  it('has lines that a game that can\'t look doesn\'t go by, and leaves where they are', async () => {
    const { co, ann, ben, eve, doc, meet } = await ours();
    await decided(chain, [ann, ben], co, ann.hire(co, ben));
    await skip(2 * DAY);
    await meet();
    const word = ben.let(co, eve, 'build');
    await meet();
    await skip(200 * DAY);
    ann.let(co, ben, 'fly');
    await meet();
    expect([ann.company(co)!.counts.has(word), eve.company(co)!.counts.has(word)]).toEqual([true, false]);
    await skip(6 * 60_000);
    await meet();
    for (const one of [ann, ben, eve]) expect(doc(one).getMap('company').has(word), one.name).toBe(true);
  });
});

describe('what is new', () => {
  it('is told once: shares, questions, what the player may do, and that they manage it', async () => {
    const [ann, ben, cid] = [await Member.make('Ann'), await Member.make('Ben'), await Member.make('Cid')];
    const co = ann.found('Acme');
    expect(ann.news()).toEqual([]);
    ann.give(co, ben, 1);
    ann.give(co, cid, 54);
    ann.own('hall').enter('hall').lend(co, 'hall');
    for (const one of [ben, cid]) {
      one.enter('hall');
      ann.meet(one, 'hall');
    }
    await settle();
    expect(ben.news()).toEqual(['🚀 Ann gave you 1 share of Acme.']);
    expect(cid.news()).toEqual(['🚀 Ann gave you 54 shares of Acme.']);
    expect([...ann.news(), ...ben.news(), ...cid.news()]).toEqual([]);
    ann.let(co, ben, 'build', 'fly');
    ann.hire(co, ben);
    await allMeet([ann, ben, cid], co);
    expect(ben.news()).toEqual(['🚀 Acme asks its shareholders: shall Ben be a manager? You have a vote, in VENTURES.', '🚀 Ann says what you may do in Acme: BUILD and FLY.']);
    expect(cid.news()).toEqual(['🚀 Acme asks its shareholders: shall Ben be a manager? You have a vote, in VENTURES.']);
    expect(ann.news()).toEqual([]);
    await cid.reload();
    expect(cid.news()).toEqual([]);
    ann.let(co, ben);
    cid.hire(co, ben);
    await allMeet([ann, ben, cid], co);
    expect(ben.news()).toEqual(['🚀 The shares of Acme made you a manager.', '🚀 Ann took back what you could do in Acme.']);
    cid.fire(co, ann);
    await allMeet([ann, ben, cid], co);
    expect(ann.news()).toEqual(['🚀 The shares of Acme sent you off: you are no manager any more.']);
    // Nobody is told what they did themself.
    cid.hire(co, cid);
    cid.fire(co, cid);
    expect(cid.news()).toEqual([]);
  });

  it('is told four at a time, and once also where nothing can be kept', async () => {
    const [ann, ben] = [await Member.make('Ann'), await Member.make('Ben')];
    const co = ann.found('Acme');
    for (let shares = 1; shares <= 6; shares += 1) {
      ann.give(co, ben, shares);
      await skip(10);
    }
    ann.own('hall').enter('hall').lend(co, 'hall');
    ben.enter('hall');
    ann.meet(ben, 'hall');
    await settle();
    ben.game.browser.setItem = () => { throw new Error('FULL'); };
    const news = ben.news();
    expect([news.length, news[0], news[4]]).toEqual([5, '🚀 Ann gave you 1 share of Acme.', '🚀 …and 2 more about your companies, in VENTURES.']);
    expect(ben.news()).toEqual([]);
  });
});

it('a room\'s doc that is gone is written to no more', async () => {
  const ann = await Member.make('Ann');
  const co = ann.found('Acme');
  ann.own('hall').enter('hall').lend(co, 'hall');
  const doc = ann.rooms.get('hall')!;
  const before = Y.encodeStateAsUpdate(doc).length;
  doc.destroy();
  ann.give(co, await Member.make('Ben'), 10);
  expect(Y.encodeStateAsUpdate(doc).length).toBe(before);
  expect([ann.here(), ann.may()]).toEqual([undefined, '']); // …and it lets nobody do anything
});
