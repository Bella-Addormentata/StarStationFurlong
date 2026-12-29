// Random stories of four players with two modules, which they give to a company, sell by its shares, bid for, pay for with
// crates and take over, and hand on after that; now and then they close the company. Their computers hear of each other every
// half day or so. In the end all of them read the same in the deeds as in the company's book, nothing is lost or there twice,
// and nobody got a module without paying what they bid.
//
// PROPERTY_RUNS=100 for more of them, PROPERTY_SEED=17 for one alone, PROPERTY_LOG=1 to have it told.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Line, Me, Written } from './companyBook';
import { Trader, nameFrom } from './dealTestKit';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.PROPERTY_RUNS ?? 10);
const HOUR = 60 * 60_000;
const ROOMS = ['hall', 'den'];

beforeEach(beginGames);
afterEach(endGames);

async function story(seed: number): Promise<{ sold: number; left: number }> {
  let n = seed * 7919 + 1;
  const chance = (): number => (n = (n * 16807 + 11) % 2147483647) / 2147483647;
  for (let i = 0; i < 3; i++) chance();
  const upTo = (most: number): number => Math.floor(chance() * most);
  const one = <T>(of: readonly T[]): T => of[upTo(of.length)];
  chanceIs(chance);
  nameFrom(0);
  const say = (...words: unknown[]): void => { if (env.PROPERTY_LOG) console.log(seed, ...words); };

  const players = [await Trader.make('Ann'), await Trader.make('Ben'), await Trader.make('Cid'), await Trader.make('Dee')];
  const [ann, ben] = players;
  const nameOf = (key?: string | null): string => players.find((who) => who.key === key)?.name ?? 'nobody';
  const come = (who: Trader, room: string): void => {
    who.enter(room);
    const doc = who.rooms.get(room)!;
    doc.getMap('players').set(who.as(({ identity }) => identity.getPlayerId()), { name: who.name, keyB64: who.key });
    who.as(({ books }) => books.bindCompanyRoom(doc, room));
  };
  const meet = async (): Promise<void> => {
    for (let i = 0; i < 2; i++) {
      for (const a of players) for (const b of players) if (a !== b) for (const room of ROOMS) a.meet(b, room);
      await pass(60);
    }
    // (Each reads what lies in the other room, too, as they would hear of it through the company's record.)
    for (const who of players) {
      for (const room of [ROOMS.find((other) => other !== who.room)!, who.room]) come(who, room);
      who.as(({ books }) => books.tendCompanies());
    }
  };
  for (const who of players) for (const room of ROOMS) come(who, room);
  for (const [who, room] of [[ann, 'hall'], [ben, 'den']] as const) {
    const doc = who.rooms.get(room)!;
    doc.getMap('roomInfo').set('owner', who.as(({ identity }) => identity.getPlayerId()));
    who.as(({ deeds }) => deeds.beginDeed(doc, room));
  }
  const sign = (who: Trader, write: (code: Trader['code'], me: Me) => Written<Line>): string | null => who.as((code) => {
    const done = code.books.sign(write(code, { key: who.key, now: Date.now() }));
    return 'id' in done ? done.id : null;
  });
  const co = sign(ann, ({ book }, me) => book.found(me, 'Ann', 'Acme', 'salt'))!;
  const bookOf = (who: Trader) => who.as(({ books }) => books.companyBook(co));
  for (const [who, shares] of [[players[1], 30], [players[2], 30]] as const) sign(ann, ({ book }, me) => book.giveShares(bookOf(ann)!, me, who.key, who.name, shares, chance()));
  await meet();

  let total = 0;
  const paid = new Map<string, number>(); // by the question
  const cratesIn = (who: Trader, room: string) => {
    const before = who.room;
    come(who, room);
    const all = who.as(({ cratesDoc }) => cratesDoc.crates().filter(({ id }) => id.startsWith('crate-')).map(({ label, ore }) => ({ co: label.co === true, units: ore.iron })));
    come(who, before);
    return all;
  };
  const deedOf = (who: Trader, room: string) => who.as(({ deeds }) => deeds.deedIn(who.rooms.get(room)!, room));

  async function act(who: Trader): Promise<void> {
    const book = bookOf(who);
    if (!book) return; // they haven't heard of it yet
    const now = who.as(() => Date.now());
    const dice = chance();
    const [open, selling] = [book.asks.filter(({ state }) => state === 'open'), book.asks.filter(({ sale }) => sale?.until && now <= sale.until)];
    const what = who.as(({ property }) => property.toTakeHere());
    if (what && dice < 0.8) {
      const units = what.price ? what.price.units : 0;
      while (what.price && who.as(({ property }) => property.toPayWith(what.price!)).units < units) {
        who.crate({ iron: 50 });
        total += 50;
      }
      const stores = (): number => who.as(({ stores: s }) => s.storesHere(co).reduce((sum, { ore }) => sum + ore.iron, 0));
      const before = stores();
      const why = await who.as(({ property }) => property.takeModule(what));
      say(who.name, 'takes', who.room, 'for', units, why);
      if (why === null) paid.set(what.ask, stores() - before);
      return;
    }
    if (dice < 0.2) {
      come(who, one(ROOMS));
    } else if (dice < 0.35) {
      if (who.as(({ property }) => property.giveModule(co, who.room))) say(who.name, 'gives', who.room);
    } else if (dice < 0.5) {
      const module = book.owns.find(({ gone }) => !gone);
      if (module && sign(who, ({ book: b }, me) => b.askToSell(book, me, module, 'iron', 1 + upTo(3)))) say(who.name, 'asks to sell', module.name);
    } else if (dice < 0.75) {
      if (open.length && sign(who, ({ book: b }, me) => b.sayYes(book, me, one(open)))) say(who.name, 'says yes');
    } else if (dice < 0.93) {
      if (selling.length && sign(who, ({ book: b }, me) => b.bidFor(book, me, who.name, one(selling), 1 + upTo(120)))) say(who.name, 'bids');
    } else if (dice < 0.97) {
      const to = one(players);
      if (deedOf(who, who.room)?.owner === who.key && who.as(({ deeds }) => deeds.giveDeed(who.rooms.get(who.room)!, who.room, to.key))) say(who.name, 'hands', who.room, 'to', to.name);
    } else if (seed % 2) {
      if (sign(who, ({ book: b }, me) => b.askToClose(book, me, one(players).key, 'x'))) say(who.name, 'asks to close it');
    }
  }

  for (let step = 0; step < 110; step++) {
    await act(one(players));
    if (chance() < 0.4) await meet();
    if (chance() < 0.4) {
      await meet();
      await skip(upTo(18) * HOUR);
      if (chance() < 0.5) await meet();
    }
  }
  await meet();
  await meet();

  const book = bookOf(ann)!;
  for (const room of ROOMS) {
    const deeds = players.map((who) => deedOf(who, room)!);
    for (const deed of deeds) expect([deed.owner, deed.co, deed.head], `${room} for all`).toEqual([deeds[0].owner, deeds[0].co, deeds[0].head]);
    // What the book has of it is the same.
    const own = book.owns.filter((module) => module.room === room);
    expect(own.filter(({ gone }) => !gone).map(({ deed }) => deed)).toEqual(deeds[0].co ? [deeds[0].co.by] : []);
    const took = deeds[0].lines.filter(({ k }) => k === 'sold');
    expect(took.map(({ to }) => nameOf(to)).sort()).toEqual(own.flatMap(({ gone }) => (gone ? [nameOf(gone.to)] : [])).sort());
  }
  // Everybody finds what there ever was, and what the company has is what it was paid.
  for (const who of players) {
    const all = ROOMS.flatMap((room) => cratesIn(who, room));
    expect(all.reduce((sum, { units }) => sum + units, 0)).toBe(total);
    expect(all.filter((crate) => crate.co).reduce((sum, { units }) => sum + units, 0)).toBe([...paid.values()].reduce((sum, units) => sum + units, 0));
  }
  const sales = book.asks.filter(({ sale }) => sale?.taken);
  for (const { id, sale } of sales) expect(paid.get(id)).toBeGreaterThanOrEqual(sale!.bids.find(({ by }) => by === sale!.taken!.by)!.units);
  for (const who of players) who.as(() => who.game.market.closeBoard());
  return { sold: sales.length, left: book.owns.filter(({ gone }) => gone).length - sales.length };
}

describe('modules that go to a company and away from it', () => {
  it('are the same ones for everybody in the end, and paid for', async () => {
    const seeds = env.PROPERTY_SEED ? [Number(env.PROPERTY_SEED)] : Array.from({ length: RUNS }, (_, i) => i + 1);
    const seen = { sold: 0, left: 0 };
    for (const seed of seeds) {
      try {
        const { sold, left } = await story(seed);
        seen.sold += sold;
        seen.left += left;
      } catch (e) {
        throw Object.assign(e as Error, { message: `PROPERTY_SEED=${seed}: ${(e as Error).message}` });
      }
      endGames();
      beginGames();
    }
    if (seeds.length >= 10) expect(seen.sold).toBeGreaterThan(seeds.length / 4);
    if (seeds.length >= 40) expect(seen.left, JSON.stringify(seen)).toBeGreaterThan(0);
  }, 300_000);
});
