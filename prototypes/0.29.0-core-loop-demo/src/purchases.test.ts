/** 🛍️ What a player buys of another one: what it costs them, and what becomes of the payment (purchases.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const { kept } = vi.hoisted(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (kept.has('full')) throw new Error('quota');
      kept.set(k, v);
    },
    removeItem: (k: string) => { kept.delete(k); },
  });
  return { kept };
});

import { MAINNET, TESTNET11 } from './chiaNetwork';
import { found, lend, letDo } from './companyBook';
import { companyBook, sign } from './companyBooks';
import { getIdentityPub, importRecoveryKey, previewRecoveryKey } from './keypair';
import { LEAST_PRICE, NETWORK_FEE, setPayLane } from './pay';
import { TestChain, saleKeyOf } from './payTestKit';
import type { PriceTag } from './priceTag';
import { callOff, feeOf, isOld, isPurchase, payNow, signFor, tendPurchases, type Fee, type Purchase } from './purchases';
import { beginDeed, deedIn } from './roomDeedDoc';
import { salesIn, writeTag } from './salesDoc';

const players = ['kim', 'robin', 'sam'];
const seedOf = (who: string): string => Buffer.alloc(32, 1 + players.indexOf(who)).toString('base64url');
const keyOf = (who: string): string => previewRecoveryKey(seedOf(who))!.pub;
let chain: TestChain;
/** This player is at the game now, on their own node. */
const plays = (who: string): void => {
  importRecoveryKey(seedOf(who));
  chain.play(who);
};

const PRICE = 10 * LEAST_PRICE;
let doc: Y.Doc;
/** Kim's Spa, where a clone costs this. */
function asks(amount = PRICE, over: Partial<PriceTag> = {}): void {
  plays('kim');
  writeTag(doc, 'spa', 'clone', { prices: amount > 0 ? [{ coin: 'xch', net: 'testnet11', amount, key: saleKeyOf('kim', 'spa') }] : [], free: [], ...over });
  plays('robin');
}
const fee = (): Fee => feeOf(doc, 'spa', 'clone') as Fee;
/** Robin's wallet signs what is asked. */
const signs = async (): Promise<Purchase> => {
  const signed = await signFor(doc, 'spa', 'clone', fee());
  if (!isPurchase(signed)) throw new Error(signed.why);
  return signed;
};
let clock = 1_800_000_000_000;
/** Robin's game looks after what is on its way, some minutes later. What it had to tell. */
async function tends(minutes = 10): Promise<Purchase[]> {
  clock += minutes * 60_000;
  vi.setSystemTime(clock);
  const missed: Purchase[] = [];
  await tendPurchases((one) => missed.push(one));
  return missed;
}
const askedFor = (op: string) => chain.asked.filter(({ ask }) => ask.op === op);

beforeEach(() => {
  vi.useFakeTimers({ now: (clock += 3_600_000) });
  kept.clear();
  chain = new TestChain();
  chain.has.set('robin', 100 * PRICE);
  doc = new Y.Doc();
  for (const who of players) doc.getMap('players').set(who, { name: who, keyB64: keyOf(who) });
  doc.getMap('roomInfo').set('owner', 'kim');
  asks();
});
afterEach(() => {
  vi.useRealTimers();
  setPayLane(null);
});

