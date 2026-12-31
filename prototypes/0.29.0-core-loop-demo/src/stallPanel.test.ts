// stallPanel.ts: what there is to read of what is for sale, at the crate and on it.

import { describe, expect, it } from 'vitest';
import { cratePanelHtml, plateWords, type CrateState } from './cratePanel';
import type { Crate } from './crates';
import { priceOf, type GoodKind } from './market';
import { noMaterials } from './moduleBuild';
import { noOre, oreOf } from './ore';
import { buying, ownOf, paidNews, plateSale, selling, wantsOf, type Deal } from './stallPanel';

const ID = 'abcdefghij-1';
const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const buttons = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

type Over = { good?: GoodKind; units?: number; pay?: [number, GoodKind]; each?: number; least?: number; most?: number; left?: number; there?: number; needs?: Deal['needs'] };
function deal({ good = 'iron', units = 20, pay: [pay, against] = [1, 'copper'], each = 2, least = each, most = units, left = units, there = 50, needs = null }: Over = {}): Deal {
  const place = { room: 'store', roomName: 'Store', station: 'dock', stationName: 'Dock' };
  const listing = { seller: 'ann-key', id: ID, rev: 3, from: 1, until: 9, sold: 0, name: 'Ann', side: 'sell', good, units, price: priceOf(against, pay, each), least, region: 'here', place };
  return { listing: listing as Deal['listing'], left, there, most, needs };
}

