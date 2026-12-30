// dealHere.ts: buying at a crate without its owner, what they are paid, and how the listing follows.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { Trader, at, some } from './dealTestKit';
import { bayOf } from './racks';
import type { Signed } from './market';
import { allHear, beginGames, endGames, pass, skip } from './marketTestKit';

const DAY = 24 * 60 * 60_000;
let ann: Trader;
let ben: Trader;
beforeEach(async () => {
  beginGames();
  ann = (await Trader.make('Ann')).enter('store');
  ben = (await Trader.make('Ben', [ann])).enter('store');
});
afterEach(() => {
  for (const one of [ann, ben]) one.as(() => one.game.market.closeBoard());
  endGames();
});

/** Everybody in the room hears of all that the others know, and has a second or two go by. */
async function round(...all: Trader[]): Promise<void> {
  const here = all.length > 0 ? all : [ann, ben];
  for (let i = 0; i < 2; i++) {
    for (const one of here) one.tend();
    for (const one of here) for (const other of here) if (one !== other) one.meet(other);
    await pass(1_000);
  }
}
const open = (one: Trader): Promise<void> => one.as(() => one.game.market.openBoard());
const mine = (one: Trader): string[] => one.as(() => one.game.market.myEntries().map((entry) => `${entry.state} ${entry.units ?? ''}`.trim()));
const paid = (one: Trader) => some(one.as(({ deal }) => deal.paidHere()));

describe('buying at a crate', () => {
  it('takes the goods and leaves the pay for the seller, who need not be there', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 2 });
    await round();
    ben.carry({ copper: 8, ice: 3 });
    expect(ben.offers(crate)).toEqual(['20 iron for 1 copper each 2, buys 16']);
    expect(await ben.buy(crate, 6)).toMatchObject({ got: { iron: 6 }, paid: { copper: 3 } });
    expect([ben.pack(), ben.inCrate(crate), ben.offers(crate)]).toEqual([{ iron: 6, copper: 5, ice: 3 }, { iron: 24 }, ['14 iron for 1 copper each 2, buys 10']]);
    // Ann comes by later, and has what was paid in her pack.
    ann.meet(ben);
    expect([paid(ann), paid(ben), ann.pack()]).toEqual([{ copper: 3 }, {}, {}]);
    expect(await ann.as(({ deal }) => deal.fetchPaid())).toMatchObject({ took: { copper: 3 }, rest: { copper: 0 } });
    expect([paid(ann), ann.pack(), ann.inCrate(crate)]).toEqual([{}, { copper: 3 }, { iron: 24 }]);
  });

  it('goes by the listing alone: by its price, its least, its day and its room', async () => {
    const crate = ann.crate({ iron: 30, silica: 9 });
    ben.carry({ copper: 9 });
    await round();
    expect(ben.offers(crate)).toEqual([]);
    ann.list({ good: 'iron', units: 30, against: 'copper', pay: 1, each: 5, least: 10 }, 1);
    // What is in another room, and what somebody only looks for, is not for sale here.
    ann.as(({ market }) => {
      const { listOnBoard } = ann.game.market;
      const terms = { side: 'sell' as const, good: 'silica' as const, units: 9, price: market.priceOf('copper', 1, 1), least: 1, ...at('store') };
      for (const other of [{ ...at('attic') }, { side: 'want' as const }]) expect(listOnBoard({ ...terms, ...other }, 1)).toMatchObject({ ok: true });
      // Nor what nobody could carry.
      expect(listOnBoard({ ...terms, units: 100, least: 100 }, 1)).toMatchObject({ ok: true });
    });
    await round();
    expect(ben.offers(crate)).toEqual(['30 iron for 1 copper each 5, buys 30']);
    for (const units of [5, 12, 35, 0, -10, 1.5]) expect(await ben.buy(crate, units)).toBe('gone');
    expect(await ben.buy(crate, 10, { rev: 2 })).toBe('gone');
    expect(await ben.buy(crate, 10, { id: 'some-other-1' })).toBe('gone');
    // Nor at any price but the one that they were told.
    for (const told of [{ cost: 1 }, { good: 'silica' }, { against: 'ice' }]) expect(await ben.buy(crate, 10, told)).toBe('gone');
    expect(await ben.buy(crate, 15)).toMatchObject({ got: { iron: 15 }, paid: { copper: 3 } });
    // Its day comes: the plate on the crate is painted anew. It hangs there for a month yet, as somebody's clock
    // may be wrong by days.
    const seen = () => ben.as(({ stallDoc }) => stallDoc.stallChanged());
    const hung = () => ben.rooms.get('store')!.getMap('stall').size;
    await pass(16_000);
    ben.tend();
    const [before, hangs] = [seen(), hung()];
    await pass(16_000);
    ben.tend();
    expect(seen()).toBe(before);
    await skip(25 * 60 * 60_000);
    ben.tend();
    expect([ben.offers(crate), seen() > before, hung()]).toEqual([[], true, hangs]);
    for (const [days, still] of [[28, hangs], [3, 0]]) {
      await skip(days * 24 * 60 * 60_000);
      ben.tend();
      expect(hung()).toBe(still);
    }
  });

  it('is for others than the seller, and out of crates that stand here', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 30, against: 'copper', pay: 1, each: 1 });
    await round();
    ann.carry({ copper: 5 });
    expect(ann.offers(crate)).toEqual(['30 iron for 1 copper each 1, buys 0']);
    expect(await ann.buy(crate, 5)).toBe('gone');
    ben.carry({ copper: 5 });
    ann.as(({ cratesHere }) => cratesHere.sendTo(crate, { station: 'moon', room: 'moon-dock', name: 'Moon' }));
    await round();
    expect(ben.offers(crate)).toEqual([]);
    ann.as(({ cratesHere }) => cratesHere.sendTo(crate, null));
    await round();
    expect(ben.offers(crate)).toHaveLength(1);
    ann.as(({ furnitureDoc }) => furnitureDoc.deleteFurnitureItem(crate));
    await round();
    expect(ben.offers(crate)).toEqual([]);
  });

  it('is of the crate’s owner, among whatever others sell here', async () => {
    const cleo = (await Trader.make('Cleo')).enter('store');
    const [hers, cleos] = [ann.crate({ iron: 30, ice: 5 }), cleo.crate({ iron: 9, ice: 9 })];
    ann.list({ good: 'iron', units: 30, against: 'copper', pay: 1, each: 1 });
    cleo.list({ good: 'ice', units: 9, against: 'copper', pay: 1, each: 1 });
    ben.carry({ copper: 9 });
    // (Whoever shows it is told once the signature was looked at.)
    for (const one of [ann, cleo]) one.tend();
    for (const one of [ann, cleo]) one.meet(ben);
    const seen = () => ben.as(({ stallDoc }) => stallDoc.stallChanged());
    expect([ben.offers(hers), ben.offers(cleos)]).toEqual([[], []]);
    const before = seen();
    await pass(1);
    expect(seen()).toBeGreaterThan(before);
    expect([ben.offers(hers), ben.offers(cleos)]).toEqual([['30 iron for 1 copper each 1, buys 9'], ['9 ice for 1 copper each 1, buys 9']]);
    expect(await ben.buy(hers, 3, { id: cleo.game.run(() => cleo.game.market.myEntries()[0]!.id), rev: 1 })).toBe('gone');
  });

  it('takes what is missing in one crate out of the next, but for one that is to be brought somewhere', async () => {
    const [one, other, sent] = [ann.crate({ ice: 8 }), ann.crate({ ice: 30 }), ann.crate({ ice: 20 })];
    ann.as(({ cratesHere }) => cratesHere.sendTo(sent, { station: 'moon', room: 'moon-dock', name: 'Moon' }));
    ben.crate({ ice: 9 });
    ann.list({ good: 'ice', units: 50, against: 'iron', pay: 1, each: 2, least: 20 });
    await round();
    ben.carry({ iron: 25 });
    expect(ben.offers(one)).toEqual(['50 ice for 1 iron each 2, buys 38']);
    expect(await ben.buy(one, 20)).toMatchObject({ got: { ice: 20 }, paid: { iron: 10 } });
    expect([ben.inCrate(one), ben.inCrate(other)]).toEqual([{}, { ice: 18 }]);
    // (There are 18 left, and that is less than she lets go.)
    expect(ben.offers(other)).toEqual(['30 ice for 1 iron each 2, buys 0']);
  });

  it('is no more than fits in the pack, and than the ship can carry', async () => {
    const crate = ann.crate({ iron: 50 });
    ann.list({ good: 'iron', units: 48, against: 'copper', pay: 1, each: 3 });
    await round();
    ben.carry({ copper: 20, ice: 24 });
    // Six are free, and each lot takes two more.
    expect(ben.offers(crate)).toEqual(['48 iron for 1 copper each 3, buys 9']);
    expect(await ben.buy(crate, 12)).toBe('gone');
    expect(await ben.buy(crate, 9)).toMatchObject({ got: { iron: 9 } });
    expect(ben.pack()).toEqual({ copper: 17, ice: 24, iron: 9 });
    // What is dear makes the ship heavier: five go in for each that comes out.
    const dear = ann.crate({ silica: 10 });
    ann.list({ good: 'silica', units: 10, against: 'copper', pay: 5, each: 1 });
    await round();
    expect([ben.offers(dear, 7), ben.offers(dear, 8), ben.offers(dear)].map(([says]) => says.split(', ')[1])).toEqual(['buys 1', 'buys 2', 'buys 3']);
    expect(await ben.buy(dear, 2, { ship: 7 })).toBe('gone');
  });
});

