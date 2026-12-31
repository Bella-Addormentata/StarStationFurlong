// deliverHere.ts and marketAsks.ts: a buyer who is far away asks for something, its seller sends it, somebody brings
// it, and its price goes along.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Trader, some } from './dealTestKit';
import { allHear, beginGames, endGames, pass } from './marketTestKit';
import type { Listing } from './market';
import type { SomeOre } from './ore';

let ann: Trader;
let ben: Trader;
let cyd: Trader;
beforeEach(async () => {
  beginGames();
  ann = (await Trader.make('Ann')).enter('store');
  ben = (await Trader.make('Ben', [ann])).enter('haven');
  cyd = (await Trader.make('Cyd', [ann, ben])).enter('store');
  for (const one of [ann, ben, cyd]) await one.as(() => one.game.market.openBoard());
});
afterEach(() => {
  for (const one of [ann, ben, cyd]) one.as(() => one.game.market.closeBoard());
  endGames();
});

/** All of them hear of what is on the board, and those who are in the same room of what is there. */
async function round(): Promise<void> {
  for (let i = 0; i < 2; i++) {
    for (const one of [ann, ben, cyd]) one.tend();
    await allHear([ann, ben, cyd].map((one) => one.game));
    for (const one of [ann, ben, cyd]) for (const other of [ann, ben, cyd]) if (one !== other && one.room === other.room) one.meet(other);
    await pass(1_000);
  }
}
const words = ({ units, good, price, least, sent, asks, place }: Listing): string =>
  `${units} ${good} for ${price.pay} ${price.good} each ${price.for}, from ${least}, at ${place.room}${sent ? ' by crate' : ''}${asks ? ', asked' : ''}`;
/** What somebody has listed, and what anybody sees of that. */
const lists = (one: Trader): string[] => one.as(() => one.game.market.myListings().map(words).sort());
const sees = (one: Trader): string[] => one.as(() => (one.game.market.boardView()?.listings ?? []).map(words).sort());
/** Ben asks for so many units of what is for sale of this good. */
const ask = (units: number, good = 'iron') => ben.as(({ asks }) => asks.askFor(ben.game.market.boardView()!.listings.find((one) => one.good === good && one.side === 'sell')!, units));
const asked = (id: string) => ann.as(({ deliver, cratesDoc }) => deliver.askedAt(cratesDoc.crateOf(id)!));
const send = (id: string, room: string | null): string => ann.as(({ deliver }) => deliver.sendWithPrice(id, room === null ? null : { station: room, room, name: room }));
const news = (one: Trader, now?: number): string[] => one.as(({ asks, deal }) => asks.tendAsks(deal.isSoldHere, now).map(asks.askWords));
const paid = (one: Trader) => some(one.as(({ deal }) => deal.paidHere()));