describe('what is for sale', () => {
  it('says the price and what is left, with a button for each amount', () => {
    const html = buying([deal({ left: 14, most: 14 })]);
    expect(words(html)).toBe('🏷️ FOR SALE: 1 copper ore for each 2 iron ore. 14 left. BUY 2 IRON ORE FOR 1 COPPER ORE BUY 10 IRON ORE FOR 5 COPPER ORE BUY 14 IRON ORE FOR 7 COPPER ORE What you put in below is a present, and pays for nothing.');
    expect(buttons(html).map(wantsOf)).toEqual([2, 10, 14].map((units) => ({ id: ID, rev: 3, units, good: 'iron', cost: units / 2, against: 'copper' })));
    expect(words(buying([deal({ good: 'plate', each: 1, pay: [2, 'iron'], units: 1 })]))).toBe('🏷️ FOR SALE: 2 iron ore for each hull plate. 1 left. BUY 1 HULL PLATE FOR 2 IRON ORE What you put in below is a present, and pays for nothing.');
    expect(words(buying([deal({ least: 6, units: 6 })]))).toBe('🏷️ FOR SALE: 1 copper ore for each 2 iron ore. 6 left. No less than 6 at a time. BUY 6 IRON ORE FOR 3 COPPER ORE What you put in below is a present, and pays for nothing.');
    expect(buying([])).toBe('');
  });

  it('says what a player lacks who can buy none of it', () => {
    const lacks = (over: Over): string => words(buying([deal({ most: 0, ...over })])).split(' left. ')[1]!.replace(' What you put in below is a present, and pays for nothing.', '');
    expect(lacks({})).toBe('You need 1 copper ore in your pack, and room in your pack for 2 iron ore.');
    expect(lacks({ good: 'beam', each: 1 })).toBe('You need 1 copper ore in your pack, and room in a crate of your own on the floor here for 1 steel beam.');
    expect(lacks({ good: 'beam', each: 1, pay: [2, 'plate'] })).toBe('You need 2 hull plates in a crate of your own on the floor here, and room in such a crate for 1 steel beam.');
    expect(lacks({ pay: [2, 'plate'], each: 3 })).toBe('You need 2 hull plates in a crate of your own on the floor here, and room in your pack for 3 iron ore.');
    expect(lacks({ there: 1, least: 6 })).toBe('No less than 6 at a time. Only 1 of that is here now, and 6 is the least that you can buy.');
  });

  it('🛢️ says it of what goes into tanks, too', () => {
    const gas = { good: 'oxygen', units: 4000, each: 20, pay: [1, 'ice'], there: 1000 } satisfies Over;
    const html = buying([deal({ ...gas, least: 100, most: 1000 })]);
    expect(words(html)).toBe('🏷️ FOR SALE: 1 ice for each 20 oxygen. 1,000 left. No less than 100 at a time. BUY 100 OXYGEN FOR 5 ICE BUY 200 OXYGEN FOR 10 ICE BUY 1,000 OXYGEN FOR 50 ICE What you put in below is a present, and pays for nothing.');
    expect(buttons(html).map(wantsOf)).toEqual([100, 200, 1000].map((units) => ({ id: ID, rev: 3, units, good: 'oxygen', cost: units / 20, against: 'ice' })));
    expect(words(buying([deal({ good: 'carbondioxide', each: 1, pay: [1200, 'hydrogen'], units: 1 })]))).toContain('FOR SALE: 1,200 hydrogen for each 1 CO₂. 1 left. BUY 1 CO₂ FOR 1,200 HYDROGEN');
    expect(plateSale([deal({ ...gas, each: 1001, pay: [1000, 'hydrogen'] })])).toBe('1,001 O2 FOR 1,000 H2');
    const lacks = (over: Over): string => words(buying([deal({ ...gas, most: 0, ...over })])).split(' left. ')[1]!.replace(' What you put in below is a present, and pays for nothing.', '');
    expect(lacks({ needs: 'can' })).toBe('You need 1 ice in your pack, and room in a gas can of your own here for 20 oxygen. PUT DOWN A GAS CAN OF YOUR OWN');
    expect(lacks({ pay: [7, 'water'] })).toBe('You need 7 water in a gas can of your own here, and room in another one for 20 oxygen.');
    expect(lacks({ good: 'beam', each: 1, needs: 'crate' })).toBe('You need 1 ice in your pack, and room in a crate of your own on the floor here for 1 steel beam. PUT DOWN A CRATE OF YOUR OWN');
    expect(lacks({ there: 10, needs: 'can' })).toBe('Only 10 of that are here now, and 20 is the least that you can buy.');
    expect([...buttons(buying([deal({ ...gas, most: 0, needs: 'can' })])), 'own:crate', 'own:', 'own:sack', 'out:can'].map(ownOf)).toEqual(['can', 'crate', null, null, null]);
  });

  it('knows its own buttons from others', () => {
    expect(['in:iron', 'buy', 'buy:', `buy:${ID}`, `buy:${ID}:3:2`, `buy:${ID}:3:x iron for 1 copper`, `buy:${ID}:3:-2 iron for 1 copper`, 'buy:short:3:2 iron for 1 copper', `xbuy:${ID}:3:2 iron for 1 copper`, `buy:${ID}:3:2 iron for 1 copper:1`, `buy:${ID}:3:2 iron for 1`].map(wantsOf)).toEqual(Array(11).fill(null));
  });

  it('is on the plate of the crate, the last of it first', () => {
    expect([plateSale([]), plateSale([deal()]), plateSale([deal(), deal({ good: 'beam', each: 1, pay: [3, 'ice'] })])]).toEqual(['', '2 FE-ORE FOR 1 CU-ORE', 'BEAM FOR 3 ICE, AND MORE']);
    const label: Crate['label'] = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [{ key: 'bo-key', name: 'Bo' }] };
    expect([plateWords({ label, ore: noOre() }), plateWords({ label, ore: noOre() }, [deal()])]).toEqual([['ANN', 'FOR BO'], ['ANN', '2 FE-ORE FOR 1 CU-ORE']]);
    // (Where it goes comes first.)
    expect(plateWords({ label: { ...label, to: { station: 'moon', room: 'moon', name: 'Moon', at: 2 } }, ore: noOre() }, [deal()])).toEqual(['MOON', 'FROM ANN, FOR BO']);
  });

  it('is told to whom it concerns: others buy it, its owner reads what they pay, and whoever may open it takes what they like', () => {
    const crate = (opens: Crate['label']['opens'] = []): Crate => ({ id: 'crate-1', label: { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens }, ore: oreOf({ iron: 30 }), owes: noOre(), stands: true });
    const says = (me: string, opens?: Crate['label']['opens']): string => {
      const state: CrateState = {
        crate: crate(opens), me, pack: noOre(), spare: noMaterials(), stuck: noMaterials(), fits: () => 0, left: Infinity, amount: 'all', rolls: { own: [], sure: null, lays: false }, people: [], sends: { stops: [], calls: [], asked: [], sells: [], list: 'off' }, lift: false, away: false, stores: { companies: [], sure: '', log: [], now: 0 }, refused: '', deals: [deal()], unpacks: { why: 'gone', sure: false },
      };
      return words(cratePanelHtml(state));
    };
    expect(says('bo-key')).toContain('BUY 2 IRON ORE FOR 1 COPPER ORE');
    expect(says('bo-key', [{ key: 'bo-key', name: 'Bo' }])).not.toContain('FOR SALE');
    const own = says('ann-key');
    expect(own).toContain('🏷️ FOR SALE: 1 copper ore for each 2 iron ore. 20 left. Others buy it here without you.');
    expect([own, says('ann-key', 'all')].map((text) => text.includes('Once a friend of yours can open this crate, it is kept for them'))).toEqual([true, false]);
    expect([own, says('ann-key', 'all')].map((text) => [text.includes('BUY'), text.includes('nobody has to pay for it')])).toEqual([[false, false], [false, true]]);
    expect(selling([], crate('all'))).toBe('');
  });
});

it('tells the seller what waits for them', () => {
  expect(paidNews(oreOf({ copper: 1 }))).toBe('🏷️ Others bought from you here: 1 copper ore waits for you, on the PACK page of your phone.');
  expect(paidNews({ ...oreOf({ copper: 4 }), beam: 2, oxygen: 1200 })).toBe('🏷️ Others bought from you here: 4 copper ore, 2 steel beams and 1,200 oxygen wait for you, on the PACK page of your phone.');
});
