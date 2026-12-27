/** 🏷️ What the owner of a clone vat reads on its pages for the price and the sales (tillPanel.ts). */
import { expect, it } from 'vitest';
import { TESTNET11 } from './chiaNetwork';
import { LEAST_PRICE } from './pay';
import { MOST_FREE } from './priceTag';
import type { Sale, TillView } from './salesHere';
import { MOST_SHOWN, missingNews, pageChips, paidNews, pricePageHtml, salesPageHtml } from './tillPanel';

const NOW = 1_800_000_000_000;
const PRICE = 10 * LEAST_PRICE;
const [ann, ben] = [{ key: 'ann', name: 'Ann' }, { key: 'ben', name: '<b>Ben' }];
const till = (over: Partial<TillView> = {}): TillView => ({ net: TESTNET11, price: 0, besides: '', free: [], isElsewhere: false, sales: [], ...over });
const sale = (state: Sale['state'], over: Partial<Sale> = {}): Sale =>
  ({ v: 1, room: 'spa', what: 'clone', n: 1, coin: `c-${state}`, amount: PRICE, net: 'testnet11', key: 'k', ends: 9, by: ann, at: NOW - 60_000, sig: 's', state, ...over });
const words = (html: string): string => html.replace(/<br>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
/** What the buttons that are lit do. */
const presses = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, press]) => press);
const lit = (html: string): string[] => html.split('<button').filter((one) => one.includes('aria-pressed="true"')).flatMap(presses);

it('has the sales on a page of their own, where there can be any', () => {
  expect(presses(pageChips('vat', till()))).toEqual(['page:vat', 'page:price', 'page:sales']);
  expect(lit(pageChips('price', till()))).toEqual(['page:price']);
  expect(presses(pageChips('vat', till({ net: null })))).toEqual(['page:vat', 'page:price']);
  expect(salesPageHtml(till({ net: null }), null, NOW)).toBe('');
});

it('asks for nothing, or for one of a few prices', () => {
  const none = pricePageHtml(till(), [], null);
  expect(lit(none)).toEqual(['price:0']);
  expect(words(none)).toMatch(/^WHAT VISITORS PAY for a clone here, in TXCH NOTHING 0\.001 0\.002 0\.005 0\.01 .* 10 WHO GOES FREE/);
  expect(words(none)).not.toContain('They pay');
  const some = pricePageHtml(till({ price: PRICE }), [], null);
  expect(lit(some)).toEqual([`price:${PRICE}`]);
  expect(words(some)).toContain("They pay once they are here, and this station still gives what their clone is made of. Whoever has no wallet for that can't be cloned here, unless you name them.");
  expect(words(some)).toContain("These are the coins of Chia's test network, which are worth nothing.");
  expect(words(some)).not.toContain('another computer');
});

it('says where the money goes, if not into the wallet here', () => {
  expect(words(pricePageHtml(till({ price: PRICE, isElsewhere: true }), [], null))).toContain("It goes into your wallet on another computer. Press the price again to have it in this computer's.");
  const old = pricePageHtml(till({ net: null, besides: '0.01 TXCH' }), [], null);
  expect(presses(old).filter((press) => press.startsWith('price:'))).toEqual(['price:0']);
  expect(lit(old)).toEqual([]);
  expect(words(old)).toContain('They pay 0.01 TXCH. No wallet on this computer can take it. NOTHING takes that off.');
  expect(words(pricePageHtml(till({ price: PRICE, besides: '0.01 XCH' }), [], null))).toContain('They pay 0.01 XCH instead, if they have that.');
});

it('has the players to pick from who goes free, and those who do already', () => {
  const html = pricePageHtml(till({ free: [ben] }), [ann], null);
  expect(presses(html).filter((press) => press.startsWith('free:'))).toEqual(['free:ann', 'free:ben']);
  expect(lit(html)).toContain('free:ben');
  expect(html).toContain('&lt;B&gt;BEN');
  expect(words(pricePageHtml(till(), [], null))).toContain('Nobody to pick from');
  const full = Array.from({ length: MOST_FREE }, (_, i) => ({ key: `k${i}`, name: `N${i}` }));
  const all = pricePageHtml(till({ free: full }), [ann, full[0]], null);
  expect(presses(all)).not.toContain('free:ann');
  expect(presses(all)).toContain('free:k0');
  expect(words(all)).toContain(`No more than ${MOST_FREE} names fit on it.`);
});

it('shows how each sale stands, and has a button to collect what was paid', () => {
  const html = salesPageHtml(till({ sales: [sale('coming'), sale('paid'), sale('paid', { coin: 'c2' }), sale('collected'), sale('missing', { by: ben }), sale('returned'), sale('moving'), sale('elsewhere')] }), null, NOW);
  expect(words(html)).toMatch(/^COLLECT 0\.02 TXCH It goes into your wallet\./);
  expect(words(html)).toContain('Ann · 0.01 TXCH · 1 min ago It is on its way.');
  expect(html).toContain('&lt;b&gt;Ben</b>');
  expect(words(html)).toContain('It never came. They pay it with their next clone here.');
  expect(words(html)).toContain('It went to your wallet on another computer.');
  expect(presses(html)).toEqual(['collect', 'back:c-paid', 'back:c2', 'back:c-collected']);
  expect(words(salesPageHtml(till(), null, NOW))).toBe('Nobody has paid for a clone here yet.');
  expect(words(salesPageHtml(till(), { says: 'Your wallet is <empty>.', isBad: true }, NOW))).toContain('&lt;empty&gt;');
});

it('shows the latest of many', () => {
  const many = Array.from({ length: MOST_SHOWN + 3 }, (_, i) => sale('collected', { coin: `c${i}` }));
  const html = salesPageHtml(till({ sales: many }), null, NOW);
  expect(presses(html)).toHaveLength(MOST_SHOWN);
  expect(words(html)).toContain('3 older ones are not shown.');
});

it('tells the owner what came in, and what never did', () => {
  expect(paidNews([sale('paid')], TESTNET11)).toBe('Ann paid 0.01 TXCH for a clone here.');
  expect(paidNews([sale('paid'), sale('paid')], TESTNET11)).toBe('2 payments for clones here came in: 0.02 TXCH.');
  expect(missingNews([sale('missing')], TESTNET11)).toBe("Ann's payment of 0.01 TXCH for a clone here never came. They pay it with their next one.");
});