describe('🛢️ what goes into tanks', () => {
  it('is bought at a gas can, and poured over into one of the buyer’s own', async () => {
    const [can, other] = [ann.can({ oxygen: 300 }), ann.can({ oxygen: 900 })];
    ann.crate({ ice: 9 });
    ann.list({ good: 'oxygen', units: 1200, against: 'ice', pay: 1, each: 20, least: 100 });
    await round();
    ben.carry({ ice: 50 });
    // (Ben has no can here yet, only one with water in it, and one that is for a friend.)
    const [water, friends] = [ben.can({ water: 5 }), ben.can({}, [{ key: 'cleo-key', name: 'Cleo' }])];
    const needs = () => ben.as(({ deal, cratesDoc }) => deal.offersAt(cratesDoc.crateOf(can)!).map(deal.needsOwn));
    expect([ben.offers(can), needs()]).toEqual([['1200 oxygen for 1 ice each 20, buys 0'], ['can']]);
    expect(await ben.buy(can, 100)).toBe('gone');
    const own = ben.can();
    // (What is poured from can to can aboard a ship weighs as much as before, but the ice doesn't.)
    expect([ben.offers(can), needs(), ben.offers(can, 7)]).toEqual([['1200 oxygen for 1 ice each 20, buys 1000'], [null], ['1200 oxygen for 1 ice each 20, buys 140']]);
    expect(await ben.buy(can, 400)).toMatchObject({ got: { oxygen: 400 }, paid: { ice: 20 } });
    // It comes out of that can first, and then out of her next.
    expect([ben.inCrate(own), ben.inCrate(can), ben.inCrate(other), ben.pack()]).toEqual([{ oxygen: 400 }, {}, { oxygen: 800 }, { ice: 30 }]);
    expect([ben.inCrate(water), ben.inCrate(friends)]).toEqual([{ water: 5 }, {}]);
    // His can takes 600 more. With another one he can buy more at once than a can holds.
    expect(ben.offers(other)).toEqual(['800 oxygen for 1 ice each 20, buys 600']);
    const next = ben.can();
    ben.carry({ ice: 40 });
    expect(await ben.buy(other, 780)).toMatchObject({ got: { oxygen: 780 }, paid: { ice: 39 } });
    expect([ben.inCrate(own), ben.inCrate(next), ben.offers(other)]).toEqual([{ oxygen: 1000 }, { oxygen: 180 }, []]);
    ann.meet(ben);
    expect([paid(ann), ann.inCrate(other)]).toEqual([{ ice: 59 }, { oxygen: 20 }]);
  });

  it('pays for something, too, and waits for the seller to have a can for it', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 30, against: 'hydrogen', pay: 50, each: 1 });
    const gas = ann.can({ carbondioxide: 40 });
    const co2 = ann.list({ good: 'carbondioxide', units: 40, against: 'hydrogen', pay: 20, each: 1 });
    await round();
    const [one, two] = [ben.can({ hydrogen: 700 }), ben.can({ hydrogen: 400 })];
    expect(ben.offers(crate)).toEqual(['30 iron for 50 hydrogen each 1, buys 22']);
    expect(await ben.buy(crate, 16)).toMatchObject({ got: { iron: 16 }, paid: { hydrogen: 800 } });
    expect([ben.pack(), ben.inCrate(one), ben.inCrate(two)]).toEqual([{ iron: 16 }, {}, { hydrogen: 300 }]);
    // One gas for another needs a can for each: here it is the one that is empty by now.
    expect(ben.offers(gas)).toEqual(['40 carbondioxide for 20 hydrogen each 1, buys 15']);
    expect(await ben.buy(gas, 15, { id: co2 })).toMatchObject({ got: { carbondioxide: 15 }, paid: { hydrogen: 300 } });
    expect([ben.inCrate(one), ben.inCrate(two), ben.offers(gas)]).toEqual([{ carbondioxide: 15 }, {}, ['25 carbondioxide for 20 hydrogen each 1, buys 0']]);
    // 1,100 hydrogen in the tills are as much aboard a ship as 55 units of ice, and not 1,100 of them.
    const load = () => ben.as(({ cratesDoc }) => [cratesDoc.unitsInCrates(), cratesDoc.allInCrates().hydrogen ?? 0, cratesDoc.loadInCans()]);
    expect(load()).toEqual([14 + 40 + 55, 0, 40 + 55]);
    ann.meet(ben);
    expect([paid(ann), await ann.as(({ deal }) => deal.fetchPaid())]).toMatchObject([{ hydrogen: 1100 }, { rest: { hydrogen: 1100 } }]);
    const [hers, next] = [ann.can(), ann.can({ hydrogen: 950 })];
    expect(await ann.as(({ deal }) => deal.fetchPaid())).toMatchObject({ took: { hydrogen: 1050 }, rest: { hydrogen: 50 } });
    expect([ann.inCrate(hers), ann.inCrate(next), paid(ann)]).toEqual([{ hydrogen: 1000 }, { hydrogen: 1000 }, { hydrogen: 50 }]);
    // (None of it was ever in anybody's pack.)
    expect([ann.pack(), ben.pack()]).toEqual([{}, { iron: 16 }]);
  });

  it('is never in a crate, nor building materials in a gas can', async () => {
    const [can, crate] = [ann.can({ water: 30 }), ann.crate({ beam: 30 })];
    for (const good of ['water', 'beam'] as const) ann.list({ good, units: 30, against: 'ice', pay: 1, each: 1 });
    await round();
    ben.carry({ ice: 30 });
    const buys = () => [...ben.offers(can), ...ben.offers(crate)].map((offer) => offer.split(', ')[1]);
    ben.can();
    expect(buys()).toEqual(['buys 30', 'buys 0']);
    ben.as(({ furnitureDoc, cratesDoc }) => furnitureDoc.deleteFurnitureItem(cratesDoc.crates().find(({ label }) => label.by.key === ben.key)!.id));
    ben.crate({});
    expect(buys()).toEqual(['buys 0', 'buys 30']);
  });

  it('is in both cans again after the room lost what the buyer did, and told to the board as what it went for', async () => {
    const can = ann.can({ water: 50 });
    ann.list({ good: 'water', units: 50, against: 'ice', pay: 1, each: 1 });
    await open(ann);
    await round();
    ben.carry({ ice: 30 });
    const own = ben.can();
    const before = Y.encodeStateAsUpdate(ben.rooms.get('store')!);
    expect(await ben.buy(can, 30)).toMatchObject({ got: { water: 30 } });
    const doc = new Y.Doc();
    Y.applyUpdate(doc, before);
    ben.rooms.set('store', doc);
    ben.enter('store');
    expect([ben.inCrate(can), ben.inCrate(own), ben.pack()]).toEqual([{ water: 50 }, {}, {}]);
    ben.tend();
    await pass(1);
    expect([ben.inCrate(can), ben.inCrate(own), ben.offers(can)]).toEqual([{ water: 20 }, { water: 30 }, ['20 water for 1 ice each 1, buys 0']]);
    await round();
    expect([paid(ann), mine(ann), ann.as(({ marks }) => marks.stockHere())]).toEqual([{ ice: 30 }, ['open 20'], [{ kind: 'water', units: 20 }]]);
    expect(await ben.buy(can, 20)).toBe('gone');
    ben.carry({ ice: 20 });
    expect(await ben.buy(can, 20)).toMatchObject({ got: { water: 20 }, paid: { ice: 20 } });
    await round();
    expect([mine(ann), [...ann.game.sales.values()]]).toMatchObject([['sold'], [{ good: 'water', units: 20, against: 'ice', cost: 20 }]]);
  });
});

