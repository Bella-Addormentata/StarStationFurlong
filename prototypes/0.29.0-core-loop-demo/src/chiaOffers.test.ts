// chiaOffers.ts: what the game asks its node of trades on Chia, and how it reads the answers.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TESTNET11 } from './chiaNetwork';
import { askOffers, noOfferWords, readOffersReply, setOffersLane, type OfferAsk, type OffersReply } from './chiaOffers';
import { payloadOf } from './payTestKit';
import { setPayLane } from './pay';

const read = (answer: object): OffersReply | null => readOffersReply(payloadOf({ net: 'testnet11', ...answer }), TESTNET11);
const ID = 'ab'.repeat(32);
const [give, want] = [{ asset: ID, amount: 3_000 }, { amount: 60_000_000_000 }];
const terms = { give, want, ends: 1_700_000_000 };
const trade = { give, want, ends: 1_700_000_000_000 };

describe('an answer of the node\'s about a trade', () => {
  it('is read as the node writes it', () => {
    // (Each as chia_offer.rs has it, whose tests pin the same.)
    expect(read({ op: 'weigh', ok: true, holds: 5_000 })).toEqual({ ok: true, holds: 5_000 });
    expect(read({ op: 'make', ok: true, holds: 5_000, offer: { id: ID, ...terms, own: true, text: 'offer1q' } })).toEqual({ ok: true, holds: 5_000, offer: { id: ID, ...trade, own: true, text: 'offer1q' } });
    expect(read({ op: 'check', ok: true, offer: { id: ID, ...terms, fee: 600 } })).toEqual({ ok: true, offer: { id: ID, ...trade, own: false, fee: 600 } });
    expect(read({ op: 'take', ok: true, sent: { coin: ID, ...give, fee: 600 }, unanswered: 'no word' })).toEqual({ ok: true, sent: { ...give, fee: 600 }, unanswered: true });
    expect(read({ op: 'back', ok: true, sent: { coin: ID, amount: 5, fee: 600 } })).toEqual({ ok: true, sent: { amount: 5, fee: 600 } });
    const [open, landing] = [{ id: ID, word: 'open', moving: true, ...terms }, { id: ID, word: 'landing', got: true, height: 7, ...terms, text: 'offer1q' }];
    expect(read({ op: 'look', ok: true, seen: [open, null, landing] })).toEqual({
      ok: true, seen: [{ id: ID, word: 'open', moving: true, got: false, ...trade }, null, { id: ID, word: 'landing', moving: false, got: true, ...trade, text: 'offer1q' }],
    });
    for (const word of ['open', 'landing', 'paid', 'back', 'ended', 'unknown']) expect(read({ ok: true, seen: [{ id: ID, word, ...terms }] })?.seen).toMatchObject([{ word }]);
    expect(read({ op: 'make', ok: false, why: 'short', error: 'too little', reach: 12 })).toEqual({ ok: false, why: 'short', error: 'too little', reach: 12 });
    expect(read({ op: 'make', ok: false, why: 'a new one', error: 'odd' })).toEqual({ ok: false, why: 'refused', error: 'odd' });
  });

  it('says of a lot how much is left of it, and who bought some', () => {
    const [lot, read_] = [{ ...terms, least: 1_000 }, { ...trade, least: 1_000 }];
    expect(read({ op: 'make', ok: true, holds: 3_000, offer: { id: ID, ...lot, own: true, text: 'partial1q' } })?.offer).toEqual({ id: ID, ...read_, own: true, text: 'partial1q' });
    expect(read({ op: 'check', ok: true, offer: { id: ID, ...lot, fee: 700, left: 2_000, cost: 20_000_000_000 } })?.offer).toEqual({ id: ID, ...read_, own: false, fee: 700, left: 2_000, cost: 20_000_000_000 });
    expect(read({ op: 'take', ok: true, sent: { coin: ID, asset: ID, amount: 1_000, fee: 700, after: 0 } })?.sent).toEqual({ asset: ID, amount: 1_000, fee: 700, coin: ID, after: 0 });
    const parts = [{ amount: 1_000, cost: 5, height: 7 }, { amount: 1_500, cost: 6, height: 9, landing: true, coin: ID }];
    const seen = (over: object): unknown => read({ op: 'look', ok: true, seen: [{ id: ID, word: 'open', ...lot, left: 500, parts, ...over }] })?.seen?.[0];
    const said = { id: ID, word: 'open', moving: false, got: false, ...read_, left: 500, parts: [{ amount: 1_000, cost: 5, landing: false }, { amount: 1_500, cost: 6, landing: true, coin: ID }] };
    expect(seen({})).toEqual(said);
    expect(seen({ apart: ID, got: true, moving: true })).toEqual({ ...said, apart: ID, got: true, moving: true });
    expect(seen({ left: 0, parts: [], word: 'back' })).toMatchObject({ left: 0, parts: [], word: 'back' });
    // (What an older node says of it is not enough, and nothing is made up.)
    for (const over of [{ left: undefined }, { left: -1 }, { parts: undefined }, { parts: 'x' }, { parts: [{ amount: 1 }] }, { parts: [{ cost: 1 }] }, { parts: [...parts, { amount: 1, cost: 'x' }] }, { least: 'x' }]) expect([over, seen(over)]).toEqual([over, undefined]);
    expect(seen({ apart: true, parts: [{ ...parts[0], landing: 'yes', coin: 7 }] })).toEqual({ ...said, parts: [{ amount: 1_000, cost: 5, landing: false }] });
    expect(read({ ok: true, offer: { id: ID, ...terms, least: 1.5 } })).toEqual({ ok: true });
    expect(read({ op: 'check', ok: true, offer: { id: ID, ...lot, fee: 700, left: -1, cost: 'x' } })?.offer).toEqual({ id: ID, ...read_, own: false, fee: 700 });
    // (Which part it is and how many there were before say something only together.)
    for (const over of [{ coin: ID }, { after: 0 }, { coin: 7, after: 0 }, { coin: ID, after: -1 }]) expect([over, read({ op: 'take', ok: true, sent: { ...give, fee: 700, ...over } })?.sent]).toEqual([over, { ...give, fee: 700 }]);
  });

  it('says of one that another wallet made that it has no end', () => {
    const { ends: _, ...endless } = terms;
    expect(read({ op: 'check', ok: true, offer: { id: ID, ...endless, fee: 600 } })?.offer).toEqual({ id: ID, give, want, ends: Infinity, own: false, fee: 600 });
    expect(read({ op: 'look', ok: true, seen: [{ id: ID, word: 'open', ...endless }] })?.seen).toMatchObject([{ word: 'open', ends: Infinity }]);
  });

  it('says what there is of Splash, and what came in from it', () => {
    const splash = { runs: true, peers: 0, hook: 'http://127.0.0.1:8080/api/splash', heard: 3, last: 1_700_000_000 };
    expect(read({ op: 'splash', ok: true, splash })).toEqual({ ok: true, splash: { ...splash, last: 1_700_000_000_000 } });
    expect(read({ op: 'show', ok: true, splash: { runs: false, heard: 0 } })).toEqual({ ok: true, splash: { runs: false, heard: 0 } });
    expect(read({ op: 'splash', ok: true, splash: { runs: true, heard: 0, peers: 'x', hook: 7, last: -1 } })).toEqual({ ok: true, splash: { runs: true, heard: 0 } });
    for (const odd of [7, null, {}, { runs: 'yes', heard: 0 }, { runs: true }, { runs: true, heard: -1 }]) expect([odd, read({ ok: true, splash: odd })]).toEqual([odd, { ok: true }]);
    expect(read({ op: 'show', ok: false, why: 'nosplash', error: 'none' })).toEqual({ ok: false, why: 'nosplash', error: 'none' });
    const { ends: _, ...endless } = terms;
    const heard = [{ id: ID, ...terms, least: 1_000, text: 'partial1q', at: 1_600_000_000 }, { id: ID, ...endless, text: 'offer1q', at: 1_500_000_000 }];
    expect(read({ op: 'heard', ok: true, outside: heard })).toEqual({
      ok: true, outside: [{ id: ID, ...trade, least: 1_000, text: 'partial1q', at: 1_600_000_000_000 }, { id: ID, give, want, ends: Infinity, text: 'offer1q', at: 1_500_000_000_000 }],
    });
    for (const odd of ['x', [7], [{ ...heard[0], text: 7 }], [{ ...heard[0], at: 'x' }], [heard[1], { ...heard[0], ends: null }]]) expect(read({ ok: true, outside: odd })).toEqual({ ok: true });
  });

  it('is left out where a part of it is something else, and never half read', () => {
    const odd = [{ id: 7 }, { give: undefined }, { want: { amount: -1 } }, { want: { amount: 1, asset: 7 } }, { give: { asset: ID, amount: 1.5 } }, { ends: 'now' }, { ends: null }];
    const bad: object[] = [
      { holds: -1 }, { holds: 'x' }, { sent: { amount: 1 } }, { sent: { fee: 1 } }, { seen: 'x' }, { seen: [7] }, { seen: [{ id: ID, ...terms }] }, { seen: [null, { id: ID, word: 'sold', ...terms }] },
      ...odd.map((over) => ({ offer: { id: ID, ...terms, ...over } })), ...odd.map((over) => ({ seen: [{ id: ID, word: 'open', ...terms, ...over }] })),
    ];
    for (const one of bad) expect(read({ ok: true, ...one }), JSON.stringify(one)).toEqual({ ok: true });
    expect(read({ ok: true, offer: { id: ID, ...terms, own: 'yes', text: 7, fee: 'x' } })).toEqual({ ok: true, offer: { id: ID, ...trade, own: false } });
    expect(read({ ok: true, seen: [{ id: ID, word: 'open', ...terms, moving: 'yes', got: 1, text: 7 }] })).toEqual({ ok: true, seen: [{ id: ID, word: 'open', ...trade, moving: false, got: false }] });
    for (const none of ['', 'no base64 !', payloadOf([]), payloadOf({ net: 'testnet11' }), null, 7]) expect(readOffersReply(none, TESTNET11)).toBeNull();
    expect(readOffersReply(payloadOf({ ok: true, net: 'mainnet', holds: 1 }), TESTNET11)).toEqual({ ok: false, why: 'mainnet' });
  });
});

