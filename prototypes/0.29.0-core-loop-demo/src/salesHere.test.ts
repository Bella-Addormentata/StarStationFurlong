/** 🧾 The till of a player in their own room, and the pages for it on a clone vat's panel (salesHere.ts, vatStock.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const { kept, told } = vi.hoisted(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { kept.set(k, v); },
    removeItem: (k: string) => { kept.delete(k); },
  });
  return { kept, told: [] as string[] };
});
vi.mock('./tellNews', () => ({ tellNews: (news: { says: string }[]) => void told.push(...news.map(({ says }) => says)) }));

import { MAINNET } from './chiaNetwork';
import { tryCloneRules } from './cloneCost';
import { BEFORE_CLONES_COST } from './cloneTestKit';
import { importRecoveryKey, previewRecoveryKey } from './keypair';
import { LEAST_PRICE, NETWORK_FEE, setPayLane } from './pay';
import { TestChain, saleKeyOf } from './payTestKit';
import type { Price } from './priceTag';
import { feeOf, isPurchase, payNow, signFor, tendPurchases, type Fee, type Purchase } from './purchases';
import { bindSales, givenBackAt, tagIn, writeTag } from './salesDoc';
import { collectSales, giveBack, priceHere, setPrice, tendTill, tillHere, toggleFree } from './salesHere';
import { vatStock } from './vatStock';

const players = ['kim', 'robin', 'sam'];
const seedOf = (who: string): string => Buffer.alloc(32, 1 + players.indexOf(who)).toString('base64url');
const keyOf = (who: string): string => previewRecoveryKey(seedOf(who))!.pub;
const PRICE = 10 * LEAST_PRICE;
let chain: TestChain;
let doc: Y.Doc;
let room = '';
/** This player is at the game now, with this wallet. */
function plays(who: string, wallet = who): void {
  importRecoveryKey(seedOf(who));
  chain.play(wallet);
}
/** Robin comes and pays, or tries to. */
async function buys(who = 'robin'): Promise<Purchase> {
  plays(who);
  const signed = await signFor(doc, room, 'clone', feeOf(doc, room, 'clone') as Fee);
  if (!isPurchase(signed)) throw new Error(signed.why);
  await payNow(doc, signed);
  plays('kim');
  return signed;
}
let clock = BEFORE_CLONES_COST - 60 * 24 * 3_600_000;
/** Kim's game looks for what came in, some minutes later. */
async function tends(minutes = 10): Promise<void> {
  clock += minutes * 60_000;
  vi.setSystemTime(clock);
  await tendTill();
}
const till = () => tillHere('clone')!;
const states = (): string[] => till().sales.map(({ state }) => state);
let rooms = 0;

beforeEach(async () => {
  vi.useFakeTimers({ now: (clock += 24 * 3_600_000) });
  kept.clear();
  told.length = 0;
  chain = new TestChain();
  for (const who of players) chain.has.set(who, 100 * PRICE);
  room = `spa-${(rooms += 1)}`; // (what the node said of the others is kept for as long as the game runs)
  doc = new Y.Doc();
  for (const who of players) doc.getMap('players').set(who, { name: who, keyB64: keyOf(who) });
  doc.getMap('roomInfo').set('owner', 'kim');
  bindSales(doc, room);
  plays('kim');
});
afterEach(() => {
  vi.useRealTimers();
  setPayLane(null);
  tryCloneRules(false);
});