/** Somebody at the panel of a crate or a gas can here. `spot`: where there is room for one of their own. */
async function atPanel(who: Trader, id: string, spot: { x: number; z: number } | null = null) {
  const { createCrateUI } = await who.as(() => import('./crateUI'));
  const { createGasCanUI } = await who.as(() => import('./gasCanUI'));
  let on: ((e: unknown) => Promise<void>) | undefined;
  const panel = { style: {}, innerHTML: '', addEventListener: (_: string, press: typeof on) => { on = press; }, querySelector: () => null, contains: () => false, remove: vi.fn() };
  vi.stubGlobal('document', { activeElement: null, createElement: () => panel });
  const ui = who.as(() => (id.startsWith('can-') ? createGasCanUI : createCrateUI)({
    itemId: id, left: () => Infinity, people: () => [], stops: () => [], find: () => spot, editsRoom: () => false, stays: () => 'shut', pickUp: () => undefined,
    around: { editsRoom: () => false, barred: () => false }, unpacked: () => undefined, putOn: async () => null,
  }));
  who.as(() => ui.mount({ appendChild: () => undefined } as unknown as HTMLElement));
  const press = (what: string) => who.as(() => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } }));
  return { panel, ui, press };
}

it('is bought at the crate’s own panel, which says so when it is not for sale like that any more', async () => {
  const crate = ann.crate({ iron: 30 });
  const id = ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 2 });
  await round();
  ben.carry({ copper: 8 });
  const { panel, ui, press } = await atPanel(ben, crate);
  expect(panel.innerHTML).toContain(`data-press="buy:${id}:1:10 iron for 5 copper"`);
  expect(panel.innerHTML).toContain('BUY 16 IRON ORE FOR 8 COPPER ORE');
  await press(`buy:${id}:1:10 iron for 5 copper`);
  expect([ben.pack(), ben.inCrate(crate), panel.innerHTML.includes('BUY 6 IRON ORE FOR 3 COPPER ORE'), panel.innerHTML.includes('not for sale like that')]).toEqual([{ iron: 10, copper: 3 }, { iron: 20 }, true, false]);
  await press(`buy:${id}:1:16 iron for 8 copper`);
  expect([ben.pack(), panel.innerHTML.includes('not for sale like that')]).toEqual([{ iron: 10, copper: 3 }, true]);
  await press(`buy:${id}:1:2 iron for 1 copper`);
  expect([ben.pack(), panel.innerHTML.includes('not for sale like that')]).toEqual([{ iron: 12, copper: 2 }, false]);
  // Whoever leaves while another tab has the pack buys nothing any more.
  let done = (): void => undefined;
  const wait = new Promise<void>((go) => { done = go; });
  vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { await wait; return run(); } } });
  const late = press(`buy:${id}:1:2 iron for 1 copper`);
  ben.as(() => ui.unmount());
  done();
  await late;
  expect(ben.pack()).toEqual({ iron: 12, copper: 2 });
});

