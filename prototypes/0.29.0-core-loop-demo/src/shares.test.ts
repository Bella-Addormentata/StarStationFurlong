// shares.ts: what the game asks its node of a company's shares on Chia, and how it reads the answers.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TESTNET11 } from './chiaNetwork';
import { payloadOf } from './payTestKit';
import { setPayLane } from './pay';
import { askShares, noWords, readSharesReply, setSharesLane, sharesWords, type SharesAsk, type SharesReply } from './shares';

const read = (answer: object): SharesReply | null => readSharesReply(payloadOf({ net: 'testnet11', ...answer }), TESTNET11);
const ID = 'ab'.repeat(32);

describe('an answer of the node\'s', () => {
  it('is read as the node writes it', () => {
    // (Each as chia_shares.rs has it, whose tests pin the same.)
    expect(read({ op: 'check', ok: true, cost: { fee: 540, total: 100_543 } })).toEqual({ ok: true, cost: { fee: 540, total: 100_543 } });
    expect(read({ op: 'found', ok: true, sent: { asset: ID, amount: 100_000, fee: 540 }, unanswered: 'no word' })).toEqual({ ok: true, sent: { asset: ID, amount: 100_000, fee: 540 }, unanswered: true });
    expect(read({ op: 'founded', ok: true, height: 7, founding: { asset: ID, height: 5, at: 1_700_000_000 } })).toEqual({ ok: true, height: 7, founding: { asset: ID, height: 5, at: 1_700_000_000_000 } });
    expect(read({ op: 'code', ok: true, height: 7 })).toEqual({ ok: true, height: 7 });
    expect(read({ op: 'have', ok: true, home: ID, address: 'txch1x', have: [{ units: 5_000, free: 0 }] })).toEqual({ ok: true, home: ID, address: 'txch1x', have: [{ units: 5_000, free: 0 }] });
    expect(read({ op: 'held', ok: true, height: 7, held: [0, 5_000] })).toEqual({ ok: true, height: 7, held: [0, 5_000] });
    const mark = { line: 'L', height: 5, at: 1_700_000_000, from: ID, units: 1_000 };
    const seen = { line: 'L', height: 5, at: 1_700_000_000_000, units: 1_000 };
    expect(read({ op: 'decided', ok: true, height: 7, mark, held: [1] })).toEqual({ ok: true, height: 7, mark: seen, held: [1] });
    expect(read({ op: 'marks', ok: true, height: 7, marks: [mark, { ...mark, asset: ID }], more: 'try again' })).toEqual({ ok: true, height: 7, marks: [seen, { ...seen, asset: ID }], more: true });
    expect(read({ op: 'prove', ok: true, proof: { key: 'k', sig: 's', to: ID } })).toEqual({ ok: true, proof: { key: 'k', sig: 's', to: ID } });
    expect(read({ op: 'proven', ok: true, proven: [ID, null] })).toEqual({ ok: true, proven: [ID, null] });
    expect(read({ op: 'was', ok: true, height: 7, was: [5_000, null, 0] })).toEqual({ ok: true, height: 7, was: [5_000, null, 0] });
    const sale = { height: 5, at: 1_700_000_000, units: 3_000, price: 60_000_000_000 };
    expect(read({ op: 'sales', ok: true, height: 7, sales: [sale], more: 'try again' })).toEqual({ ok: true, height: 7, sales: [{ ...sale, at: 1_700_000_000_000 }], more: true });
    expect(read({ op: 'found', ok: false, why: 'short', error: 'too little', reach: 12 })).toEqual({ ok: false, why: 'short', error: 'too little', reach: 12 });
    expect(read({ op: 'found', ok: false, why: 'a new one', error: 'odd' })).toEqual({ ok: false, why: 'refused', error: 'odd' });
  });

  it('is left out where a part of it is something else, and never half read', () => {
    for (const bad of [{ held: [1, 'x'] }, { held: [1, -1] }, { held: 'x' }, { held: [null] }, { was: [1, 'x'] }, { was: [-1] }, { proven: [ID, 7] }, { have: [{ units: 1 }] }, { marks: [{ line: 'L' }] }, { mark: 'x' }, { founding: { asset: ID } }, { cost: { fee: 1 } }, { sent: 7 }, { proof: { key: 'k' } }, { height: 1.5 }, { home: 7 },
      ...[{ height: 'x' }, { at: -1 }, { units: 0 }, { units: 1.5 }, { price: undefined }].map((over) => ({ sales: [{ height: 5, at: 1, units: 3_000, price: 1, ...over }] })), { sales: [null] }]) {
      expect(read({ ok: true, ...bad }), JSON.stringify(bad)).toEqual({ ok: true });
    }
    for (const none of ['', 'no base64 !', payloadOf([]), payloadOf({ net: 'testnet11' }), null, 7]) expect(readSharesReply(none, TESTNET11)).toBeNull();
    expect(readSharesReply(payloadOf({ ok: true, net: 'mainnet', held: [1] }), TESTNET11)).toEqual({ ok: false, why: 'mainnet' });
  });
});