describe('a question to it', () => {
  const asked: OfferAsk[] = [];
  let net: unknown = TESTNET11;
  beforeEach(() => {
    asked.length = 0;
    net = TESTNET11;
    setPayLane({ net: () => net as typeof TESTNET11, ask: () => Promise.reject(new Error('not here')) });
  });
  afterEach(() => {
    setPayLane(null);
    setOffersLane(null);
  });

  it('goes out on a test network alone, and has an answer whatever becomes of it', async () => {
    const ask: OfferAsk = { op: 'look', offers: ['offer1q'] };
    expect(await askOffers(ask)).toEqual({ ok: false, why: 'mainnet' }); // no way to a node
    setOffersLane((one) => {
      asked.push(one);
      return Promise.resolve(payloadOf({ op: 'look', ok: true, net: 'testnet11', seen: [null] }));
    });
    expect(await askOffers(ask)).toEqual({ ok: true, seen: [null] });
    expect(asked).toEqual([ask]);
    for (const other of [null, undefined, { ...TESTNET11, id: 'mainnet', test: false }]) {
      net = other;
      expect(await askOffers(ask)).toEqual({ ok: false, why: 'mainnet' });
    }
    expect(asked).toHaveLength(1);
    net = TESTNET11;
    for (const lane of [() => Promise.resolve(null), () => Promise.reject(new Error('gone')), () => Promise.resolve('no answer')]) {
      setOffersLane(lane);
      expect(await askOffers(ask)).toEqual({ ok: false, why: 'silent' });
    }
  });

  it('names an end in seconds, as the node counts, and never a later one', async () => {
    setOffersLane((one) => {
      asked.push(one);
      return Promise.resolve(null);
    });
    await askOffers({ op: 'weigh', give, want, ends: 1_700_000_000_999 });
    await askOffers({ op: 'make', give, want, ends: 1_700_000_000_000, holds: 3_000 });
    await askOffers({ op: 'weigh', give, want, ends: 1_700_000_000_000, least: 1_000 });
    expect(asked).toEqual([{ op: 'weigh', ...terms }, { op: 'make', ...terms, holds: 3_000 }, { op: 'weigh', ...terms, least: 1_000 }]);
  });
});