it('🛢️ is bought at a gas can’s panel, which puts down a can for whoever has none', async () => {
  const can = ann.can({ oxygen: 1000 });
  const id = ann.list({ good: 'oxygen', units: 1000, against: 'ice', pay: 1, each: 20 });
  await round();
  ben.carry({ ice: 8 });
  const full = await atPanel(ben, can);
  await full.press('own:can');
  expect(full.panel.innerHTML).toContain('There is no free floor for a gas can here.');
  const { panel, ui, press } = await atPanel(ben, can, { x: 5, z: 5 });
  expect([panel.innerHTML.includes('PUT DOWN A GAS CAN OF YOUR OWN'), panel.innerHTML.includes('BUY')]).toEqual([true, false]);
  await press('own:can');
  const cans = () => ben.as(({ cratesDoc }) => cratesDoc.crates().filter((one) => one.label.by.key === ben.key).map((one) => [one.stands, some(one.ore)]));
  expect([cans(), panel.innerHTML.includes('PUT DOWN')]).toEqual([[[true, {}]], false]);
  await press(`buy:${id}:1:160 oxygen for 8 ice`);
  expect([cans(), ben.pack(), ben.inCrate(can), panel.innerHTML.includes('not for sale like that')]).toEqual([[[true, { oxygen: 160 }]], {}, { oxygen: 840 }, false]);
  await press(`buy:${id}:1:160 oxygen for 8 ice`);
  expect(panel.innerHTML).toContain('not for sale like that');
  await press('part:tenth');
  expect(panel.innerHTML).not.toContain('not for sale like that');
  // What a building material needs is a crate, at a crate.
  const crate = ann.crate({ beam: 5 });
  ann.list({ good: 'beam', units: 5, against: 'oxygen', pay: 20, each: 1 });
  await round();
  ui.unmount();
  const next = await atPanel(ben, crate, { x: 2, z: 5 });
  expect(next.panel.innerHTML).toContain('PUT DOWN A CRATE OF YOUR OWN');
  await next.press('own:crate');
  expect(next.panel.innerHTML).toContain('BUY 5 STEEL BEAMS FOR 100 OXYGEN');
});

it('is not of what is for a friend, and MARKET sees only what is left', async () => {
  const [gift, stock] = [ann.crate({ iron: 25 }, [{ key: 'cleo-key', name: 'Cleo' }]), ann.crate({ iron: 10 })];
  const id = ann.list({ good: 'iron', units: 12, against: 'copper', pay: 1, each: 1 });
  ben.carry({ copper: 40 });
  await round();
  expect([ben.offers(gift), ben.offers(stock)]).toEqual([[], ['12 iron for 1 copper each 1, buys 10']]);
  const seen = () => ben.as(({ market, marks }) => {
    const listing = market.asListing([...ben.rooms.get('store')!.getMap<Signed>('stall').values()].find((entry) => entry.id === id)!)!;
    marks.tendMarks([listing]);
    return marks.markOf(listing)?.units;
  });
  expect([seen(), ann.as(({ marks }) => marks.stockHere())]).toEqual([10, [{ kind: 'iron', units: 10 }]]);
  expect(await ben.buy(stock, 10)).toMatchObject({ got: { iron: 10 } });
  expect([ben.inCrate(gift), seen()]).toEqual([{ iron: 25 }, 0]);
  // (She puts more in, but two are all that she still sells.)
  ann.crate({ iron: 30 });
  await round();
  expect(seen()).toBe(2);
  // And none once it is over, though the board that Ben saw it on doesn't say so yet.
  const listing = ben.as(({ market }) => market.asListing([...ben.rooms.get('store')!.getMap<Signed>('stall').values()][0]!)!);
  ann.as(() => ann.game.market.endListing(id, 'back'));
  await round();
  expect(ben.as(({ marks }) => { marks.tendMarks([listing]); return marks.markOf(listing)?.units; })).toBe(0);
});