describe('what it costs', () => {
  it('is what the owner asks', () => {
    expect(fee()).toEqual({ net: TESTNET11, key: saleKeyOf('kim', 'spa'), amount: PRICE, owed: 0 });
    asks(2 * PRICE);
    expect(fee().amount).toBe(2 * PRICE);
  });

  it('is nothing without a price, for whom it names, and for whom the room is as good as theirs', () => {
    asks(PRICE, { free: [{ key: keyOf('robin'), name: 'Robin' }] });
    expect(feeOf(doc, 'spa', 'clone')).toBeUndefined();
    plays('sam');
    expect(feeOf(doc, 'spa', 'clone')).toBeDefined();
    plays('kim');
    expect(feeOf(doc, 'spa', 'clone')).toBeUndefined();
    asks(0);
    expect(feeOf(doc, 'spa', 'clone')).toBeUndefined();
    expect(feeOf(new Y.Doc(), 'spa', 'clone')).toBeUndefined();
  });

  it('is nothing for whom the company that the room is lent to lets build there', () => {
    plays('kim');
    beginDeed(doc, 'spa');
    const me = () => ({ key: getIdentityPub(), now: Date.now() });
    const { id: co } = sign(found(me(), 'Kim', 'Spa & Co', 'salt')) as { id: string };
    sign(letDo(companyBook(co)!, me(), keyOf('sam'), 'Sam', ['build']));
    sign(letDo(companyBook(co)!, me(), keyOf('robin'), 'Robin', ['fly']));
    const pays = (who: string): boolean => {
      plays(who);
      return feeOf(doc, 'spa', 'clone') !== undefined;
    };
    expect(['sam', 'robin'].map(pays)).toEqual([true, true]);
    plays('kim');
    sign(lend(companyBook(co)!, me(), 'spa', 'Spa', deedIn(doc, 'spa')!.head, true));
    expect(['sam', 'robin'].map(pays)).toEqual([false, true]);
  });

  it('🛑 is more than anybody can pay without a wallet for that coin, on real coins too', () => {
    for (const net of [MAINNET, null, undefined]) {
      setPayLane({ net: () => net, ask: async () => null });
      expect(feeOf(doc, 'spa', 'clone')).toEqual({ unpayable: '0.01 TXCH' });
    }
    asks(PRICE, { prices: [{ coin: 'xch', net: 'mainnet', amount: PRICE, key: saleKeyOf('kim', 'spa') }] });
    expect(feeOf(doc, 'spa', 'clone')).toEqual({ unpayable: '0.01 XCH' });
  });
});