describe('the price', () => {
  it('is one that the owner sets, to be paid into the wallet of this computer', async () => {
    expect(till()).toMatchObject({ price: 0, besides: '', free: [], isElsewhere: false, sales: [] });
    expect(priceHere('clone')).toBe('');
    expect(await setPrice('clone', PRICE)).toBeNull();
    expect(tagIn(doc, room, 'clone')!.prices).toEqual([{ coin: 'xch', net: 'testnet11', amount: PRICE, key: saleKeyOf('kim', room) }]);
    expect(till().price).toBe(PRICE);
    plays('robin');
    expect(tillHere('clone')).toBeNull();
    expect(priceHere('clone')).toBe('0.01 TXCH');
    await setPrice('clone', 5 * PRICE);
    toggleFree('clone', { key: keyOf('robin'), name: 'Robin' });
    expect(tagIn(doc, room, 'clone')).toMatchObject({ prices: [{ amount: PRICE }], free: [] });
    plays('kim');
    expect(await setPrice('clone', 0)).toBeNull();
    expect(tagIn(doc, room, 'clone')!.prices).toEqual([]);
  });

  it('is not set where the wallet does not answer', async () => {
    chain.instead.set('key', null);
    expect(await setPrice('clone', PRICE)).toEqual({ says: "This computer's node does not answer. Try again in a moment.", isBad: true });
    chain.instead.set('key', { ok: false, why: 'off', error: 'the wallet is switched off' });
    expect(await setPrice('clone', PRICE)).toEqual({ says: 'The wallet is switched off.', isBad: true });
    expect(tagIn(doc, room, 'clone')).toBeNull();
  });

  it('names who goes free, with or without one', async () => {
    const robin = { key: keyOf('robin'), name: 'Robin' };
    toggleFree('clone', robin);
    expect(till().free).toEqual([robin]);
    await setPrice('clone', PRICE);
    expect(till().free).toEqual([robin]);
    plays('robin');
    expect(feeOf(doc, room, 'clone')).toBeUndefined();
    plays('kim');
    toggleFree('clone', robin);
    expect(till()).toMatchObject({ free: [], price: PRICE });
  });

  it('that is paid into the wallet of another computer says so, until it is set here', async () => {
    plays('kim', "kim's laptop");
    await setPrice('clone', PRICE);
    plays('kim');
    expect(till().isElsewhere).toBe(false); // (the wallet has not been asked here)
    await tendTill(true);
    expect(till().isElsewhere).toBe(true);
    await setPrice('clone', PRICE);
    expect(till().isElsewhere).toBe(false);
    expect(tagIn(doc, room, 'clone')!.prices).toHaveLength(1);
  });

  it('🛑 is none on real coins, where one from before can only be taken off', async () => {
    const onMain = () => setPayLane({ net: () => MAINNET, ask: chain.node('kim').ask });
    onMain();
    expect(tillHere('clone')).toBeNull();
    expect(await setPrice('clone', PRICE)).toBeNull();
    expect(chain.asked).toEqual([]);
    expect(tagIn(doc, room, 'clone')).toBeNull();
    plays('kim');
    await setPrice('clone', PRICE);
    onMain();
    expect(till()).toMatchObject({ net: null, price: 0, besides: '0.01 TXCH', sales: [] });
    expect(priceHere('clone')).toBe('0.01 TXCH');
    await setPrice('clone', 0);
    expect(tillHere('clone')).toBeNull();
    expect(priceHere('clone')).toBe('');
  });

  it('in a coin that this wallet does not know stays beside it, until there is none at all', async () => {
    const real: Price = { coin: 'xch', net: 'mainnet', amount: PRICE, key: saleKeyOf('kim', room) };
    writeTag(doc, room, 'clone', { prices: [real], free: [] });
    expect(till()).toMatchObject({ price: 0, besides: '0.01 XCH' });
    await setPrice('clone', 2 * PRICE);
    await setPrice('clone', PRICE);
    expect(tagIn(doc, room, 'clone')!.prices).toEqual([{ ...real, net: 'testnet11' }, real]);
    expect(till()).toMatchObject({ price: PRICE, besides: '0.01 XCH' });
    expect(priceHere('clone')).toBe('0.01 TXCH');
    await setPrice('clone', 0);
    expect(till()).toMatchObject({ price: 0, besides: '' });
  });
});