describe('building materials', () => {
  it('go from crate to crate, whichever way', async () => {
    const [beams, ore] = [ann.crate({ beam: 20 }), ann.crate({ iron: 20 })];
    ann.list({ good: 'beam', units: 20, against: 'copper', pay: 2, each: 1 });
    ann.list({ good: 'iron', units: 20, against: 'plate', pay: 1, each: 4 });
    ben.carry({ copper: 30 });
    await round();
    expect([ben.offers(beams), ben.offers(ore)]).toEqual([['20 beam for 2 copper each 1, buys 0'], ['20 iron for 1 plate each 4, buys 0']]);
    expect(await ben.buy(beams, 1)).toBe('gone');
    const own = ben.crate({ plate: 3, ice: 40 });
    await round();
    expect([ben.offers(beams), ben.offers(ore)].map(([says]) => says.split(', ')[1])).toEqual(['buys 7', 'buys 12']);
    expect(await ben.buy(beams, 7)).toMatchObject({ got: { beam: 7 }, paid: { copper: 14 } });
    expect(await ben.buy(ore, 8)).toMatchObject({ got: { iron: 8 }, paid: { plate: 2 } });
    expect([ben.pack(), ben.inCrate(own), ben.inCrate(beams)]).toEqual([{ copper: 16, iron: 8 }, { plate: 1, ice: 40, beam: 7 }, { beam: 13 }]);
    // Ann gets the plates into a crate of hers with room in it, and none into her pack.
    await round();
    expect(paid(ann)).toEqual({ copper: 14, plate: 2 });
    expect(await ann.as(({ deal }) => deal.fetchPaid())).toMatchObject({ took: { copper: 14, plate: 2 } });
    expect([ann.pack(), ann.inCrate(beams), paid(ann)]).toEqual([{ copper: 14 }, { beam: 13, plate: 2 }, {}]);
  });

  it('🔌 as motors and control boards do, which are nowhere else', async () => {
    const [motors, own] = [ann.crate({ motor: 6 }), ben.crate({ board: 2 })];
    ann.list({ good: 'motor', units: 6, against: 'iron', pay: 3, each: 1 });
    ben.carry({ iron: 10 });
    await round();
    expect(await ben.buy(motors, 2)).toMatchObject({ got: { motor: 2 }, paid: { iron: 6 } });
    expect([ben.pack(), ben.inCrate(own), ben.inCrate(motors)]).toEqual([{ iron: 4 }, { board: 2, motor: 2 }, { motor: 4 }]);
  });

  it('go where others came out of', async () => {
    const [beams, own] = [ann.crate({ beam: 30 }), ben.crate({ plate: 10, ice: 40 })];
    ann.list({ good: 'beam', units: 30, against: 'plate', pay: 1, each: 1 });
    await round();
    expect(ben.offers(beams)).toEqual(['30 beam for 1 plate each 1, buys 10']);
    expect(await ben.buy(beams, 8)).toMatchObject({ got: { beam: 8 }, paid: { plate: 8 } });
    expect(ben.inCrate(own)).toEqual({ beam: 8, plate: 2, ice: 40 });
  });

  it('are sold out of a rack as well, which has it in its log, and the buyer’s own go into none', async () => {
    ann.as(({ furnitureDoc }) => furnitureDoc.writeFurnitureItem({ id: 'rack', kind: 'cargo-rack', pos: { x: 0, z: 0 }, rot: 0, movable: true }));
    const [beams] = [ann.crate({ beam: 20 }, [], bayOf('rack', 0)), ann.list({ good: 'beam', units: 20, against: 'copper', pay: 1, each: 1 })];
    ben.crate({}, [], bayOf('rack', 1));
    ben.carry({ copper: 9 });
    await round();
    expect(ben.offers(beams)).toEqual(['20 beam for 1 copper each 1, buys 0']);
    const own = ben.crate({});
    expect(await ben.buy(beams, 4)).toMatchObject({ got: { beam: 4 } });
    expect([ben.inCrate(own), ben.inCrate(beams)]).toEqual([{ beam: 4 }, { beam: 16 }]);
    expect(ben.as(({ warehouseDoc }) => warehouseDoc.logsOf('rack').flatMap(({ by, lines }) => lines.map(({ did, no, crate, what }) => [by.key, did, no, crate, some(what)])))).toEqual([[ben.key, 'out', 0, beams, { beam: 4 }]]);
  });

  it('stay in the till while there is no crate for them', async () => {
    const ore = ann.crate({ iron: 50 });
    ann.list({ good: 'iron', units: 50, against: 'plate', pay: 1, each: 1 });
    ben.crate({ plate: 5 });
    await round();
    expect(await ben.buy(ore, 5)).toMatchObject({ paid: { plate: 5 } });
    ann.meet(ben);
    ann.carry({ iron: 5 });
    const move = (way: 'in' | 'out', n: number) => ann.as(({ cratesHere }) => cratesHere.moveCargo(ore, way, 'iron', n, { left: () => Infinity, editsRoom: () => false, back: {} as never }));
    const fetch = async () => {
      const done = await ann.as(({ deal }) => deal.fetchPaid());
      return typeof done === 'string' ? done : [some(done.took), some(done.rest)];
    };
    await move('in', 5);
    expect([await fetch(), ann.inCrate(ore)]).toEqual([[{}, { plate: 5 }], { iron: 50 }]);
    await move('out', 3);
    expect([await fetch(), ann.inCrate(ore)]).toEqual([[{ plate: 3 }, { plate: 2 }], { iron: 47, plate: 3 }]);
  });
});