describe('BRING IT TO ME', () => {
  it('has the seller send a crate, for sale where the buyer is, once somebody has brought it', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 30, against: 'copper', pay: 1, each: 2 });
    await round();
    expect(ask(10)).toMatchObject({ ok: true });
    await round();
    expect(sees(cyd)).toEqual(['10 iron for 1 copper each 2, from 2, at haven, asked', '30 iron for 1 copper each 2, from 2, at store']);
    expect([news(ann), news(ann), news(ben)]).toEqual([['📮 Ben asks you to send 10 iron ore to a room, for 5 copper ore. You do that at what it is in, in store.'], [], []]);
    expect(asked(crate).map(({ ask: { units, name }, place }) => [units, name, place.room])).toEqual([[10, 'Ben', 'haven']]);

    // It is sold there from now on, and not here, though it hasn't left yet.
    expect(send(crate, 'haven')).toBe('');
    await round();
    expect([lists(ann), ann.offers(crate), cyd.offers(crate), asked(crate)]).toEqual([['30 iron for 1 copper each 2, from 2, at haven by crate'], [], [], []]);
    expect(news(ben)).toEqual(['📮 Ann has sent what you asked for: 30 iron ore. It is on its way to a room, or there already.']);

    // Cyd takes it along, and Ann is gone.
    ann.enter('elsewhere');
    const { id, came, got } = await cyd.bring(crate, 'haven');
    expect([came, got]).toEqual([true, {}]);
    // Ben, who is there, can buy it as soon as it stands there.
    ben.tend();
    expect([(ben.meet(cyd), ben.offers(id)), (ben.tend(), ben.offers(id))]).toEqual([[], ['30 iron for 1 copper each 2, buys 0']]);
    await round();
    expect(news(ben)).toEqual(['📮 Ann has sent what you asked for: 30 iron ore. It is here, and you can buy it now.']);
    ben.carry({ copper: 9 });
    expect([ben.offers(id), cyd.offers(id)]).toEqual([['30 iron for 1 copper each 2, buys 18'], ['30 iron for 1 copper each 2, buys 0']]);
    expect(await ben.buy(id, 10)).toMatchObject({ got: { iron: 10 }, paid: { copper: 5 } });
    expect([ben.pack(), lists(ben)]).toEqual([{ iron: 10, copper: 4 }, []]);

    // Ann comes by for what was paid, and what is left stays for sale.
    ann.enter('haven');
    for (let i = 0; i < 3; i++) await round();
    expect([paid(ann), lists(ann), ben.offers(id)]).toEqual([{ copper: 5 }, ['20 iron for 1 copper each 2, from 2, at haven by crate'], ['20 iron for 1 copper each 2, buys 8']]);
  });

  it('leaves for sale here what is in other crates', async () => {
    const [crate] = [ann.crate({ iron: 30 }), ann.crate({ iron: 21 })];
    ann.list({ good: 'iron', units: 50, against: 'copper', pay: 1, each: 5, least: 10 });
    await round();
    send(crate, 'haven');
    expect(lists(ann)).toEqual(['20 iron for 1 copper each 5, from 10, at store', '30 iron for 1 copper each 5, from 10, at haven by crate']);
    // Of the other 21 no more than 20 are listed, and then nothing is left here.
    const other = ann.as(({ cratesDoc }) => cratesDoc.crates().find(({ id }) => id !== crate)!.id);
    send(other, 'moon');
    expect(lists(ann)).toEqual(['20 iron for 1 copper each 5, from 10, at moon by crate', '30 iron for 1 copper each 5, from 10, at haven by crate']);
  });

  it('takes along no more than was listed, and all that goes in lots of what is in it, however little that is', async () => {
    const [big, small] = [ann.crate({ iron: 40, ice: 9 }), ann.crate({ silica: 7 })];
    ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 5 });
    ann.list({ good: 'ice', units: 8, against: 'copper', pay: 3, each: 4 });
    await round();
    send(big, 'haven');
    expect(lists(ann)).toEqual(['20 iron for 1 copper each 5, from 5, at haven by crate', '8 ice for 3 copper each 4, from 4, at haven by crate']);
    // The seller lets no less than 10 go, and there are only 7 in this one: then it is all of those.
    ann.crate({ silica: 20 });
    ann.list({ good: 'silica', units: 26, against: 'copper', pay: 1, each: 2, least: 10 });
    await round();
    send(small, 'haven');
    expect(lists(ann).filter((one) => one.includes('silica'))).toEqual(['20 silica for 1 copper each 2, from 10, at store', '6 silica for 1 copper each 2, from 6, at haven by crate']);
    // Of 14 there are 4 left here then, and that is less than the seller lets go: nobody buys those.
    const copper = ann.crate({ copper: 10 });
    ann.crate({ copper: 4 });
    ann.list({ good: 'copper', units: 14, against: 'ice', pay: 1, each: 2, least: 10 });
    await round();
    send(copper, 'haven');
    expect(lists(ann).filter((one) => one.includes('copper for'))).toEqual(['10 copper for 1 ice each 2, from 10, at haven by crate']);
  });

  it('is for sale here again once it goes nowhere, and somewhere else once it goes there', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 30, against: 'copper', pay: 1, each: 2 });
    await round();
    send(crate, 'haven');
    // (Once more is nothing new.)
    const is = () => ann.as(() => ann.game.market.myListings().map(({ id, rev }) => `${id} ${rev}`));
    const was = is();
    send(crate, 'haven');
    expect(is()).toEqual(was);
    send(crate, 'moon');
    await round();
    expect([lists(ann), sees(ben)]).toEqual([['30 iron for 1 copper each 2, from 2, at moon by crate'], ['30 iron for 1 copper each 2, from 2, at moon by crate']]);
    send(crate, null);
    await round();
    expect([lists(ann), cyd.offers(crate)]).toEqual([['30 iron for 1 copper each 2, from 2, at store'], ['30 iron for 1 copper each 2, buys 0']]);
    // Its owner takes some of it out on the way: only the rest goes on, and nothing is left where it was to go.
    send(crate, 'haven');
    const all = { left: () => Infinity, editsRoom: () => true };
    await ann.as(({ cratesHere, ore }) => cratesHere.moveCargo(crate, 'out', 'iron', 20, { ...all, back: ore.noOre() }));
    send(crate, 'moon');
    expect(lists(ann)).toEqual(['10 iron for 1 copper each 2, from 2, at moon by crate']);
    send(crate, null);
    expect(lists(ann)).toEqual(['10 iron for 1 copper each 2, from 2, at store']);
    // What nobody has listed is sent as it is.
    const other = ann.crate({ silica: 9 });
    send(other, 'moon');
    expect(lists(ann)).toEqual(['10 iron for 1 copper each 2, from 2, at store']);
  });

  it('is sold nowhere but where it was sent', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 30, against: 'copper', pay: 1, each: 2 });
    await round();
    send(crate, 'haven');
    await round();
    // Cyd sets it down on the way, and takes it up again.
    const { id, came } = await cyd.bring(crate, 'moon');
    ben.enter('moon');
    ben.carry({ copper: 20 });
    await round();
    expect([came, cyd.offers(id), ben.offers(id)]).toEqual([false, [], []]);
    const there = await cyd.bring(id, 'haven');
    ben.enter('haven');
    await round();
    expect(ben.offers(there.id)).toEqual(['30 iron for 1 copper each 2, buys 30']);
    // …and once more, as it stands in the way: then it is not for sale until it is there again.
    expect(await cyd.lift(there.id)).toBe(null);
    await round();
    expect(ben.offers(there.id)).toEqual([]);
    const again = await cyd.setDown();
    await round();
    expect(ben.offers(again.id)).toEqual(['30 iron for 1 copper each 2, buys 30']);
    // Its owner has something else in mind with it: with that it is over.
    await pass(60_000);
    ann.enter('haven');
    await round();
    expect(await ann.lift(again.id)).toBe(null);
    ann.tend();
    const home = await ann.enter('store').setDown();
    await round();
    expect([lists(ann), ann.offers(home.id)]).toEqual([[], []]);
  });

  it('is out of that one crate alone, whatever else the seller has there', async () => {
    const crate = ann.crate({ iron: 10 });
    ann.list({ good: 'iron', units: 10, against: 'copper', pay: 1, each: 1 });
    await round();
    send(crate, 'haven');
    await round();
    const { id } = await cyd.bring(crate, 'haven');
    ann.enter('haven');
    const other = ann.crate({ iron: 50 });
    ben.carry({ copper: 40 });
    await round();
    expect([ben.offers(id), ben.offers(other)]).toEqual([['10 iron for 1 copper each 1, buys 10'], []]);
    // The other goes on somewhere else, and has nothing to do with that. So has another one that was sent here.
    send(other, 'moon');
    expect(lists(ann)).toEqual(['10 iron for 1 copper each 1, from 1, at haven by crate']);
    send(other, null);
    ann.enter('store');
    const next = ann.crate({ iron: 7 });
    ann.list({ good: 'iron', units: 7, against: 'copper', pay: 2, each: 1 });
    await round();
    send(next, 'haven');
    await round();
    cyd.enter('store');
    await round();
    const came = await cyd.bring(next, 'haven');
    await round();
    expect([ben.offers(id), ben.offers(came.id)]).toEqual([['10 iron for 1 copper each 1, buys 10'], ['7 iron for 2 copper each 1, buys 7']]);
    expect(await ben.buy(came.id, 7)).toMatchObject({ got: { iron: 7 }, paid: { copper: 14 } });
    ann.enter('haven');
    await round();
    // Somebody bought all of it.
    expect(await ben.buy(id, 10)).toMatchObject({ got: { iron: 10 } });
    await round();
    expect([lists(ann), ben.offers(other), ben.inCrate(other)]).toEqual([[], [], { iron: 50 }]);
  });

  it('is no matter of those who ask for something else, or offer less, or who are the seller', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 30, against: 'copper', pay: 1, each: 2 });
    await round();
    const want = (one: Trader, pay: number, more: object = {}, room = 'haven') => one.as(({ market }) => one.game.market.listOnBoard(
      { side: 'want', good: 'iron', units: 4, price: market.priceOf('copper', pay, 4), least: 4, region: 'planet-sovereign', place: { room, roomName: '', station: '', stationName: '' }, asks: ann.key, ...more }, 3));
    want(ben, 1);
    want(ben, 2, { good: 'silica' });
    want(ben, 2, { asks: cyd.key });
    want(ben, 2, {}, 'store');
    want(ann, 2);
    await round();
    expect([asked(crate), news(ann)]).toEqual([[], []]);
    want(cyd, 2);
    want(ben, 2);
    await round();
    const at = Date.now();
    expect([asked(crate).map(({ ask: { name } }) => name).sort(), news(ann)]).toEqual([['Ben', 'Cyd'], [
      '📮 You are asked to send 2 things that you have for sale. MINE says who asks and where it goes, in MARKET on a computer desk.']]);
    // Whoever asks within a minute from then is told of after that.
    want(cyd, 2, { units: 8 });
    await round();
    expect([asked(crate).length, news(ann, at + 59_000), news(ann, at + 60_000), news(ann, at + 200_000)]).toEqual([3, [], ['📮 Cyd asks you to send 8 iron ore to a room, for 4 copper ore. You do that at what it is in, in store.'], []]);
    // Nobody but its owner sends it, whoever asks.
    cyd.as(({ deliver }) => deliver.sendWithPrice(crate, { station: 'haven', room: 'haven', name: 'Haven' }));
    expect([lists(cyd).length, sees(cyd).some((one) => one.includes('by crate'))]).toEqual([2, false]);
  });

  it('is asked for until just that has been sent there, and is where they said it is', async () => {
    const [iron, more, ice] = [ann.crate({ iron: 20 }), ann.crate({ iron: 30 }), ann.crate({ ice: 9 })];
    ann.list({ good: 'iron', units: 50, against: 'copper', pay: 1, each: 2 });
    ann.list({ good: 'ice', units: 9, against: 'copper', pay: 1, each: 1 });
    await round();
    const theirs = { room: 'haven', roomName: 'Hall', station: 'bens-dock', stationName: 'Haven' };
    ben.as(({ market }) => ben.game.market.listOnBoard({ side: 'want', good: 'iron', units: 10, price: market.priceOf('copper', 1, 2), least: 2, region: 'planet-sovereign', place: theirs, asks: ann.key }, 3));
    await round();
    // Something else goes there, and the same goes somewhere else.
    send(ice, 'haven');
    send(iron, 'moon');
    await round();
    expect([asked(more).length, news(ben)]).toEqual([1, []]);
    send(iron, null);
    send(iron, 'haven');
    await round();
    expect([asked(more), news(ben).length]).toEqual([[], 1]);
    // (Ben's game has other names for that than Ann's.)
    const { place } = ann.as(() => ann.game.market.myListings()).find(({ good, sent }) => good === 'iron' && sent)!;
    expect([place.room, place.roomName, place.station]).toEqual(['haven', 'Hall', 'bens-dock']);
  });

  it('is said to go without its price where the board has no more room for the seller', async () => {
    const crate = ann.crate({ iron: 30, silica: 10 });
    for (const good of ['iron', 'silica'] as const) ann.list({ good, units: 10, against: 'copper', pay: 1, each: 1 });
    for (let i = 0; i < 18; i++) ann.as(({ market }) => ann.game.market.listOnBoard({ side: 'want', good: 'ice', units: 1, price: market.priceOf('copper', i + 1, 1), least: 1, region: 'planet-sovereign', place: { room: 'store', roomName: '', station: '', stationName: '' } }, 3));
    await round();
    // (What was for sale here is over with that, so there is room for it again.)
    expect(send(crate, 'haven')).toBe('');
    expect(lists(ann).filter((one) => one.includes('by crate'))).toHaveLength(2);
    // Now some of it stays for sale here, too.
    const here = ann.crate({ ice: 9 });
    ann.crate({ ice: 9 });
    ann.as(() => ann.game.market.endListing(ann.game.market.myListings().find(({ side }) => side === 'want')!.id, 'back'));
    ann.list({ good: 'ice', units: 18, against: 'copper', pay: 1, each: 1 });
    await round();
    expect(send(here, 'haven')).toContain('20 LISTINGS');
    expect([lists(ann).filter((one) => one.startsWith('9 ice')), ann.as(({ cratesDoc }) => cratesDoc.crateOf(here)!.label.to?.room)]).toEqual([['9 ice for 1 copper each 1, from 1, at store'], 'haven']);
  });
});