describe('the sales', () => {
  beforeEach(() => setPrice('clone', PRICE));

  it('are on their way, then paid, which the owner hears once', async () => {
    await buys();
    expect(states()).toEqual(['coming']);
    await tends();
    expect(states()).toEqual(['coming']);
    expect(told).toEqual([]);
    chain.settle();
    await tends();
    expect(states()).toEqual(['paid']);
    expect(told).toEqual([expect.stringMatching(/^🧾 .+ paid 0\.01 TXCH for a clone here\.$/)]);
    await tends();
    await tendTill(true);
    expect(told).toHaveLength(1);
  });

  it('go into the wallet with one button, all at once', async () => {
    await buys();
    await buys('sam');
    chain.settle();
    await tends();
    expect(told).toEqual(['🧾 2 payments for clones here came in: 0.02 TXCH.']);
    const had = chain.has.get('kim')!;
    expect(await collectSales()).toEqual({ says: '0.0198 TXCH is on its way into your wallet. The network took 0.0002 TXCH.' });
    expect(chain.has.get('kim')).toBe(had + 2 * PRICE - 2 * NETWORK_FEE);
    expect(states()).toEqual(['moving', 'moving']);
    expect(await collectSales()).toBeNull();
    await tends();
    expect(states()).toEqual(['collected', 'collected']);
  });

  it('are there again where that did not go through', async () => {
    await buys();
    chain.settle();
    await tends();
    chain.instead.set('collect', { ok: false, why: 'chain' });
    expect(await collectSales()).toMatchObject({ isBad: true });
    expect(states()).toEqual(['paid']);
    chain.instead.set('collect', { ok: true, moved: { sales: 1, amount: PRICE - NETWORK_FEE, fee: NETWORK_FEE } });
    await collectSales();
    expect(states()).toEqual(['moving']);
    await tends(40);
    expect(states()).toEqual(['paid']);
  });

  it('that never come the owner hears of once, and the buyer pays them with the next', async () => {
    const lost = await buys();
    chain.settle('gone');
    await tends();
    expect(states()).toEqual(['missing']);
    expect(told).toEqual([expect.stringContaining("'s payment of 0.01 TXCH for a clone here never came. They pay it with their next one.")]);
    await tends();
    expect(told).toHaveLength(1);
    plays('robin');
    await tendPurchases(() => {});
    expect(await buys()).toMatchObject({ amount: 2 * PRICE, n: lost.n + 1 });
  });

  it('that are none count as missing, whatever their record says', async () => {
    const real = await buys();
    plays('sam');
    const { writeSale } = await import('./salesDoc');
    writeSale(doc, { room, what: 'clone', n: 7, coin: real.coin.replace(/^../, 'ff'), amount: PRICE, net: 'testnet11', key: real.key, ends: 9, by: { key: keyOf('sam'), name: 'Sam' }, at: clock });
    plays('kim');
    chain.settle();
    await tends();
    expect(states().sort()).toEqual(['missing', 'paid']);
  });

  it('can be given back, before they are collected and after', async () => {
    const one = await buys();
    const two = await buys('sam');
    chain.settle();
    await tends();
    const had = chain.has.get('robin')!;
    expect(await giveBack(one.coin)).toEqual({ says: expect.stringMatching(/^0\.0099 TXCH goes back to .+\. The network took 0\.0001 TXCH\.$/) });
    expect(chain.has.get('robin')).toBe(had + PRICE - NETWORK_FEE);
    expect(states()).toEqual(['paid', 'returned']);
    expect(givenBackAt(doc, room, one.coin)).toBe(clock);
    expect(await giveBack(one.coin)).toBeNull(); // not twice
    await collectSales();
    await tends();
    expect(states()).toEqual(['collected', 'returned']);
    expect(await giveBack(two.coin)).toMatchObject({ says: expect.stringContaining('goes back to') });
    expect(states()).toEqual(['returned', 'returned']);
    expect(await giveBack('no such coin')).toBeNull();
  });

  it('are not given back twice by another computer of the owner either, whose wallet they are not in', async () => {
    const one = await buys();
    chain.settle();
    await tends();
    await giveBack(one.coin);
    kept.delete('ssf-sales');
    await tends();
    expect(states()).toEqual(['returned']);
    const two = await buys('sam');
    chain.settle();
    plays('kim', "kim's laptop");
    await setPrice('clone', PRICE); // (the wallet of this one is asked for its key)
    expect(states()).toEqual(['elsewhere', 'returned']);
    expect(await giveBack(two.coin)).toBeNull();
    expect(await collectSales()).toBeNull();
  });

  it('are looked for in the room itself, and by its owner alone', async () => {
    await buys();
    chain.settle();
    chain.asked.length = 0;
    plays('robin');
    await tends();
    expect(chain.asked).toEqual([]);
    plays('kim');
    const other = new Y.Doc();
    bindSales(other, 'elsewhere');
    await tends();
    expect(chain.asked).toEqual([]);
    bindSales(doc, room);
    await tends();
    expect(told).toHaveLength(1);
  });
});

describe('on the panel of the vat', () => {
  const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const sam = { key: keyOf('sam'), name: 'Sam' };

  it('has a page for the price and one for the sales, for the owner alone', async () => {
    expect(vatStock('v', false)?.html() ?? '').not.toContain('data-press'); // (not before clones take anything)
    tryCloneRules(true);
    const panel = vatStock('v', false, () => [sam])!;
    expect(panel.html()).toContain('data-press="page:price"');
    await panel.press('page:price');
    expect(words(panel.html())).toContain('WHAT VISITORS PAY for a clone here, in TXCH');
    expect(panel.html()).toContain(`data-press="free:${sam.key}"`);
    const asking = panel.press(`price:${PRICE}`);
    expect(words(panel.html())).toContain('Asking your wallet…');
    await panel.press('price:0'); // (one thing at a time)
    await asking;
    expect(words(panel.html())).not.toContain('Asking your wallet…');
    expect(till().price).toBe(PRICE);
    await panel.press(`free:${sam.key}`);
    expect(till().free).toEqual([sam]);
    await panel.press('free:nobody');
    expect(till().free).toEqual([sam]);
    const sold = await buys();
    chain.settle();
    await panel.press('page:sales');
    await vi.waitFor(() => expect(words(panel.html())).toContain('COLLECT 0.01 TXCH'));
    await panel.press('collect');
    expect(words(panel.html())).toContain('0.0099 TXCH is on its way into your wallet.');
    await panel.press('page:sales');
    await panel.press(`back:${sold.coin}`);
    expect(words(panel.html())).not.toContain('goes back to'); // (it is on its way into the wallet just now)
    plays('robin');
    expect(panel.html()).not.toContain('data-press="page:');
    expect(words(panel.html())).not.toContain('COLLECT');
  });

  it('has neither on the official station, where clones are free', () => {
    tryCloneRules(true);
    expect(vatStock('v', true)!.html()).not.toContain('page:');
  });
});