describe('the payment', () => {
  it('is signed before they get it, and sent once they have it, with a record for the seller', async () => {
    const signed = await signs();
    expect(signed).toMatchObject({ n: 1, amount: PRICE, fee: NETWORK_FEE, room: 'spa', what: 'clone', net: 'testnet11', key: saleKeyOf('kim', 'spa'), state: 'signed' });
    expect(askedFor('send')).toHaveLength(0);
    expect(salesIn(doc, 'spa')).toEqual([]);
    await payNow(doc, signed);
    expect(chain.sales.get(signed.coin)).toMatchObject({ wallet: 'robin', amount: PRICE });
    const { state: _state, fee: _fee, ...sale } = signed;
    expect(salesIn(doc, 'spa')).toEqual([{ v: 1, ...sale, by: { key: getIdentityPub(), name: expect.any(String) }, sig: expect.any(String) }]);
    // The next one gets a number of its own.
    expect((await signs()).n).toBe(2);
  });

  it('is never sent when they called it off, or did not live to see it', async () => {
    const signed = await signs();
    callOff(signed);
    expect(askedFor('drop')).toMatchObject([{ ask: { op: 'drop', coin: signed.coin } }]);
    const left = await signs(); // …and the game was shut down then
    await signs();
    expect(JSON.parse(kept.get('ssf-purchases')!)).toHaveLength(1);
    await tends();
    expect(askedFor('send')).toHaveLength(0);
    expect(chain.sales.has(left.coin)).toBe(false);
  });

  it('that the wallet can not make says why', async () => {
    chain.has.set('robin', PRICE);
    expect(await signFor(doc, 'spa', 'clone', fee())).toMatchObject({ ok: false, why: 'short', reach: PRICE - NETWORK_FEE });
    chain.has.set('robin', 0);
    expect(await signFor(doc, 'spa', 'clone', fee())).toMatchObject({ why: 'empty' });
    chain.instead.set('sign', null);
    expect(await signFor(doc, 'spa', 'clone', fee())).toMatchObject({ why: 'silent' });
    chain.instead.set('sign', { ok: true });
    expect(await signFor(doc, 'spa', 'clone', fee())).toMatchObject({ ok: false, why: 'silent' });
    expect(kept.has('ssf-purchases')).toBe(false);
  });

  it('is to be signed anew after a while', async () => {
    const signed = await signs();
    expect(isOld(signed, clock + 5 * 60_000)).toBe(false);
    expect(isOld(signed, clock + 5 * 60_000 + 1)).toBe(true);
  });

  it('is forgotten once it arrived', async () => {
    await payNow(doc, await signs());
    expect(await tends()).toEqual([]);
    expect(JSON.parse(kept.get('ssf-purchases')!)).toMatchObject([{ state: 'sent' }]);
    chain.settle();
    expect(await tends()).toEqual([]);
    expect(kept.get('ssf-purchases')).toBe('[]');
    const looks = askedFor('look').length;
    await tends();
    expect(askedFor('look')).toHaveLength(looks);
  });

  it('goes out later where the node was busy, or silent', async () => {
    for (const says of [{ ok: false, why: 'busy' }, null]) {
      const signed = await signs();
      chain.instead.set('send', says);
      await payNow(doc, signed);
      expect(chain.sales.has(signed.coin)).toBe(false);
      await tends(1);
      expect(chain.sales.has(signed.coin)).toBe(true);
      chain.settle();
      await tends();
    }
    expect(kept.get('ssf-purchases')).toBe('[]');
  });

  it('that never arrives is told once, and owed with the next one there', async () => {
    const signed = await signs();
    await payNow(doc, signed);
    chain.settle('gone');
    expect(await tends()).toEqual([expect.objectContaining({ coin: signed.coin })]);
    expect(await tends()).toEqual([]);
    expect(fee()).toMatchObject({ amount: 2 * PRICE, owed: PRICE });
    // Not elsewhere: that is another seller's.
    asks(PRICE, { prices: [{ coin: 'xch', net: 'testnet11', amount: PRICE, key: saleKeyOf('kim', 'lab') }] });
    expect(fee()).toMatchObject({ amount: PRICE, owed: 0 });
    asks();
    const next = await signs();
    expect(next.amount).toBe(2 * PRICE);
    expect(fee().owed).toBe(PRICE); // (it isn't paid before it goes out)
    await payNow(doc, next);
    expect(fee()).toMatchObject({ amount: PRICE, owed: 0 });
    // …and if that one doesn't arrive either, they owe all of it.
    chain.settle('gone');
    expect(await tends()).toHaveLength(1);
    expect(fee()).toMatchObject({ amount: 3 * PRICE, owed: 2 * PRICE });
  });

  it('that the node forgot is looked for all the same, and owed if it isn\'t there', async () => {
    const signed = await signs();
    chain.instead.set('send', { ok: false, why: 'busy' });
    await payNow(doc, signed);
    callOffAtTheNode(signed);
    expect(await tends(1)).toEqual([]);
    chain.height += 1000;
    expect(await tends()).toHaveLength(1);
    expect(fee().owed).toBe(PRICE);
  });

  it('is looked for at each seller of its own', async () => {
    await payNow(doc, await signs());
    asks(PRICE, { prices: [{ coin: 'xch', net: 'testnet11', amount: PRICE, key: saleKeyOf('kim', 'lab') }] });
    await payNow(doc, await signs());
    chain.asked.length = 0;
    chain.settle();
    await tends();
    expect(new Set(askedFor('look').map(({ ask }) => (ask as { key?: string }).key))).toEqual(new Set([saleKeyOf('kim', 'spa'), saleKeyOf('kim', 'lab')]));
    expect(kept.get('ssf-purchases')).toBe('[]');
  });

  it('is looked for less and less often, and not on another network', async () => {
    await payNow(doc, await signs());
    await tends(0);
    const looks = askedFor('look').length;
    await tends(0.3); // 18 seconds
    expect(askedFor('look')).toHaveLength(looks);
    await tends(0.1);
    expect(askedFor('look')).toHaveLength(looks + 1);
    setPayLane({ net: () => MAINNET, ask: chain.node('robin').ask });
    await tends(60);
    expect(askedFor('look')).toHaveLength(looks + 1);
    chain.play('robin');
    await tends();
    expect(askedFor('look')).toHaveLength(looks + 2);
    await tends(4); // an hour after it: every 5 minutes
    expect(askedFor('look')).toHaveLength(looks + 2);
  });

  it('is known for as long as the game runs where storage is full', async () => {
    const signed = await signs();
    kept.set('full', 'yes');
    await payNow(doc, signed);
    chain.settle('gone');
    expect(await tends()).toHaveLength(1);
    expect(fee().owed).toBe(PRICE);
    kept.delete('full');
  });
});

/** The node was started anew, and has nothing of it any more. */
function callOffAtTheNode({ coin }: Purchase): void {
  void chain.node('robin').ask('spa', { op: 'drop', coin });
}