describe('the words', () => {
  it('say what the player can do about it, by what they wanted', () => {
    const words = (why: OffersReply['why'], was: 'offer' | 'buy' | 'back', more: object = {}): string => noOfferWords({ ok: false, why, ...more }, TESTNET11, was);
    const each = (why: OffersReply['why'], more: object = {}): string[] => (['offer', 'buy', 'back'] as const).map((was) => words(why, was, more));
    expect(each('off')).toEqual(Array(3).fill('Your node has no wallet on Chia. The Bank can make you one.'));
    expect(each('empty')).toEqual([
      'There are none of its shares in your wallet.', 'Your wallet has no test coins. Get some in the Bank first.', "Your wallet has no test coins for the network's fee. Get some in the Bank first.",
    ]);
    expect(words('short', 'offer', { reach: 2_999 })).toBe('You can offer 2 shares at once just now, and no more.');
    expect(words('short', 'buy', { reach: 20_000_000_000 })).toBe('Your wallet can pay 0.02 TXCH just now, and no more.');
    expect(words('short', 'back')).toBe("Your wallet has too few test coins for the network's fee.");
    expect(each('busy').map((text) => text.includes('for sale already'))).toEqual([true, false, false]);
    expect(each('other').map((text) => text.includes('lie still'))).toEqual([true, false, false]);
    expect(words('gone', 'buy', { error: 'somebody has taken this offer' })).toBe('Somebody has taken this offer.');
    expect(words('gone', 'back')).toBe('That is over.');
    expect(words('refused', 'offer', { error: '32 offers of yours stand already' })).toBe('32 offers of yours stand already.');
    expect(words('taken', 'offer')).toBe('It was refused.');
    expect([words('fewer', 'buy', { reach: 8_000 }), words('fewer', 'buy', { reach: 1_000 })]).toEqual(['8 shares are left by now. Look at it again.', '1 share is left by now. Look at it again.']);
    for (const why of ['mainnet', 'chain', 'silent'] as const) expect(new Set(each(why, { error: 'x' })).size).toBe(1);
  });
});
