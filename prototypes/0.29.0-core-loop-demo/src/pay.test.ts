/** ⛓️💳 What the game asks its node for a payment between players, and how it reads the answers (pay.ts). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAINNET, TESTNET11, type ChiaNetwork } from './chiaNetwork';
import { LEAST_PRICE, NETWORK_FEE, SILENT, askToPay, coinsOf, mojosIn, paysOn, readPayReply, setPayLane, whyWords, type PayAsk } from './pay';
import { payloadOf } from './payTestKit';

afterEach(() => setPayLane(null));

/** The node is on this network, and answers this. */
function lane(net: ChiaNetwork | null | undefined, answer: () => Promise<unknown>) {
  const ask = vi.fn((_room: string, _ask: PayAsk) => answer());
  setPayLane({ net: () => net, ask });
  return ask;
}

describe('🛑 real coins', () => {
  it('are paid on no lane: only a test network counts', () => {
    expect(paysOn()).toBeNull();
    for (const net of [MAINNET, null, undefined]) {
      lane(net, async () => null);
      expect(paysOn()).toBeNull();
    }
    lane(TESTNET11, async () => null);
    expect(paysOn()).toBe(TESTNET11);
  });

  it('are not even asked for', async () => {
    const ask = lane(MAINNET, async () => payloadOf({ ok: true, net: 'mainnet', key: 'ab' }));
    for (const what of [{ op: 'key' }, { op: 'sign', key: 'ab', n: 1, amount: LEAST_PRICE }, { op: 'send', coin: 'cd' }] as const) {
      expect(await askToPay('spa', what)).toEqual({ ok: false, why: 'mainnet' });
    }
    expect(ask).not.toHaveBeenCalled();
  });

  it('an answer that comes from another network than the page knows of is none', async () => {
    lane(TESTNET11, async () => payloadOf({ ok: true, net: 'mainnet', key: 'ab' }));
    expect(await askToPay('spa', { op: 'key' })).toEqual({ ok: false, why: 'mainnet' });
  });
});

describe('the node', () => {
  it('hears of a sale only what it needs', async () => {
    const ask = lane(TESTNET11, async () => payloadOf({ op: 'look', ok: true, net: 'testnet11', sales: [{ coin: 'c1', word: 'paid', moved: true }, { coin: 'c2', word: 'landing' }] }));
    const sales = [{ n: 1, coin: 'c1', amount: 5, ends: 9, by: { key: 'robin', name: 'Robin' }, sig: 'x' }, { n: 2, coin: 'c2', amount: 6, ends: 9 }];
    expect(await askToPay('spa', { op: 'look', sales })).toEqual({ ok: true, sales: [{ coin: 'c1', word: 'paid', moved: true }, { coin: 'c2', word: 'landing', moved: false }] });
    expect(ask).toHaveBeenCalledWith('spa', { op: 'look', sales: [{ n: 1, coin: 'c1', amount: 5, ends: 9 }, { n: 2, coin: 'c2', amount: 6, ends: 9 }] });
  });

  it('that says nothing, or something else, is silent', async () => {
    for (const says of [null, 'no base64!', btoa('no JSON'), btoa('null'), btoa('7'), btoa('{"op":"key"}'), 5, undefined]) {
      lane(TESTNET11, async () => says);
      expect(await askToPay('spa', { op: 'key' })).toBe(SILENT);
    }
    lane(TESTNET11, async () => Promise.reject(new Error('gone')));
    expect(await askToPay('spa', { op: 'key' })).toBe(SILENT);
  });

  it('has only what has the right shape taken from its answer', () => {
    const read = (answer: object) => readPayReply(payloadOf({ net: 'testnet11', ...answer }), TESTNET11);
    const signed = { n: 1, coin: 'c', amount: 5, fee: 1, ends: 9 };
    expect(read({ ok: true, signed: { ...signed, extra: 1 } })).toEqual({ ok: true, signed });
    for (const gap of ['n', 'coin', 'amount', 'fee', 'ends']) expect(read({ ok: true, signed: { ...signed, [gap]: undefined } })).toEqual({ ok: true });
    for (const amount of [-1, 1.5, '5', null, 2 ** 60]) expect(read({ ok: true, signed: { ...signed, amount } })).toEqual({ ok: true });
    expect(read({ ok: true, sales: [null, { coin: 'c' }, { coin: 'c', word: 'paidd' }, { word: 'paid' }, { coin: 'd', word: 'gone', moved: 'yes' }] })).toEqual({ ok: true, sales: [{ coin: 'd', word: 'gone', moved: false }] });
    expect(read({ ok: true, moved: { sales: 2, amount: 7, fee: 1, coin: 'c' }, unanswered: 'no word' })).toEqual({ ok: true, moved: { sales: 2, amount: 7, fee: 1 }, unanswered: true });
    expect(read({ ok: false, why: 'short', reach: 3, error: 'not enough' })).toEqual({ ok: false, why: 'short', reach: 3, error: 'not enough' });
    expect(read({ ok: false, why: 'a later reason' })).toEqual({ ok: false, why: 'refused' });
  });
});

it('says an amount to the last mojo', () => {
  const says = [1, 20 * LEAST_PRICE, 1_000_000_000_000, 10_500_000_000_000, 0].map((mojos) => coinsOf(mojos, TESTNET11));
  expect(says).toEqual(['0.000000000001 TXCH', '0.02 TXCH', '1 TXCH', '10.5 TXCH', '0 TXCH']);
  expect(coinsOf(NETWORK_FEE, MAINNET)).toBe('0.0001 XCH');
});

it('reads an amount that somebody typed, to the last mojo, and nothing else for one', () => {
  expect(['0.02', ' .02 ', '1', '1.', '10.5', '0.000000000001', '007', '9007.199254740991', '0'].map(mojosIn)).toEqual([2e10, 2e10, 1e12, 1e12, 10.5e12, 1, 7e12, Number.MAX_SAFE_INTEGER, 0]);
  expect(['', ' ', '.', '-1', '1,5', '1e3', '0.0000000000001', '1 2', 'x', '0x1', '9007.199254740992', '10000', '12345678'].map(mojosIn)).toEqual(Array(13).fill(null));
  for (const mojos of [1, 20 * LEAST_PRICE, 10_500_000_000_000, 123_456_789_012_345]) expect(mojosIn(coinsOf(mojos, TESTNET11).replace(' TXCH', ''))).toBe(mojos);
});

it('says why nothing was paid', () => {
  const says = (reply: object): string => whyWords({ ok: false, ...reply }, TESTNET11);
  expect(says({ why: 'mainnet' })).toBe('Payments in real coins are not switched on.');
  expect(says({ why: 'empty' })).toBe('Your wallet is empty.');
  expect(says({ why: 'short', reach: LEAST_PRICE })).toBe('Your wallet can pay no more than 0.001 TXCH just now.');
  expect(says({ why: 'busy' })).toContain('Try again in a few minutes.');
  expect(says({ why: 'chain' })).toContain('The Chia network does not answer');
  expect(says(SILENT)).toBe("This computer's node does not answer. Try again in a moment.");
  expect(says({ why: 'off', error: 'the wallet is switched off' })).toBe('The wallet is switched off.');
  expect(says({ why: 'refused' })).toBe('It was refused.');
});
