// marketBoard.ts: opening the board, listing, changing and ending something on it, what is kept on the
// player's own computer, what others do to it, and who is not shown.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MOST_A_WEEK, MOST_OPEN, entryKey, priceOf, type Terms } from './market';
import { Game, allHear, beginGames, endGames, pass, skip } from './marketTestKit';

const DAY = 24 * 60 * 60_000;
const TERMS: Terms = {
  side: 'sell', good: 'iron', units: 40, price: priceOf('copper', 1, 2), least: 10, region: 'planet-sovereign',
  place: { room: 'home-1', roomName: 'Cargo Bay', station: 'welcome-1', stationName: 'Furlong Station' },
};

let ann: Game;
let ben: Game;
beforeEach(async () => {
  beginGames();
  ann = await Game.make('Ann');
  ben = await Game.make('Ben', [ann]);
});
afterEach(() => {
  for (const game of [ann, ben]) game.run(() => game.market.closeBoard());
  endGames();
});

const open = (game: Game): Promise<void> => game.run(() => game.market.openBoard());
const list = (game: Game, terms: Partial<Terms> = {}, days = 7) => game.run(() => game.market.listOnBoard({ ...TERMS, ...terms }, days));
const idOf = (result: { ok: boolean; id?: string }): string => {
  expect(result).toMatchObject({ ok: true });
  return result.id!;
};
const shown = (game: Game) => game.run(() => game.market.boardView()?.listings.map(({ name, units }) => `${name} ${units}`) ?? null);
/** They change their last word on one. */
const change = (game: Game, id: string, terms: Partial<Terms> = {}, days = 7) => game.run(() => game.market.relist(game.market.myEntries().find((entry) => entry.id === id)!, { ...TERMS, ...terms }, days));
/** What of each of this player's own listings counts. */
const states = (game: Game): string[] => game.run(() => game.market.myEntries().map(({ state }) => state));