describe('a question to it', () => {
  const asked: SharesAsk[] = [];
  let net: unknown = TESTNET11;
  beforeEach(() => {
    asked.length = 0;
    net = TESTNET11;
    setPayLane({ net: () => net as typeof TESTNET11, ask: () => Promise.reject(new Error('not here')) });
  });
  afterEach(() => {
    setPayLane(null);
    setSharesLane(null);
  });

  it('goes out on a test network alone, and has an answer whatever becomes of it', async () => {
    const ask: SharesAsk = { op: 'code', code: 'ACME' };
    expect(await askShares(ask)).toEqual({ ok: false, why: 'mainnet' }); // no way to a node
    setSharesLane((one) => {
      asked.push(one);
      return Promise.resolve(payloadOf({ op: 'code', ok: true, net: 'testnet11', height: 7 }));
    });
    expect(await askShares(ask)).toEqual({ ok: true, height: 7 });
    expect(asked).toEqual([ask]);
    for (const other of [null, undefined, { ...TESTNET11, id: 'mainnet', test: false }]) {
      net = other;
      expect(await askShares(ask)).toEqual({ ok: false, why: 'mainnet' });
    }
    expect(asked).toHaveLength(1);
    net = TESTNET11;
    for (const lane of [() => Promise.resolve(null), () => Promise.reject(new Error('gone')), () => Promise.resolve('no answer')]) {
      setSharesLane(lane);
      expect(await askShares(ask)).toEqual({ ok: false, why: 'silent' });
    }
  });
});

describe('the words', () => {
  it('say what the player can do about it', () => {
    const words = (why: SharesReply['why'], more: object = {}, isSending = false): string => noWords({ ok: false, why, ...more }, TESTNET11, isSending);
    expect(words('off')).toContain('The Bank can make you one.');
    expect(words('short', { reach: 20_000_000_000 })).toBe('That takes more test coins in one piece than your wallet has just now. The largest is 0.02 TXCH.');
    expect(words('taken', { error: 'no' })).toBe('Another company has this short name already. Pick another one.');
    expect(words('refused', { error: 'the shares of this company are made already' })).toBe('The shares of this company are made already.');
    expect(words('gone')).toBe('It was refused.');
    // Shares that are sent: it may be those that are too few, or the coins for the fee.
    expect(words('short', { reach: 2_000, error: 'units' }, true)).toBe('Your wallet can send 2 shares at once just now, and no more.');
    expect(words('short', { error: "the network's fee is paid in test coins: too few" }, true)).toBe("The network's fee is paid in test coins: too few.");
    expect(words('empty', { error: 'your wallet holds none of these units' }, true)).toBe('Your wallet holds none of these units.');
    expect(words('busy', {}, true)).toContain('Try again in a few minutes.');
    expect(words('other', { error: 'the network takes 12 mojos for it, more than you were shown' })).not.toContain('mojos');
    expect([0.5, 1, 2.5].map(sharesWords)).toEqual(['0.5 shares', '1 share', '2.5 shares']);
  });
});