describe('the panel of a crate', () => {
  it('has who asks to pick from, also where no ferry calls, and sends it there', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 30, against: 'copper', pay: 1, each: 2 });
    await round();
    ask(10);
    await round();
    cyd.enter('haven');
    cyd.as(({ asks }) => asks.askFor(cyd.game.market.boardView()!.listings.find(({ side }) => side === 'sell')!, 4));
    await round();
    const moon = { station: 'moon', room: 'moon', name: 'Moon base' };
    const panel = (who: Trader, stops = [moon]) => who.as(({ deliverUI }) => deliverUI.sendingAt(crate, { stops: () => stops, left: () => Infinity }));
    const state = (who: Trader, of: ReturnType<typeof panel>) => who.as(({ cratesDoc }) => {
      const { stops, calls, asked: those, sells } = of.state(cratesDoc.crateOf(crate)!);
      return [stops.map(({ room }) => room), calls, those.map(({ ask: { name, units } }) => `${name} ${units}`), sells.map(words)];
    });
    const at = panel(ann);
    expect(state(ann, at)).toEqual([['moon', 'haven'], ['moon'], ['Ben 10', 'Cyd 4'], []]);
    // (The same, should a ferry call there; and what is asked is for nobody but its owner to see.)
    const theirs = panel(ann, [{ station: 'station:dock', room: 'haven', name: 'Haven' }]);
    expect(state(ann, theirs).slice(0, 2)).toEqual([['haven'], ['haven']]);
    cyd.enter('store');
    await round();
    expect(state(cyd, panel(cyd))).toEqual([['moon'], ['moon'], [], []]);
    const press = (what: string) => ann.as(() => at.press(what));
    for (const nothing of ['send:nowhere', 'for:nobody', 'send']) await press(nothing);
    expect(lists(ann)).toEqual(['30 iron for 1 copper each 2, from 2, at store']);
    await press('send:haven');
    expect([state(ann, at), at.refused()]).toEqual([[['moon', 'haven'], ['moon'], [], ['30 iron for 1 copper each 2, from 2, at haven by crate']].map((one, i) => (i === 0 ? ['moon'] : one)), '']);
    await press('send:');
    expect([state(ann, at)[2], lists(ann)]).toEqual([['Ben 10', 'Cyd 4'], ['30 iron for 1 copper each 2, from 2, at store']]);
  });
});