describe('the listing', () => {
  it('has what is left on it once the seller has seen that some was sold, and is over with the last', async () => {
    const crate = ann.crate({ iron: 30 });
    const id = ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 2 });
    await Promise.all([open(ann), open(ben)]);
    await round();
    ben.carry({ copper: 20 });
    await ben.buy(crate, 6);
    await round();
    await allHear([ann.game, ben.game]);
    expect(mine(ann)).toEqual(['open 14']);
    await round();
    expect([...ben.rooms.get('store')!.getMap('stall').keys()]).toEqual([`${ann.key}:${id}:2`]);
    expect(ben.as(() => ben.game.market.boardView()!.listings.map((one) => [one.id, one.units, one.rev]))).toEqual([[id, 14, 2]]);
    await round();
    expect(ben.offers(crate)).toEqual(['14 iron for 1 copper each 2, buys 14']);
    expect(mine(ann)).toEqual(['open 14']);
    await ben.buy(crate, 14);
    await round();
    expect([mine(ann), ben.offers(crate), ben.inCrate(crate), paid(ann)]).toEqual([['sold'], [], { iron: 10 }, { copper: 10 }]);
  });

  it('counts what was sold of it over all its revisions, whichever of them the buyer had heard of', async () => {
    const crate = ann.crate({ iron: 50 });
    ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 2 });
    await Promise.all([open(ann), open(ben)]);
    await round();
    ben.carry({ copper: 30 });
    expect(await ben.buy(crate, 6)).toMatchObject({ got: { iron: 6 } });
    // Ann, who is elsewhere, asks for more, and hasn't heard of the six.
    ann.enter('attic');
    const change = (units: number, pay: number) => ann.as(({ market }) => ann.game.market.relist(ann.game.market.myEntries()[0]!, { side: 'sell', good: 'iron', units, price: market.priceOf('copper', pay, 1), least: 1, ...at('store') }, 3));
    expect(change(20, 2)).toMatchObject({ ok: true });
    // Four more are sold at the old price before anybody here has heard of the new one.
    expect(await ben.buy(crate, 4)).toMatchObject({ paid: { copper: 2 } });
    await allHear([ann.game, ben.game]);
    ben.tend();
    expect(ben.offers(crate)).toEqual(['10 iron for 2 copper each 1, buys 10']);
    ann.enter('store');
    for (let i = 0; i < 3; i++) await round();
    expect([mine(ann), ann.as(() => ann.game.market.myEntries()[0]!.sold), ben.offers(crate)]).toEqual([['open 10'], 10, ['10 iron for 2 copper each 1, buys 10']]);
    // Now she knows of all ten, and puts so many on sale as she likes.
    expect(change(30, 1)).toMatchObject({ ok: true });
    await round();
    await allHear([ann.game, ben.game]);
    await round();
    expect([mine(ann), ben.offers(crate)]).toEqual([['open 30'], ['30 iron for 1 copper each 1, buys 25']]);
    expect(await ben.buy(crate, 25)).toMatchObject({ paid: { copper: 25 } });
    await round();
    expect([mine(ann), paid(ann)]).toEqual([['open 5'], { copper: 30 }]);
  });

  it('is off the crate when the seller takes it back elsewhere, as soon as anybody here has heard of it', async () => {
    const crate = ann.crate({ iron: 30 });
    const id = ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 2 });
    await Promise.all([open(ann), open(ben)]);
    await round();
    ben.carry({ copper: 5 });
    ann.enter('attic');
    ann.as(() => ann.game.market.endListing(id, 'back'));
    ben.tend();
    expect(ben.offers(crate)).toHaveLength(1);
    await allHear([ann.game, ben.game]);
    expect([await ben.buy(crate, 2, { id, rev: 1 }), ben.offers(crate), ben.pack()]).toEqual(['gone', [], { copper: 5 }]);
    // Whoever comes in without the board knows as much.
    const cleo = (await Trader.make('Cleo')).enter('store');
    cleo.carry({ copper: 5 });
    cleo.meet(ben);
    cleo.offers(crate);
    await pass(10);
    expect(cleo.offers(crate)).toEqual([]);
  });

  it('is no good where its seller did not sign it, or somebody else hung it over theirs', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 20, against: 'copper', pay: 5, each: 1 });
    await round();
    const stall = ben.rooms.get('store')!.getMap<Record<string, unknown>>('stall');
    const [[key, entry]] = [...stall.entries()];
    ben.carry({ copper: 20 });
    stall.set(`${key.slice(0, -1)}2`, { ...entry, rev: 2, price: { good: 'copper', pay: 1, for: 10 }, units: 20, least: 10 });
    ben.offers(crate);
    await pass(10);
    expect(ben.offers(crate)).toEqual(['20 iron for 5 copper each 1, buys 4']);
    // One that is spoilt is mended by whoever knows it.
    for (const spoilt of [{ ...entry, units: 10 }, { ...entry, sig: 'x' }, null, 'nothing']) {
      stall.set(key, spoilt as never);
      ben.offers(crate);
      ben.meet(ann);
      ann.offers(crate);
      await pass(20_000);
      expect(ben.offers(crate)).toEqual([]);
      await round();
      expect(ben.offers(crate)).toEqual(['20 iron for 5 copper each 1, buys 4']);
    }
  });

  it('is not hidden by what anybody else hangs here as hers, and that is gone once it was looked at', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 20, against: 'copper', pay: 5, each: 1 });
    await round();
    const stall = ben.rooms.get('store')!.getMap<unknown>('stall');
    const [[key, entry]] = [...stall.entries()] as Array<[string, Signed]>;
    for (let i = 0; i < 300; i++) stall.set(`${ann.key}:${String(i).padStart(12, 'x')}:1`, { ...entry, id: String(i).padStart(12, 'x') });
    stall.set(`${ann.key}:more`, { nonsense: true });
    const cleo = (await Trader.make('Cleo')).enter('store');
    cleo.carry({ copper: 5 });
    cleo.meet(ben);
    cleo.offers(crate);
    await pass(100);
    expect(cleo.offers(crate)).toEqual(['20 iron for 5 copper each 1, buys 1']);
    expect([...cleo.rooms.get('store')!.getMap('stall').keys()]).toEqual([key]);
  });

  it('is good for the room that it names alone', async () => {
    ann.enter('attic').crate({ iron: 30 });
    ann.list({ good: 'iron', units: 20, against: 'copper', pay: 5, each: 1 });
    ann.tend();
    const crate = ann.enter('store').crate({ iron: 30 });
    ben.meet(ann);
    const [[key, entry]] = [...ann.rooms.get('attic')!.getMap<Signed>('stall').entries()];
    ben.rooms.get('store')!.getMap('stall').set(key, { ...entry });
    ben.offers(crate);
    await pass(10);
    expect(ben.offers(crate)).toEqual([]);
  });

  it('hangs in the next room as soon as somebody who knows of it comes in', async () => {
    const crate = ann.crate({ iron: 30 });
    for (const pay of [1, 3]) ann.list({ good: 'iron', units: 20, against: 'copper', pay, each: 2 });
    await Promise.all([open(ann), open(ben)]);
    await allHear([ann.game, ben.game]);
    ben.meet(ann);
    ben.enter('attic').tend();
    ben.enter('store').tend();
    expect(ben.offers(crate)).toHaveLength(2);
    // And it stays there, whoever looks after it, by the board or by what hangs there.
    for (let i = 0; i < 3; i++) {
      await pass(16_000);
      for (const one of [ann, ben]) {
        one.tend();
        ben.meet(ann);
        expect(ben.rooms.get('store')!.getMap('stall').size).toBe(2);
      }
    }
    // (Whoever goes out again before they had a look at the signature has it the next time.)
    const cleo = (await Trader.make('Cleo')).enter('store');
    cleo.carry({ copper: 1 });
    cleo.meet(ben);
    cleo.offers(crate);
    cleo.enter('attic');
    await pass(10);
    cleo.enter('store').offers(crate);
    await pass(10);
    expect(cleo.offers(crate)).toHaveLength(2);
  });

  it('is what the board says, where two of the seller’s computers signed the same revision', async () => {
    const crate = ann.crate({ iron: 30 });
    const id = ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 1 });
    const there = (await Trader.make('Ann', [ann, ben], ann)).enter('attic');
    await Promise.all([ann, ben, there].map(open));
    await allHear([ann.game, ben.game, there.game]);
    await round();
    ben.carry({ copper: 20 });
    await ben.buy(crate, 6);
    // One writes down what is left in the store, as the other raises the price.
    there.as(({ market }) => there.game.market.relist({ id, rev: 1 }, { side: 'sell', good: 'iron', units: 20, price: market.priceOf('copper', 3, 1), least: 1, ...at('store') }, 3));
    await round();
    await allHear([ann.game, ben.game, there.game]);
    for (let i = 0; i < 4; i++) {
      await pass(16_000);
      await round();
    }
    await allHear([ann.game, ben.game, there.game]);
    const says = ben.as(() => ben.game.market.boardView()!.listings.map(({ units, price }) => `${units} iron for ${price.pay} ${price.good} each ${price.for}`));
    expect(ben.offers(crate).map((offer) => offer.split(',')[0])).toEqual(says);
    there.as(() => there.game.market.closeBoard());
  });

  it('is not over by a game that doesn’t know yet what the board says of it', async () => {
    const crate = ann.crate({ iron: 20 });
    ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 1 });
    await round();
    ben.carry({ copper: 20 });
    await ben.buy(crate, 20);
    ann.as(() => ann.game.market.setBoardTransport(() => Promise.reject(new Error('NO LINK'))));
    for (let i = 0; i < 3; i++) await round();
    expect(mine(ann)).toEqual(['open 20']);
    ann.game.reload();
    await open(ann);
    for (let i = 0; i < 2; i++) await round();
    expect(mine(ann)).toEqual(['sold']);
  });

  it('is right as soon as its seller comes by, though they have taken the crate away', async () => {
    const crate = ann.crate({ iron: 20 });
    const id = ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 1 });
    await open(ann);
    await round();
    ben.carry({ copper: 20 });
    await ben.buy(crate, 20);
    ann.as(({ market }) => ann.game.market.relist({ id, rev: 1 }, { side: 'sell', good: 'iron', units: 30, price: market.priceOf('copper', 2, 1), least: 1, ...at('store') }, 3));
    ann.as(({ furnitureDoc }) => furnitureDoc.deleteFurnitureItem(crate));
    for (let i = 0; i < 3; i++) await round();
    expect([mine(ann), paid(ann)]).toEqual([['open 10'], { copper: 20 }]);
  });

  it('is the last word from the board, though an older one would be for here', async () => {
    const crate = ann.crate({ iron: 30 });
    const id = ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 2 });
    await Promise.all([open(ann), open(ben)]);
    // Her end of it comes in before the room has ever heard of it.
    await allHear([ann.game, ben.game]);
    ann.as(() => ann.game.market.endListing(id, 'back'));
    await allHear([ann.game, ben.game]);
    ben.meet(ann);
    ben.tend();
    expect([ben.offers(crate), ben.rooms.get('store')!.getMap('stall').size]).toEqual([[], 0]);
  });
});