describe("the market's board", () => {
  it('shows what others list once it is open, with who listed it and where', async () => {
    expect([shown(ben), ben.run(() => ben.market.boardState())]).toEqual([null, 'idle']);
    await Promise.all([open(ann), open(ben)]);
    expect([shown(ben), ben.run(() => ben.market.boardState())]).toEqual([[], 'live']);
    let told = 0;
    ben.run(() => ben.market.onBoardChange(() => { told++; }));
    idOf(list(ann));
    await allHear([ann, ben]);
    expect([shown(ann), shown(ben)]).toEqual([['Ann 40'], ['Ann 40']]);
    expect(told).toBeGreaterThan(0);
    const [listing] = ben.run(() => ben.market.boardView()!.listings);
    expect(listing).toMatchObject({ seller: ann.key, good: 'iron', price: { good: 'copper', pay: 1, for: 2 }, place: TERMS.place, region: 'planet-sovereign' });
    expect(states(ben)).toEqual([]);
  });

  it('has what was listed while it was closed, or before a reload, as soon as it is open', async () => {
    idOf(list(ann));
    expect([ann.entries.size, states(ann)]).toEqual([0, ['open']]);
    ann.reload();
    await open(ann);
    await pass(100);
    expect([ann.entries.size, shown(ann)]).toEqual([1, ['Ann 40']]);
  });

  it('📋 has what else a player says of something in the order in which it was said, by whichever clocks', async () => {
    await open(ann);
    const said = (after: number, last?: { id: string; rev: number; from: number }): number => {
      ann.run(() => ann.market.tellBoard({ brings: { owner: ben.key, sent: 1 } }, { after, last }));
      return ann.run(() => Math.max(...ann.market.myEntries().map(({ from }) => from)));
    };
    const now = Date.now();
    expect(said(0)).toBe(now);
    expect(said(now + 60_000)).toBe(now + 60_001);
    // Her own last word was signed by a clock that was ahead.
    expect(said(0, { ...ann.run(() => ann.market.myEntries()[0]!), from: now + 120_000 })).toBe(now + 120_001);
    // A clock that is hours ahead has the last word for that long, or everybody's would run away with it.
    expect(said(now + 9 * 60 * 60_000)).toBe(now + 60 * 60_000);
  });

  it('has what is left on a listing once some of it was sold, until the same day, and only if nobody changed it since', async () => {
    const id = idOf(list(ann));
    const left = (rev: number, units: number, sold = 40 - units) => ann.run(() => ann.market.relistLeft({ id, rev }, units, sold));
    const last = () => ann.run(() => ann.market.myEntries())[0]!;
    // (Without the board nobody knows whether that is the last word on it.)
    expect([left(1, 20), ann.run(() => ann.market.endListing(id, 'sold', 1))]).toMatchObject([{ ok: false }, { ok: false }]);
    await open(ann);
    const { until } = last();
    await pass(60 * 60_000);
    expect([left(2, 20), left(1, 0), last().rev]).toMatchObject([{ ok: false }, { ok: false }, 1]);
    expect(left(1, 20)).toEqual({ ok: true, id });
    expect(last()).toMatchObject({ rev: 2, units: 20, sold: 20, until, state: 'open' });
    expect(left(1, 10)).toMatchObject({ ok: false });
    expect(ann.run(() => ann.market.endListing(id, 'sold', 1))).toMatchObject({ ok: false });
    expect(ann.run(() => ann.market.endListing(id, 'sold', 2))).toEqual({ ok: true, id });
    expect([left(3, 10), last().state]).toMatchObject([{ ok: false }, 'sold']);
    // Nor once its day has come.
    const other = idOf(list(ann));
    await skip(8 * DAY);
    expect(ann.run(() => ann.market.relistLeft({ id: other, rev: 1 }, 20, 20))).toMatchObject({ ok: false });
  });

  it('changes a listing and ends it, and every game follows', async () => {
    await Promise.all([open(ann), open(ben)]);
    const id = idOf(list(ann));
    await allHear([ann, ben]);
    expect(change(ann, id, { units: 20 }, 3)).toEqual({ ok: true, id });
    await allHear([ann, ben]);
    expect([shown(ben), ben.entries.size]).toEqual([['Ann 20'], 1]);
    // (Where it is and of what, its units are counted: that stays.)
    for (const other of [{ good: 'ice' as const }, { place: { ...TERMS.place, room: 'attic' } }]) expect(change(ann, id, other)).toMatchObject({ ok: false });
    // What was sold of it is known to every revision from then on.
    ann.run(() => ann.market.relistLeft({ id, rev: 2 }, 14, 6));
    // (They had pressed CHANGE before that, and go by what there was then.)
    expect(ann.run(() => ann.market.relist({ id, rev: 2 }, TERMS, 3))).toMatchObject({ ok: false });
    change(ann, id, { units: 20 });
    expect(ann.run(() => ann.market.myEntries())[0]).toMatchObject({ rev: 4, units: 20, sold: 6 });
    expect(ann.run(() => ann.market.endListing(id, 'sold'))).toEqual({ ok: true, id });
    await allHear([ann, ben]);
    // The note that it is over stays, so that it never comes back.
    expect([shown(ann), shown(ben), ben.entries.size, states(ann)]).toEqual([[], [], 1, ['sold']]);
    for (const again of [change(ann, id), ann.run(() => ann.market.endListing(id, 'back'))]) expect(again).toMatchObject({ ok: false });
    // Eight days later it goes, too, once two others say what day it is.
    await skip(8 * DAY + 60_000);
    const cleo = await Game.make('Cleo', [ann, ben]);
    idOf(list(ann));
    await allHear([ann, ben, cleo]);
    expect([shown(ben), ben.entries.size]).toEqual([['Ann 40'], 2]);
    await open(cleo);
    idOf(list(cleo));
    await allHear([ann, ben, cleo]);
    expect([shown(ben)?.sort(), ben.entries.size]).toEqual([['Ann 40', 'Cleo 40'], 2]);
    // …and Ann's game does not put it back.
    let written = 0;
    ann.node.on('update', () => { written++; });
    await skip(11 * 60_000);
    await allHear([ann, ben, cleo]);
    expect(written).toBe(0);
    cleo.run(() => cleo.market.closeBoard());
  });

  it('📮 keeps to the one crate that was sent, and to whom they ask, as a listing changes', async () => {
    await open(ann);
    const mine = () => ann.run(() => ann.market.myListings());
    const asks = ben.key;
    const [sent, asked] = [idOf(list(ann, { sent: 5 })), idOf(list(ann, { side: 'want', asks }))];
    const about = (id: string) => mine().find((one) => one.id === id)!;
    expect([about(sent).sent, about(asked).asks]).toEqual([5, asks]);
    expect([change(ann, sent), change(ann, sent, { sent: 6 })]).toMatchObject([{ ok: false, error: expect.stringContaining('LIST ANYTHING ELSE ANEW') }, { ok: false }]);
    expect(change(ann, sent, { sent: 5, units: 30 })).toMatchObject({ ok: true });
    expect(ann.run(() => ann.market.relistLeft(about(sent), 20, 10))).toMatchObject({ ok: true });
    expect(about(sent)).toMatchObject({ sent: 5, units: 20, sold: 10, rev: 3 });
    // What is over is none of theirs any more.
    ann.run(() => ann.market.endListing(asked, 'back'));
    expect(mine().map(({ id }) => id)).toEqual([sent]);
    await skip(8 * DAY);
    expect([mine(), ann.run(() => ann.market.myEntries()).length]).toEqual([[], 2]);
  });

  it('says what is wrong with a listing, and has room for so many of each player', async () => {
    await open(ann);
    expect(list(ann, { units: 41 })).toEqual({ ok: false, error: 'AT THAT PRICE IT GOES IN LOTS OF 2.' });
    for (const days of [0, -1, 7.5, NaN]) expect(list(ann, {}, days)).toMatchObject({ ok: false, error: expect.stringContaining('7 DAYS') });
    const ids = Array.from({ length: MOST_OPEN }, () => idOf(list(ann, {}, 1)));
    expect(list(ann)).toMatchObject({ ok: false, error: expect.stringContaining('20 LISTINGS') });
    expect(change(ann, ids[0]!, {}, 2)).toMatchObject({ ok: true });
    ann.run(() => ann.market.endListing(ids[1]!, 'back'));
    idOf(list(ann));
    expect(list(ann)).toMatchObject({ ok: false });
    // The others ended by themselves, and make room for as many again.
    await skip(DAY + 1);
    for (let i = 0; i < MOST_OPEN - 2; i++) idOf(list(ann, { units: 2 * i + 10 }, 1));
    expect(list(ann)).toMatchObject({ ok: false });
    await pass(1_000);
    expect(shown(ann)).toHaveLength(MOST_OPEN);
  });

  it('has what goods went for, by the seller’s word alone, and not of who is blocked', async () => {
    await Promise.all([open(ann), open(ben)]);
    const deal = { good: 'iron' as const, units: 10, against: 'copper' as const, cost: 5, at: Date.now() };
    const sales = (game: Game) => game.run(() => game.market.salesOf('copper', 'iron').map(({ units, cost }) => [units, cost]));
    ann.run(() => ann.market.tellSale('abcdefghijkl', 'one-sale', deal));
    // (It is one sale, whichever of a seller's computers tells of it.)
    ann.run(() => ann.market.tellSale('abcdefghijkl', 'one-sale', deal));
    ann.run(() => ann.market.tellSale('no listing', 'one-sale', deal));
    await allHear([ann, ben]);
    const [[key, line]] = [...ben.sales.entries()] as Array<[string, object]>;
    expect([ann, ben].map(sales)).toEqual([[[10, 5]], []]);
    await pass(10);
    expect([sales(ben), ben.run(() => [ben.market.wentFor('iron'), ben.market.wentFor('ice')])]).toEqual([[[10, 5]], [['copper'], []]]);
    // What somebody else writes as hers is gone as soon as anybody looks at it.
    ben.sales.set(key.replace('one-sale', 'two-sale'), { ...line, no: 'two-sale', cost: 500 });
    sales(ben);
    await pass(10);
    expect([sales(ben), [...ben.sales.keys()]]).toEqual([[[10, 5]], [key]]);
    const { setBlocked } = await ben.run(() => import('./chatRooms'));
    ben.run(() => setBlocked(ann.key, true));
    expect(sales(ben)).toEqual([]);
    // Nor does it show that iron went for copper, where all of that is Ann's.
    ben.run(() => ben.market.tellSale('abcdefghijkl', 'some-ice', { ...deal, against: 'ice' }));
    expect([ben, ann].map((game) => game.run(() => game.market.wentFor('iron')))).toEqual([['ice'], ['copper']]);
  });

  it('hears of a sale once it is open, also after the game was closed', async () => {
    const deal = { good: 'oxygen' as const, units: 100, against: 'water' as const, cost: 10, at: Date.now() };
    ann.run(() => ann.market.tellSale('abcdefghijkl', 'one-sale', deal));
    expect([ann.sales.size, ann.run(() => ann.market.toldOf('abcdefghijkl', 'water'))]).toEqual([0, null]);
    ann.reload();
    await open(ann);
    await pass(16_000);
    expect(ann.run(() => ann.market.salesOf('water', 'oxygen'))).toEqual([expect.objectContaining({ ...deal, seller: ann.key, no: 'one-sale' })]);
    expect([ann.kept.get('ssf-market-untold'), ...(['water', 'ice'] as const).map((against) => ann.run(() => ann.market.toldOf('abcdefghijkl', against)))]).toEqual([undefined, { units: 100, cost: 10 }, { units: 100, cost: 0 }]);
  });

  it('lets no made up sales take the place of real ones', async () => {
    // (Two others say what day it is.)
    const cleo = await Game.make('Cleo', [ann, ben]);
    await Promise.all([ann, ben, cleo].map(open));
    for (const game of [ann, ben, cleo]) idOf(list(game));
    await allHear([ann, ben, cleo]);
    const deal = { good: 'iron' as const, units: 10, against: 'copper' as const, cost: 5, at: Date.now() };
    for (const no of ['one-sale', 'two-sale']) ann.run(() => ann.market.tellSale('abcdefghijkl', no, deal));
    const [real] = [...ann.sales.keys()];
    for (let i = 0; i < 155; i++) {
      const no = String(i).padStart(8, '0');
      ben.sales.set(real.replace('one-sale', no), { ...(ann.sales.get(real) as object), no, at: deal.at + 1 });
    }
    await allHear([ann, ben, cleo]);
    expect([[...ann.sales.keys()].sort(), ben.sales.size]).toEqual([[real, real.replace('one-sale', 'two-sale')], 2]);
    // Of real ones the newest hundred stay, though Ann's game isn't there to see to it.
    for (let i = 0; i < 155; i++) ann.run(() => ann.market.tellSale('abcdefghijkl', String(i).padStart(8, '0'), { ...deal, at: deal.at - 1_000 * i }));
    ann.run(() => ann.market.closeBoard());
    await allHear([ben, cleo, ann]);
    expect([ben, cleo].map(({ sales }) => [sales.size, [...sales.keys()].every((key) => /two-sale|one-sale|000000/.test(key))])).toEqual([[100, true], [100, true]]);
  }, 20_000);

  it('lists anew what has seen its last day, as nobody may have told its seller yet that some was sold', async () => {
    await Promise.all([open(ann), open(ben)]);
    const id = idOf(list(ann, {}, 1));
    await skip(DAY + 1);
    const again = change(ann, id, { units: 38 }, 2);
    expect([again.ok, idOf(again) === id, states(ann).sort()]).toEqual([true, false, ['back', 'open']]);
    await allHear([ann, ben]);
    expect(shown(ben)).toEqual(['Ann 38']);
  });

  it('keeps every note of what a player ended in a week, and so has an end to how much they list', async () => {
    await open(ann);
    for (let i = 0; i < MOST_A_WEEK; i++) ann.run(() => ann.market.endListing(idOf(list(ann)), 'sold'));
    expect(list(ann)).toEqual({ ok: false, error: 'YOU LISTED 100 THINGS IN A WEEK. TRY AGAIN TOMORROW.' });
    await pass(1_000);
    expect([ann.entries.size, states(ann).length]).toEqual([MOST_A_WEEK, MOST_A_WEEK]);
    await skip(7 * DAY);
    idOf(list(ann));
  });

  it('changes a listing only once it is read, so that the change comes after all that were made elsewhere', async () => {
    const there = await Game.make('Ann', [ann, ben], ann);
    await Promise.all([open(ann), open(there)]);
    const id = idOf(list(ann));
    await allHear([ann, ben, there]);
    there.run(() => there.market.closeBoard());
    for (const units of [30, 32]) change(ann, id, { units });
    await allHear([ann, ben, there]);
    const fewer = () => change(there, id, { units: 20 });
    expect(fewer()).toEqual({ ok: false, error: 'THE BOARD IS NOT OPEN YET.' });
    const opening = open(there);
    expect(fewer()).toMatchObject({ ok: false });
    await opening;
    await pass(100);
    expect([shown(there), fewer()]).toEqual([['Ann 32'], { ok: true, id }]);
    await allHear([ann, ben, there]);
    expect([shown(ann), shown(there)]).toEqual([['Ann 20'], ['Ann 20']]);
    there.drop!();
    await pass(1);
    expect(fewer()).toMatchObject({ ok: false });
    there.run(() => there.market.closeBoard());
  });

  it('puts back what others took off it, or wrote over, but not for ever', async () => {
    await Promise.all([open(ann), open(ben)]);
    idOf(list(ann));
    await allHear([ann, ben]);
    const [key] = ben.entries.keys();
    ben.entries.delete(key!);
    await allHear([ann, ben]);
    expect(shown(ben)).toEqual(['Ann 40']);
    ben.entries.set(key!, { junk: true });
    await allHear([ann, ben]);
    // Not at once again: whoever goes on with that would keep both busy.
    expect([shown(ben), ben.entries.size]).toEqual([[], 0]);
    await pass(10 * 60_000);
    await allHear([ann, ben]);
    expect(shown(ben)).toEqual(['Ann 40']);
    // Nothing at all under its key, which is there all the same, is no better.
    ben.entries.set(key!, undefined);
    await allHear([ann, ben]);
    expect(ben.entries.size).toBe(0);
    await pass(10 * 60_000);
    await allHear([ann, ben]);
    expect(shown(ben)).toEqual(['Ann 40']);
  });

  it('has what a player lists or ends just before they close it', async () => {
    await open(ann);
    const ids = [1, 2, 3].map((n) => idOf(list(ann, { units: 2 * n + 10 })));
    ann.run(() => ann.market.closeBoard());
    expect(ann.entries.size).toBe(3);
    // Nothing of it is read yet as it is opened again.
    await ann.run(async () => {
      await ann.market.openBoard();
      expect(ann.market.boardUnread()).toBeGreaterThan(0);
      ann.market.endListing(ids[0]!, 'sold');
      ann.market.closeBoard();
    });
    expect([...ann.entries.keys()]).toContain(`${ann.key}:${ids[0]}:over`);
  });

  it('takes nothing for a listing that its seller did not sign, and clears it away', async () => {
    await Promise.all([open(ann), open(ben)]);
    idOf(list(ann));
    await allHear([ann, ben]);
    const [entry] = [...ben.entries.values()] as [{ seller: string; id: string; rev: number; state: string }];
    for (const change of [{ rev: 2, units: 2 }, { rev: 3, state: 'sold' }, { rev: 4, sig: 'x' }, { rev: 5, seller: ben.key }]) {
      const forged = { ...entry, ...change };
      ben.entries.set(entryKey(forged), forged);
    }
    ben.entries.set('junk', 5);
    await allHear([ann, ben]);
    expect([shown(ann), shown(ben), ben.entries.size]).toEqual([['Ann 40'], ['Ann 40'], 1]);
  });

  it('looks again at what is written over while its signature is checked', async () => {
    await Promise.all([open(ann), open(ben)]);
    idOf(list(ann));
    const [[key, entry]] = [...ann.entries.entries()] as [[string, object]];
    ben.entries.set(key, entry);
    ben.entries.set(key, { ...entry, units: 2 });
    await pass(100);
    expect(shown(ben)).toEqual([]);
    // …and, as Ann is gone, clears away no listing of hers for the junk that was there before it.
    ann.run(() => ann.market.closeBoard());
    ben.entries.set(key, { junk: true });
    ben.entries.set(key, entry);
    idOf(list(ben, { units: 20 }));
    await pass(100);
    expect(shown(ben)?.sort()).toEqual(['Ann 40', 'Ben 20']);
  });

  it('does not put back what everybody clears away', async () => {
    const cleo = await Game.make('Cleo', [ann, ben]);
    const games = [ann, ben, cleo];
    await Promise.all(games.map(open));
    // Ann's clock was some months ahead when she listed it, and is put right. Cleo, who only looks,
    // has the word of two others on the time, and Ann that of one.
    ann.ahead = 100 * DAY;
    idOf(list(ann));
    ann.ahead = 0;
    for (const game of [ann, ben]) idOf(list(game));
    await allHear(games);
    expect([shown(ann)?.sort(), ann.entries.size]).toEqual([['Ann 40', 'Ben 40'], 2]);
    let written = 0;
    ann.node.on('update', () => { written++; });
    for (let i = 0; i < 3; i++) {
      await skip(11 * 60_000);
      await allHear(games);
    }
    expect([written, ben.entries.size]).toEqual([0, 2]);
    cleo.run(() => cleo.market.closeBoard());
  });

  it('has one word on what a player lists at two computers, and what was ended at one stays so', async () => {
    const there = await Game.make('Ann', [ann, ben], ann);
    expect(there.key).toBe(ann.key);
    const games = [ann, ben, there];
    await Promise.all(games.map(open));
    const [id, other] = [idOf(list(ann)), idOf(list(there, { units: 20 }))];
    await allHear(games);
    for (const game of games) expect(shown(game)?.sort()).toEqual(['Ann 20', 'Ann 40']);
    expect([states(ann), states(there)]).toEqual([['open', 'open'], ['open', 'open']]);
    // One is ended here, and changed there before that has heard of it.
    ann.run(() => ann.market.endListing(id, 'sold'));
    await pass(100);
    for (const units of [30, 32]) change(there, id, { units });
    await allHear(games);
    for (const game of games) expect([shown(game), game.entries.size]).toEqual([['Ann 20'], 2]);
    expect([states(ann).sort(), states(there).sort()]).toEqual([['open', 'sold'], ['open', 'sold']]);
    // The first computer ends what was listed at the second one.
    ann.run(() => ann.market.endListing(other, 'back'));
    await allHear(games);
    expect([shown(ben), states(there).sort()]).toEqual([[], ['back', 'sold']]);
    // The board was lost altogether: what comes back of it is over all the same.
    for (const key of [...ben.entries.keys()]) ben.entries.delete(key);
    await allHear(games);
    expect([shown(ben), ben.entries.size]).toEqual([[], 2]);
    there.run(() => there.market.closeBoard());
  });

  it('shows nothing of players who are blocked', async () => {
    await Promise.all([open(ann), open(ben)]);
    idOf(list(ann));
    idOf(list(ben, { units: 20 }));
    await allHear([ann, ben]);
    expect(shown(ben)).toHaveLength(2);
    ben.kept.set('ssf-chat-blocked', JSON.stringify([ann.key]));
    expect([shown(ben), shown(ann)?.length]).toEqual([['Ben 20'], 2]);
    // (It is the same view until something changes, as those who show it go by that.)
    const view = () => ben.run(() => ben.market.boardView());
    expect(view()).toBe(view());
    ben.kept.set('ssf-chat-blocked', JSON.stringify([ann.key, ben.key]));
    expect(shown(ben)).toEqual([]);
    ben.kept.set('ssf-chat-blocked', JSON.stringify([ann.key]));
    // It is on the board for all the others.
    await allHear([ann, ben]);
    expect(ben.entries.size).toBe(2);
  });

  it('is offline once the link to the node is gone, and has it all again when it is opened again', async () => {
    await open(ann);
    idOf(list(ann));
    await pass(100);
    ann.drop!();
    await pass(1);
    expect(ann.run(() => [ann.market.boardState(), ann.market.boardError(), ann.market.boardView()])).toEqual(['offline', 'LINK LOST', null]);
    idOf(list(ann, { units: 20 }));
    await open(ann);
    await pass(100);
    expect(shown(ann)?.sort()).toEqual(['Ann 20', 'Ann 40']);
    // Without a node there is nothing to open.
    ann.run(() => {
      ann.market.closeBoard();
      ann.market.setBoardTransport(() => Promise.reject(new Error('no node on this computer')));
    });
    await open(ann);
    expect(ann.run(() => [ann.market.boardState(), ann.market.boardError()])).toEqual(['offline', 'NO NODE ON THIS COMPUTER']);
  });

  it('stays open for whoever wants it, and is looked for again a minute after its link was lost', async () => {
    const want = (): string => ann.run(() => {
      ann.market.wantBoard();
      return ann.market.boardState();
    });
    expect(want()).toBe('connecting');
    await pass(1);
    expect(want()).toBe('live');
    await pass(90_000);
    ann.drop!();
    await pass(1);
    expect(want()).toBe('connecting');
    await pass(1);
    ann.drop!();
    await pass(1);
    expect(want()).toBe('offline');
    await pass(59_000);
    expect(want()).toBe('offline');
    await pass(1_000);
    expect(want()).toBe('connecting');
    await pass(1);
    expect(want()).toBe('live');
  });

  it('knows whether the player has anything on it, or a note that something is over', async () => {
    const has = (): boolean => ann.run(() => ann.market.hasListed());
    expect(has()).toBe(false);
    const id = idOf(list(ann, {}, 1));
    expect(has()).toBe(true);
    ann.reload();
    expect(has()).toBe(true);
    // It was taken back without a link: the others are still to hear of it, once there is one.
    ann.run(() => ann.market.endListing(id, 'back'));
    expect(has()).toBe(true);
    await skip(7 * DAY - 1);
    expect(has()).toBe(true);
    await skip(1);
    expect(has()).toBe(false);
  });

  it('that is closed while it opens stays closed', async () => {
    const opening = open(ann);
    ann.run(() => ann.market.closeBoard());
    await opening;
    expect(ann.run(() => ann.market.boardState())).toBe('idle');
    await open(ann);
    expect(ann.run(() => ann.market.boardState())).toBe('live');
  });
});