describe('🛢️ a gas can', () => {
  it('goes the same way, and is poured out where it was asked for', async () => {
    const can = ann.can({ oxygen: 600 });
    ann.list({ good: 'oxygen', units: 600, against: 'ice', pay: 1, each: 20 });
    await round();
    expect(ask(200, 'oxygen')).toMatchObject({ ok: true });
    await round();
    expect(asked(can).map(({ ask: { units } }) => units)).toEqual([200]);
    send(can, 'haven');
    ann.carry({ iron: 12 });
    // Whoever brings it gets something for that, out of Ann's pack.
    const pay = (iron: number) => ann.as(({ gasCanHere, ore }) => gasCanHere.payWithCan(can, ore.oreOf({ iron }), () => Infinity));
    expect([await pay(20), await pay(10), ann.pack(), ann.inCrate(can)]).toEqual(['gone', null, { iron: 2 }, { iron: 10, oxygen: 600 }]);
    await round();
    ann.enter('elsewhere');
    const { id, got } = await cyd.bring(can, 'haven');
    await round();
    expect([got, cyd.pack(), cyd.inCrate(id)]).toEqual([{ iron: 10 }, { iron: 10 }, { oxygen: 600 }]);
    const own = ben.can();
    ben.carry({ ice: 15 });
    await round();
    expect(ben.offers(id)).toEqual(['600 oxygen for 1 ice each 20, buys 300']);
    expect(await ben.buy(id, 200)).toMatchObject({ got: { oxygen: 200 }, paid: { ice: 10 } });
    expect([ben.inCrate(own), ben.inCrate(id), ben.pack()]).toEqual([{ oxygen: 200 }, { oxygen: 400 }, { ice: 5 }]);
  });

  it('gives its owner back what goes along with it, once nobody is to bring it any more', async () => {
    const can = ann.can({ oxygen: 600 });
    ann.carry({ iron: 30, ice: 20 });
    const pay = (what: SomeOre, left = Infinity) => ann.as(({ gasCanHere, ore }) => gasCanHere.payWithCan(can, ore.oreOf(what), () => left));
    const has = () => [ann.inCrate(can), ann.pack(), ann.as(({ cratesDoc }) => cratesDoc.crateOf(can)!.label.pays)];
    // (It goes nowhere yet.)
    expect([await pay({ iron: 5 }), ...has()]).toEqual([null, { oxygen: 600 }, { iron: 30, ice: 20 }, undefined]);
    send(can, 'haven');
    expect([await pay({ iron: 10 }, 9), await pay({ iron: 10 }, 10), some(has()[2] as SomeOre)]).toEqual(['load', null, { iron: 10 }]);
    expect([await pay({ ice: 5 }, 0), ...has().slice(0, 2)]).toEqual([null, { ice: 5, oxygen: 600 }, { iron: 30, ice: 15 }]);
    expect([await pay({}), ...has()]).toEqual([null, { oxygen: 600 }, { iron: 30, ice: 20 }, undefined]);
    // Their pack is full by then.
    await pay({ iron: 20 });
    ann.carry({ iron: 10, ice: 40 });
    expect([await pay({}), await pay({ ice: 10 }), ann.inCrate(can)]).toEqual(['full', 'full', { iron: 20, oxygen: 600 }]);
    // Nobody but its owner says what it pays.
    await round();
    cyd.carry({ iron: 30 });
    expect([await cyd.as(({ gasCanHere, ore }) => gasCanHere.payWithCan(can, ore.oreOf({ iron: 30 }), () => Infinity)), cyd.pack()]).toEqual([null, { iron: 30 }]);
  });
});