describe('what it went for', () => {
  const told = (one: Trader, good: 'iron' | 'copper' = 'iron') => one.as(() => one.game.market.salesOf(good, good === 'iron' ? 'copper' : 'iron').map(({ seller, units, cost, at: when }) => `${units} for ${cost}${seller === ann.key ? '' : ', of somebody else’s'}, ${Math.round((Date.now() - when) / 60_000)} min ago`).sort());
  const left = () => ben.rooms.get('store')!.getMap('sales').size;

  it('is on the board as soon as the seller comes by, each sale by the price that was paid', async () => {
    const crate = ann.crate({ iron: 50 });
    const id = ann.list({ good: 'iron', units: 40, against: 'copper', pay: 1, each: 2 });
    ann.enter('attic');
    await Promise.all([open(ann), open(ben)]);
    await allHear([ann.game, ben.game]);
    ben.carry({ copper: 40 });
    ben.meet(ann, 'store');
    await round(ben);
    await ben.buy(crate, 6);
    await pass(5 * 60_000);
    ann.as(({ market }) => ann.game.market.relist({ id, rev: 1 }, { side: 'sell', good: 'iron', units: 40, price: market.priceOf('copper', 3, 1), least: 1, ...at('store') }, 3));
    await ben.buy(crate, 4);
    await allHear([ann.game, ben.game]);
    ben.tend();
    await ben.buy(crate, 5);
    // (A minute goes by each time that the boards hear from each other.)
    expect([left(), told(ben)]).toEqual([3, []]);
    ann.enter('store');
    for (let i = 0; i < 3; i++) await round();
    await allHear([ann.game, ben.game]);
    told(ben);
    await pass(10);
    expect(told(ben)).toEqual(['4 for 2, 2 min ago', '5 for 15, 1 min ago', '6 for 3, 7 min ago']);
    expect([told(ann), left(), ben.as(() => ben.game.market.wentFor('copper'))]).toEqual([told(ben), 0, ['iron']]);
  });

  it('waits in the room until the seller comes by, whose game opens the board for it, though they have nothing listed any more', async () => {
    const crate = ann.crate({ iron: 50 });
    ann.list({ good: 'iron', units: 40, against: 'copper', pay: 1, each: 2 }, 1);
    await round();
    ann.enter('attic');
    ben.carry({ copper: 40 });
    await ben.buy(crate, 6);
    await skip(9 * DAY);
    await round(ben);
    expect([left(), ann.as(() => [ann.game.market.boardState(), ann.game.market.hasListed()])]).toEqual([1, ['idle', false]]);
    ann.meet(ben, 'store');
    ann.enter('store');
    for (let i = 0; i < 3; i++) await round();
    await pass(10);
    expect([left(), told(ann)]).toEqual([0, ['6 for 3, 12960 min ago']]);
  });

  it('is cleared away after a month, by a clock that others agree with', async () => {
    const crate = ann.crate({ iron: 50 });
    ann.list({ good: 'iron', units: 40, against: 'copper', pay: 1, each: 2 });
    await round();
    ann.enter('attic');
    ben.carry({ copper: 40 });
    await ben.buy(crate, 6);
    // (Ben's clock is a month ahead, and nobody says so.)
    ben.game.ahead = 31 * DAY;
    await open(ben);
    await round(ben);
    expect(left()).toBe(1);
    const others = [await Trader.make('Cleo', [ann, ben]), await Trader.make('Dora', [ann, ben])];
    const say = async (): Promise<void> => {
      for (const one of others) {
        if (!one.room) one.enter('home');
        await open(one);
        one.list({ good: 'iron', units: 40, against: 'copper', pay: 1, each: 2 });
        ben.game.meet(one.game);
      }
      await pass(1_000);
      await round(ben);
    };
    await say();
    expect(left()).toBe(1);
    ben.game.ahead = 0;
    await skip(31 * DAY);
    await say();
    await pass(16_000);
    ben.tend();
    expect(left()).toBe(0);
    for (const one of others) one.as(() => one.game.market.closeBoard());
  });

  it('is no more than what is in the till, of what was listed, whatever somebody writes into the room', async () => {
    const crate = ann.crate({ iron: 50 });
    const id = ann.list({ good: 'iron', units: 40, against: 'copper', pay: 1, each: 2 });
    await round();
    ben.carry({ copper: 40 });
    await ben.buy(crate, 6);
    const sales = ben.rooms.get('store')!.getMap<object>('sales');
    const [[key, deal]] = [...sales.entries()];
    const wrong = [{ units: 7 }, { cost: 4 }, { good: 'ice' }, { against: 'ice' }, { against: 'silver' }, { units: 0 }];
    sales.delete(key);
    wrong.forEach((of, n) => sales.set(`${ann.key}:${id}:-------${n}`, { ...deal, ...of }));
    sales.set(`${ann.key}:${'b'.repeat(12)}:12345678`, deal);
    sales.set(`${ann.key}:junk`, deal);
    for (let i = 0; i < 3; i++) await round();
    expect([left(), ann.game.sales.size]).toEqual([0, 0]);
    // The real one is told once.
    sales.set(key, deal);
    sales.set(`${ann.key}:${id}:zzzzzzzz`, deal);
    for (let i = 0; i < 2; i++) await round();
    expect([left(), told(ann), [...ann.game.sales.keys()].map((one) => one.slice(-8))]).toEqual([0, ['6 for 3, 0 min ago'], [key.slice(-8)]]);
  });

  it('is told a few at a time, however much of it is in the room', async () => {
    await open(ann);
    const sales = ann.rooms.get('store')!.getMap('sales');
    const id = 'b'.repeat(12);
    ann.as(({ cratesDoc, crates, ore }) => {
      const till = crates.tillIdOf('store', { seller: ann.key, id });
      cratesDoc.writeCrate(till, { by: { key: ann.key, name: 'Ann' }, at: 1, opens: [] });
      cratesDoc.noteCrateCount(till, 'pben', { ...crates.noCount(), in: { ...ore.noOre(), copper: 75 }, tally: 150 });
    });
    for (let i = 0; i < 26; i++) sales.set(`${ann.key}:${id}:${String(i).padStart(8, '0')}`, { good: 'iron', units: 6, against: 'copper', cost: 3, at: Date.now() });
    const seen = [];
    for (let i = 0; i < 2; i++) {
      ann.tend();
      seen.push([sales.size, ann.game.sales.size]);
    }
    // (There were 25 sales in all, by the till.)
    expect(seen).toEqual([[6, 20], [0, 25]]);
  });
});

describe('who is cut off', () => {
  it('has bought it or not, and the room hears of it the next time', async () => {
    const crate = ann.crate({ iron: 30 });
    ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 2 });
    await round();
    ben.carry({ copper: 5 });
    // What Ben's game writes in the room is never heard of.
    const before = ben.rooms.get('store')!;
    const { encodeStateAsUpdate, applyUpdate, Doc } = await import('yjs');
    const was = encodeStateAsUpdate(before);
    expect(await ben.buy(crate, 10)).toMatchObject({ paid: { copper: 5 } });
    const again = new Doc();
    applyUpdate(again, was);
    ben.rooms.set('store', again);
    ben.enter('store');
    expect([ben.pack(), ben.inCrate(crate)]).toEqual([{ iron: 10 }, { iron: 30 }]);
    await round();
    expect([ann.inCrate(crate), paid(ann), mine(ann)]).toEqual([{ iron: 20 }, { copper: 5 }, ['open 20']]);
  });

  it('may buy what somebody else has bought: both have paid, and the crate owes the rest', async () => {
    const cleo = (await Trader.make('Cleo')).enter('store');
    const crate = ann.crate({ iron: 10 });
    ann.list({ good: 'iron', units: 10, against: 'copper', pay: 1, each: 1 });
    await round(ann, ben, cleo);
    for (const one of [ben, cleo]) {
      one.carry({ copper: 10 });
      expect(await one.buy(crate, 8)).toMatchObject({ got: { iron: 8 } });
    }
    await round(ann, ben, cleo);
    expect([ann.inCrate(crate), paid(ann), ann.offers(crate)]).toEqual([{}, { copper: 16 }, []]);
    expect(some(ann.as(({ cratesDoc }) => cratesDoc.crateOf(crate)!.owes))).toEqual({ iron: 6 });
  });
});

it('tells the seller once a visit what waits for them, and whenever more comes in', async () => {
  const crate = ann.crate({ iron: 30 });
  ann.list({ good: 'iron', units: 20, against: 'copper', pay: 1, each: 2 });
  await round();
  ben.carry({ copper: 9 });
  const news = (one: Trader) => one.as(({ deal }) => { const says = deal.tendPaid(); return says && some(says); });
  expect(news(ann)).toBeNull();
  await ben.buy(crate, 4);
  await round();
  expect([news(ann), news(ann), news(ben)]).toEqual([{ copper: 2 }, null, null]);
  await ben.buy(crate, 2);
  await round();
  expect([news(ann), news(ann)]).toEqual([{ copper: 3 }, null]);
  ann.enter('store');
  expect(news(ann)).toEqual({ copper: 3 });
  await ann.as(({ deal }) => deal.fetchPaid());
  ann.enter('store');
  expect(news(ann)).toBeNull();
});
