import { describe, expect, it } from 'vitest';
import {
  asFaucetStatus,
  asMojos,
  blocksToMinutes,
  clearFaucetRoom,
  dishLine,
  failFaucetRequest,
  faucetPending,
  faucetPendingUnanswered,
  latestFaucetError,
  formatMojos,
  giftsLeft,
  grouped,
  jarLevel,
  keepWalletFigures,
  latestFaucetStatus,
  latestWalletError,
  markFaucetPending,
  openFaucetRoom,
  parseFaucetReply,
  setFaucetReply,
  type FaucetStatus,
} from './faucetDish';
import { MAINNET, TESTNET11 } from './chiaNetwork';

const status = (over: Partial<FaucetStatus> = {}): FaucetStatus => ({
  net: TESTNET11,
  address: 'txch1qqqq',
  puzzleHash: '00'.repeat(32),
  gift: 1,
  gap: 32,
  fee: 0,
  giveFee: 0,
  peak: 140,
  totalMojos: 1005n,
  coins: 2,
  ready: 1,
  nextReadyInBlocks: 22,
  canClaim: false,
  canGive: false,
  walletMojos: null,
  walletSpendableMojos: null,
  walletGiveMojos: null,
  walletPartial: false,
  walletSkipped: false,
  partial: false,
  note: '',
  spending: false,
  landing: false,
  snapshot: 0,
  ...over,
});

/** A status as the node puts it on the wire: mojo totals are decimal strings,
 *  and the network is its id (an unknown one for `net: null`). */
const wire = (over: Partial<FaucetStatus> = {}): Record<string, unknown> => {
  const { net, ...st } = status(over);
  return {
    ...st,
    network: net === null ? 'simulator0' : net.id,
    totalMojos: st.totalMojos.toString(),
    walletMojos: st.walletMojos === null ? null : st.walletMojos.toString(),
    walletSpendableMojos: st.walletSpendableMojos === null ? null : st.walletSpendableMojos.toString(),
    walletGiveMojos: st.walletGiveMojos === null ? null : st.walletGiveMojos.toString(),
  };
};

const b64 = (v: unknown): string => btoa(JSON.stringify(v));

describe('faucet dish: node replies', () => {
  it('parses a status reply and shape-guards it', () => {
    const reply = parseFaucetReply(b64({ op: 'status', ok: true, status: wire() }));
    expect(reply?.ok).toBe(true);
    expect(reply?.status?.coins).toBe(2);
    expect(reply?.status?.totalMojos).toBe(1005n);
    expect(reply?.status?.nextReadyInBlocks).toBe(22);
    expect(reply?.status?.partial).toBe(false);
    // nextReadyInBlocks null is a legal "everything is ready" value.
    expect(parseFaucetReply(b64({ op: 'status', ok: true, status: wire({ nextReadyInBlocks: null }) }))?.status?.nextReadyInBlocks).toBeNull();
    expect(parseFaucetReply(b64({ op: 'status', ok: true, status: wire({ partial: true }) }))?.status?.partial).toBe(true);
    // The wallet listing can be cut short too; an older node that never says so means "complete".
    expect(parseFaucetReply(b64({ op: 'status', ok: true, status: wire({ walletPartial: true }) }))?.status?.walletPartial).toBe(true);
    const older = wire() as Record<string, unknown>;
    delete older.walletPartial;
    expect(asFaucetStatus(older)?.walletPartial).toBe(false);
    // The node's settling flags ride along; an older node that sends none reads as "nothing in flight".
    expect(parseFaucetReply(b64({ op: 'status', ok: true, status: wire({ spending: true, landing: true }) }))?.status).toMatchObject({ spending: true, landing: true });
    expect(asFaucetStatus(older)).toMatchObject({ spending: false, landing: false });
    // The node's snapshot number rides along; an older node that sends none orders nothing (0).
    expect(parseFaucetReply(b64({ op: 'status', ok: true, status: wire({ snapshot: 12 }) }))?.status?.snapshot).toBe(12);
    delete older.snapshot;
    expect(asFaucetStatus(older)?.snapshot).toBe(0);
    expect(asFaucetStatus({ ...wire(), snapshot: 'twelve' })?.snapshot).toBe(0);
  });

  // 💸 The farmers' fees: the jar's for each gift, ours for each coin a GIVE
  // spends, and the largest gift our coins can pay once those are off.
  it('reads the fees and the largest gift, takes an older node\'s silence for none, and refuses a fee it cannot read', () => {
    const fees = { fee: 200_000_000, giveFee: 100_000_000 };
    const read = asFaucetStatus(wire({ ...fees, walletMojos: 5000n, walletSpendableMojos: 4000n, walletGiveMojos: 3000n }));
    expect(read).toMatchObject({ ...fees, walletMojos: 5000n, walletSpendableMojos: 4000n, walletGiveMojos: 3000n });
    // Nothing the wallet holds covers its own fee.
    expect(asFaucetStatus(wire({ ...fees, walletMojos: 1n, walletSpendableMojos: 1n, walletGiveMojos: 0n }))?.walletGiveMojos).toBe(0n);
    const older = wire({ walletMojos: 5000n, walletSpendableMojos: 4000n });
    for (const field of ['fee', 'giveFee', 'walletGiveMojos']) delete older[field];
    expect(asFaucetStatus(older)).toMatchObject({ fee: 0, giveFee: 0, walletGiveMojos: 4000n });
    delete older.walletSpendableMojos;
    expect(asFaucetStatus(older)?.walletGiveMojos).toBe(5000n);
    for (const bad of ['200000000', -1, 0.5, 2 ** 53, true, {}]) {
      expect(asFaucetStatus({ ...wire(), fee: bad }), `fee ${String(bad)}`).toBeNull();
      expect(asFaucetStatus({ ...wire(), giveFee: bad }), `giveFee ${String(bad)}`).toBeNull();
    }
    expect(asFaucetStatus({ ...wire(), walletGiveMojos: 'some' })).toBeNull();
  });

  it('keeps mojo totals exact past 2^53 and still reads a plain safe number', () => {
    // The node sends decimal strings; a JSON number would have rounded this.
    const big = parseFaucetReply(b64({ op: 'status', ok: true, status: { ...wire(), totalMojos: '18446744073709551615', walletMojos: '9007199254740993' } }));
    expect(big?.status?.totalMojos).toBe(18446744073709551615n);
    expect(big?.status?.walletMojos).toBe(9007199254740993n);
    // Spendable rides along as its own string; an older node that omits it means "all of it".
    const split = parseFaucetReply(b64({ op: 'status', ok: true, status: { ...wire(), walletMojos: '5000', walletSpendableMojos: '1200' } }));
    expect(split?.status?.walletSpendableMojos).toBe(1200n);
    const legacy = { ...wire(), walletMojos: '5000' } as Record<string, unknown>;
    delete legacy.walletSpendableMojos;
    expect(parseFaucetReply(b64({ op: 'status', ok: true, status: legacy }))?.status?.walletSpendableMojos).toBe(5000n);
    expect(asFaucetStatus({ ...wire(), walletSpendableMojos: 'some' })).toBeNull();
    // Several u64 coins can pass u64 together (the node sums in u128): 20 digits, up to 39, still exact.
    expect(asMojos('36893488147419103230')).toBe(36893488147419103230n);
    expect(asMojos('1'.repeat(39))).toBe(BigInt('1'.repeat(39)));
    expect(asMojos('1'.repeat(40))).toBeNull();
    expect(asMojos(1005)).toBe(1005n);
    expect(asMojos('0')).toBe(0n);
    expect(asMojos('-1')).toBeNull();
    expect(asMojos('1.5')).toBeNull();
    expect(asMojos(2 ** 53)).toBeNull();
    expect(asMojos(-1)).toBeNull();
  });

  it('rejects junk, bad shapes and negative numbers', () => {
    expect(parseFaucetReply('not base64 json')).toBeNull();
    expect(parseFaucetReply(b64({ ok: true }))).toBeNull();
    expect(parseFaucetReply(b64({ op: 'status', ok: true, status: { address: 1 } }))).toBeNull();
    expect(asFaucetStatus(wire({ coins: -1 }))).toBeNull();
    expect(asFaucetStatus({ ...wire(), ready: 'two' })).toBeNull();
    expect(asFaucetStatus({ ...wire(), walletMojos: 'lots' })).toBeNull();
    expect(asFaucetStatus({ ...wire(), totalMojos: '-5' })).toBeNull();
    // Counts are whole and non-negative: a fraction or a negative block count
    // would render as "1.5 MOJOS" or "REFILLS IN -3 BLOCKS" (round 22).
    expect(asFaucetStatus(wire({ ready: 1.5 }))).toBeNull();
    expect(asFaucetStatus(wire({ nextReadyInBlocks: -3 }))).toBeNull();
    expect(asFaucetStatus(wire({ nextReadyInBlocks: 2.5 }))).toBeNull();
    expect(asFaucetStatus(wire({ peak: 2 ** 53 }))).toBeNull();
    expect(asFaucetStatus({ ...wire(), snapshot: 1.5 })?.snapshot).toBe(0);
    expect(asFaucetStatus(wire({ snapshot: 12 }))?.snapshot).toBe(12);
  });

  it('keeps an error reply and a spent coin', () => {
    const err = parseFaucetReply(b64({ op: 'claim', ok: false, error: 'no mojo in the dish right now' }));
    expect(err).toEqual({ op: 'claim', ok: false, error: 'no mojo in the dish right now' });
    const took = parseFaucetReply(b64({ op: 'claim', ok: true, spentCoin: 'ab'.repeat(32) }));
    expect(took?.spentCoin).toBe('ab'.repeat(32));
  });
});

describe('faucet dish: what it shows', () => {
  // 💸 Each gift takes the farmers' fee out of the jar with it, so the jar
  // runs down as it is used, and its level is what it still pays for. The
  // puzzle makes two coins of a large one at each gift: their number says
  // nothing of how much is left.
  it('fills the jar by the gifts it still pays for, whatever number of coins they are in', () => {
    const jar = (totalMojos: bigint, coins: number) => status({ fee: 200_000_000, totalMojos, coins });
    expect(giftsLeft(jar(10n ** 12n, 1))).toBe(4_999n);
    expect(jarLevel(jar(10n ** 12n, 1))).toBeCloseTo(1, 3);
    expect(jarLevel(jar(3n * 10n ** 12n, 1))).toBe(1);
    expect(jarLevel(jar(10n ** 11n, 1))).toBeCloseTo(0.1, 3);
    expect(jarLevel(jar(10n ** 11n, 16))).toBe(jarLevel(jar(10n ** 11n, 1)));
    // The last gift, and no gift.
    expect(giftsLeft(jar(200_000_001n, 1))).toBe(1n);
    expect(giftsLeft(jar(200_000_000n, 1))).toBe(0n);
    expect(jarLevel(jar(0n, 0))).toBe(0);
    expect(jarLevel(null)).toBe(0);
  });

  it('fills the jar of a node older than the fee by its gift slots, not its mojos', () => {
    expect(jarLevel(status({ coins: 0, totalMojos: 0n }))).toBe(0);
    expect(jarLevel(status({ coins: 2 }))).toBeCloseTo(0.25);
    expect(jarLevel(status({ coins: 8 }))).toBe(1);
    expect(jarLevel(status({ coins: 50, totalMojos: 10n ** 12n }))).toBe(1);
    // A status with a gift of nothing pays for no number of gifts.
    expect(giftsLeft(status({ gift: 0 }))).toBe(0n);
  });

  it('says what is in the dish', () => {
    expect(dishLine(null)).toBe('READING THE CHAIN…');
    expect(dishLine(status({ coins: 0, ready: 0 }))).toContain('JAR IS EMPTY');
    expect(dishLine(status({ ready: 1 }))).toBe('1 MOJO IN THE DISH');
    expect(dishLine(status({ ready: 3 }))).toBe('3 MOJOS IN THE DISH');
    expect(dishLine(status({ ready: 0, nextReadyInBlocks: 22 }))).toBe('DISH EMPTY · REFILLS IN 22 BLOCKS (~7 MIN)');
    expect(dishLine(status({ ready: 0, nextReadyInBlocks: 1 }))).toBe('DISH EMPTY · REFILLS IN 1 BLOCK (~1 MIN)');
    expect(dishLine(status({ ready: 0, nextReadyInBlocks: null }))).toBe('DISH EMPTY');
  });

  it('formats mojos with TXCH from the size of a fee up', () => {
    expect(blocksToMinutes(32)).toBe(10);
    expect([grouped(999), grouped(1000), grouped(12_499n), grouped(1_234_567n)]).toEqual(['999', '1,000', '12,499', '1,234,567']);
    expect(formatMojos(99_999_999, 'TXCH')).toBe('99,999,999 mojos');
    expect(formatMojos(100_000_000, 'TXCH')).toBe('100,000,000 mojos (0.0001 TXCH)');
    expect(formatMojos(200_000_001n, 'TXCH')).toBe('200,000,001 mojos (0.0002 TXCH)');
    expect(formatMojos(1, 'TXCH')).toBe('1 mojo');
    expect(formatMojos(1005, 'TXCH')).toBe('1,005 mojos');
    expect(formatMojos(1_000_000_000, 'TXCH')).toBe('1,000,000,000 mojos (0.001 TXCH)');
    expect(formatMojos(2.5e12, 'TXCH')).toBe('2,500,000,000,000 mojos (2.500 TXCH)');
    expect(formatMojos(1005n, 'TXCH')).toBe('1,005 mojos');
    expect(formatMojos(18446744073709551615n, 'TXCH')).toBe('18,446,744,073,709,551,615 mojos (18446744.073 TXCH)');
    expect(formatMojos(-3n, 'TXCH')).toBe('0 mojos');
  });
});

describe.each([TESTNET11, MAINNET])('faucet dish on $name', (net) => {
  it('reads the network from the status, and older nodes as testnet11', () => {
    expect(asFaucetStatus(wire({ net }))?.net).toBe(net);
    const older = wire() as Record<string, unknown>;
    delete older.network;
    expect(asFaucetStatus(older)?.net).toBe(TESTNET11);
    // An id this page does not know is no network: no ticker, no address shown.
    for (const bad of ['simulator0', 'Mainnet', null, 7]) expect(asFaucetStatus({ ...wire({ net }), network: bad })?.net).toBeNull();
  });

  it('formats mojos with the network\'s own ticker, and with none for an unknown network', () => {
    expect(formatMojos(1_000_000_000, net.ticker)).toBe(`1,000,000,000 mojos (0.001 ${net.ticker})`);
    expect(formatMojos(2.5e12, net.ticker)).toBe(`2,500,000,000,000 mojos (2.500 ${net.ticker})`);
    expect(formatMojos(1005, net.ticker)).toBe('1,005 mojos');
    expect(formatMojos(2.5e12, null)).toBe('2,500,000,000,000 mojos');
  });

  it('clears the room\'s dish when a status comes from another network', () => {
    const other = net === TESTNET11 ? MAINNET : TESTNET11;
    const room = `net-switch-${net.id}`;
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net, snapshot: 40 }) });
    markFaucetPending(room, 'claim', 7);
    setFaucetReply(room, { op: 'status', ok: false, error: 'the gateway is down' });
    expect(faucetPending(room)).toBe('claim');
    // The node came back on the other network, numbering its snapshots afresh.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: other, snapshot: 3 }) });
    expect(latestFaucetStatus(room)?.net).toBe(other);
    expect(latestFaucetStatus(room)?.snapshot).toBe(3);
    expect(faucetPending(room)).toBeNull();
    expect(latestFaucetError(room)).toBeNull();
    // The same network again files as before: an older snapshot is still dropped.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: other, snapshot: 2 }) });
    expect(latestFaucetStatus(room)?.snapshot).toBe(3);
    clearFaucetRoom(room);
  });

  it('keeps the wallet figures on file when a status left the wallet unread, and only then', () => {
    const room = `wallet-kept-${net.id}`;
    clearFaucetRoom(room);
    openFaucetRoom(room);
    // A dish poll before any read of the wallet: nothing to keep.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net, snapshot: 1, walletSkipped: true }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBeNull();
    // The Bank's read.
    const read = status({ net, snapshot: 2, walletMojos: 5000n, walletSpendableMojos: 4000n, walletGiveMojos: 3000n, walletPartial: true });
    setFaucetReply(room, { op: 'status', ok: true, status: read });
    // A dish poll after it: the jar is the poll's, the wallet the Bank's.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net, snapshot: 3, coins: 7, walletSkipped: true }) });
    const kept = latestFaucetStatus(room);
    expect([kept?.snapshot, kept?.coins, kept?.walletSkipped]).toEqual([3, 7, true]);
    expect([kept?.walletMojos, kept?.walletSpendableMojos, kept?.walletGiveMojos, kept?.walletPartial]).toEqual([5000n, 4000n, 3000n, true]);
    // And a second one keeps them still.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net, snapshot: 4, walletSkipped: true }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBe(5000n);
    // A status that read the wallet replaces them, an absent wallet included.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net, snapshot: 5 }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBeNull();
    // Nothing is kept across networks: the other network's dish starts empty.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net, snapshot: 6, walletMojos: 9n }) });
    const other = net === TESTNET11 ? MAINNET : TESTNET11;
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: other, snapshot: 1, walletSkipped: true }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBeNull();
    clearFaucetRoom(room);
  });
});

describe('faucet dish: a status that left the wallet unread', () => {
  it('reads walletSkipped from the wire, and an older node as false', () => {
    expect(asFaucetStatus(wire({ walletSkipped: true }))?.walletSkipped).toBe(true);
    expect(asFaucetStatus(wire())?.walletSkipped).toBe(false);
    const older = wire();
    delete older.walletSkipped;
    expect(asFaucetStatus(older)?.walletSkipped).toBe(false);
    // Only `true` counts: anything else is a status that read the wallet.
    expect(asFaucetStatus({ ...wire(), walletSkipped: 'true' })?.walletSkipped).toBe(false);
  });

  it('keeps figures only for such a status, and only when some are on file', () => {
    const kept = { snapshot: 2, walletMojos: 12n, walletSpendableMojos: 10n, walletGiveMojos: 8n, walletPartial: true };
    const skipped = status({ walletSkipped: true, coins: 4 });
    expect(keepWalletFigures(skipped, kept)).toEqual({ ...skipped, walletMojos: 12n, walletSpendableMojos: 10n, walletGiveMojos: 8n, walletPartial: true });
    expect(keepWalletFigures(skipped, null)).toBe(skipped);
    expect(keepWalletFigures(skipped, undefined)).toBe(skipped);
    const read = status({ walletMojos: null });
    expect(keepWalletFigures(read, kept)).toBe(read);
  });

  // Replies ride separate streams, so the Bank's read (an older snapshot) can
  // land after a dish poll captured later. As a look at the jar it is older
  // and is not filed; as a look at the wallet it is the newest there is.
  it('takes the wallet figures of a read answered after a newer status that left the wallet unread', () => {
    const room = 'wallet-late-read';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 3, coins: 7, walletSkipped: true }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBeNull();
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 2, coins: 1, walletMojos: 5000n, walletSpendableMojos: 5000n }) });
    const now = latestFaucetStatus(room);
    expect([now?.snapshot, now?.coins, now?.walletSkipped]).toEqual([3, 7, true]);
    expect([now?.walletMojos, now?.walletSpendableMojos]).toEqual([5000n, 5000n]);
    // An even older read, answered later still, does not put its figures back.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 1, walletMojos: 1n }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBe(5000n);
    // Nor does it touch a newer status that read the wallet itself.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 5, walletMojos: 6000n }) });
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 4, walletMojos: 5500n }) });
    expect([latestFaucetStatus(room)?.snapshot, latestFaucetStatus(room)?.walletMojos]).toEqual([5, 6000n]);
    // A later poll that leaves the wallet unread keeps the newest read's figures.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 6, walletSkipped: true }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBe(6000n);
    // Leaving the room forgets them: the next room's first poll keeps nothing.
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 7, walletSkipped: true }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBeNull();
    clearFaucetRoom(room);
  });

  // The Bank dates its balance by the wallet's own error. A dish poll that
  // left the wallet unread is an answer about the jar: it clears the dish's
  // error, and the balance it is filed with is still the one from before the
  // failed read.
  it('keeps a failed read dating the balance until a status reads the wallet again', () => {
    const room = 'wallet-error-kept';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 5, walletMojos: 5000n }) });
    expect([latestFaucetError(room), latestWalletError(room)]).toEqual([null, null]);
    // REFRESH fails: both errors stand.
    failFaucetRequest(room, 'status', 9, new Error('no connection to your node'));
    const why = 'the request did not reach your node (no connection to your node)';
    expect([latestFaucetError(room), latestWalletError(room)]).toEqual([why, why]);
    // A dish poll answers, the wallet unread: the dish's error goes, the
    // wallet's stays, with the balance from before the failure.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 6, walletSkipped: true }) });
    expect([latestFaucetError(room), latestWalletError(room)]).toEqual([null, why]);
    expect(latestFaucetStatus(room)?.walletMojos).toBe(5000n);
    // A refusal from the node replaces it, and a second such poll keeps that.
    setFaucetReply(room, { op: 'status', ok: false, error: 'the gateway is down' });
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 7, walletSkipped: true }) });
    expect([latestFaucetError(room), latestWalletError(room)]).toEqual([null, 'the gateway is down']);
    // An answer with no status (a push whose read after it failed) says
    // nothing about the wallet either.
    setFaucetReply(room, { op: 'give', ok: true });
    expect(latestWalletError(room)).toBe('the gateway is down');
    // Nor does a wallet read answered late, captured before the figures on
    // file: its figures are not taken, so the balance is still the one from
    // before the failure, and stays dated.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 4, walletMojos: 1n }) });
    expect(latestWalletError(room)).toBe('the gateway is down');
    expect(latestFaucetStatus(room)?.walletMojos).toBe(5000n);
    // A status whose wallet figures are filed clears it, an absent wallet included.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: MAINNET, snapshot: 8 }) });
    expect([latestFaucetError(room), latestWalletError(room)]).toEqual([null, null]);
    expect(latestFaucetStatus(room)?.walletMojos).toBeNull();
    // Another network's status forgets it, and so does leaving the room.
    setFaucetReply(room, { op: 'status', ok: false, error: 'the gateway is down' });
    setFaucetReply(room, { op: 'status', ok: true, status: status({ net: TESTNET11, snapshot: 1, walletSkipped: true }) });
    expect(latestWalletError(room)).toBeNull();
    setFaucetReply(room, { op: 'status', ok: false, error: 'the gateway is down' });
    clearFaucetRoom(room);
    expect(latestWalletError(room)).toBeNull();
  });
});

describe('faucet dish: per-room store', () => {
  it('keeps a pending take until the node reports the gift landed or the claim settled, never on the clock', () => {
    const room = 'home-store-1';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    expect(latestFaucetStatus(room)).toBeNull();
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, canClaim: true, snapshot: 4 }) });
    expect(latestFaucetStatus(room)?.canClaim).toBe(true);
    markFaucetPending(room, 'claim', 1);
    expect(faucetPending(room)).toBe('claim');
    // A poll captured BEFORE the push (numbered below the reply's) answers late
    // with nothing in flight: it says nothing about the claim, so it stays.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, snapshot: 5 }) });
    expect(faucetPending(room)).toBe('claim');
    // The claim reply (echoing the request's seq) carries the first look after
    // the push: the gift is landing.
    setFaucetReply(room, { op: 'claim', ok: true, spentCoin: 'ab'.repeat(32), status: status({ walletMojos: 0n, landing: true, canClaim: false, snapshot: 6 }) }, 1);
    expect(faucetPending(room)).toBe('claim');
    // Still landing an hour of polls later: still pending (no timeout).
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, landing: true, snapshot: 200 }) });
    expect(faucetPending(room)).toBe('claim');
    // The snapshot that shows the mojo landed clears it.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 1n, ready: 0, snapshot: 201 }) });
    expect(faucetPending(room)).toBeNull();
    // A claim the chain DROPPED: the wallet is still empty, nothing is landing
    // any more — the action is over and the dish may be asked again.
    markFaucetPending(room, 'claim', 2);
    setFaucetReply(room, { op: 'claim', ok: true, status: status({ walletMojos: 0n, landing: true, snapshot: 202 }) }, 2);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, landing: false, canClaim: true, snapshot: 203 }) });
    expect(faucetPending(room)).toBeNull();
    clearFaucetRoom(room);
  });

  it('keeps a pending give while the node says the spend is settling, clears it when settled or refused', () => {
    const room = 'home-store-2';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 5_000n, snapshot: 10 }) });
    markFaucetPending(room, 'give', 1);
    // The give reply: coins parked, the spend settling.
    setFaucetReply(room, { op: 'give', ok: true, spentCoin: 'cd'.repeat(32), status: status({ walletMojos: 5_000n, walletSpendableMojos: 0n, spending: true, snapshot: 11 }) }, 1);
    expect(faucetPending(room)).toBe('give');
    // Polls that still see it settling keep it, however many.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 0n, spending: true, snapshot: 12 }) });
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 0n, spending: true, snapshot: 90 }) });
    expect(faucetPending(room)).toBe('give');
    // Settled: nothing parked any more (landed here: the balance is lower).
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 4_000n, walletSpendableMojos: 4_000n, snapshot: 91 }) });
    expect(faucetPending(room)).toBeNull();
    // Dropped: the balance is back in full and nothing is settling — over too.
    markFaucetPending(room, 'give', 2);
    setFaucetReply(room, { op: 'give', ok: true, status: status({ walletMojos: 4_000n, walletSpendableMojos: 0n, spending: true, snapshot: 92 }) }, 2);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 4_000n, walletSpendableMojos: 4_000n, snapshot: 93 }) });
    expect(faucetPending(room)).toBeNull();
    // Before the reply arrives, a poll showing nothing in flight is not trusted
    // (it may predate the push), and neither is a lower balance: the wallet is
    // the node's, shared by every room and tab, so the drop can be another
    // action's gift while this spend is still parked (#245 review, round 18).
    markFaucetPending(room, 'give', 3);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 4_000n, walletSpendableMojos: 4_000n, snapshot: 94 }) });
    expect(faucetPending(room)).toBe('give');
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 3_000n, walletSpendableMojos: 3_000n, spending: true, snapshot: 95 }) });
    expect(faucetPending(room)).toBe('give');
    // Only the node's verdict past this action's barrier clears it.
    setFaucetReply(room, { op: 'give', ok: true, afterSnapshot: 95 }, 3);
    expect(faucetPending(room)).toBe('give');
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 2_000n, walletSpendableMojos: 2_000n, snapshot: 96 }) });
    expect(faucetPending(room)).toBeNull();
    // Refused: dropped at once, and the screen keeps the reason.
    markFaucetPending(room, 'give', 4);
    setFaucetReply(room, { op: 'give', ok: false, error: 'your wallet is empty' }, 4);
    expect(faucetPending(room)).toBeNull();
    expect(latestFaucetError(room)).toBe('your wallet is empty');
    clearFaucetRoom(room);
  });

  it('takes the floor from a give reply answered after a newer poll, without filing the older snapshot', () => {
    const room = 'home-store-5';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 5_000n, snapshot: 10 }) });
    markFaucetPending(room, 'give', 1);
    // The 20 s poll captured after the push (12) answers before the give reply (11).
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 0n, spending: true, snapshot: 12 }) });
    expect(faucetPending(room)).toBe('give');
    setFaucetReply(room, { op: 'give', ok: true, spentCoin: 'ab'.repeat(32), status: status({ walletMojos: 5_000n, walletSpendableMojos: 0n, spending: true, snapshot: 11 }) }, 1);
    // The newer snapshot stays on file, the spend still settles: pending.
    expect(latestFaucetStatus(room)?.snapshot).toBe(12);
    expect(faucetPending(room)).toBe('give');
    // The next poll shows it settled: cleared — the floor was recorded.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 4_000n, walletSpendableMojos: 4_000n, snapshot: 13 }) });
    expect(faucetPending(room)).toBeNull();
    // And a late reply arriving when the newer poll ALREADY shows the spend
    // settled clears it on the spot.
    markFaucetPending(room, 'claim', 2);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, landing: false, snapshot: 15 }) });
    expect(faucetPending(room)).toBe('claim'); // no floor yet: not trusted
    setFaucetReply(room, { op: 'claim', ok: true, status: status({ walletMojos: 0n, landing: true, snapshot: 14 }) }, 2);
    expect(latestFaucetStatus(room)?.snapshot).toBe(15);
    expect(faucetPending(room)).toBeNull();
    clearFaucetRoom(room);
  });

  it('settles a dropped spend from the node\'s barrier when the status read after the push failed', () => {
    const room = 'home-store-6';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 5_000n, snapshot: 30 }) });
    markFaucetPending(room, 'give', 1);
    // The give went out, but the node's status read right after it failed: the
    // reply carries the barrier (30: every snapshot above it is after the push)
    // and no status.
    setFaucetReply(room, { op: 'give', ok: true, spentCoin: 'ab'.repeat(32), afterSnapshot: 30 }, 1);
    expect(faucetPending(room)).toBe('give');
    // The next polls: settling, settling, then dropped (balance back in full,
    // nothing parked). Cleared — without the barrier it never would be.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 0n, spending: true, snapshot: 31 }) });
    expect(faucetPending(room)).toBe('give');
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 5_000n, snapshot: 32 }) });
    expect(faucetPending(room)).toBeNull();
    // A poll already on file above the barrier settles it the moment the
    // status-less reply arrives.
    markFaucetPending(room, 'give', 2);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 5_000n, snapshot: 34 }) });
    expect(faucetPending(room)).toBe('give');
    setFaucetReply(room, { op: 'give', ok: true, afterSnapshot: 33 }, 2);
    expect(faucetPending(room)).toBeNull();
    // The barrier is parsed off the wire; the status alone still sets the floor for an older node.
    expect(parseFaucetReply(b64({ op: 'give', ok: true, afterSnapshot: 12 }))?.afterSnapshot).toBe(12);
    expect(parseFaucetReply(b64({ op: 'give', ok: true, afterSnapshot: 'later' }))?.afterSnapshot).toBeUndefined();
    clearFaucetRoom(room);
  });

  it('ties a take/give reply to its own request: an earlier action\'s late reply or refusal leaves the one pending now alone', () => {
    const room = 'home-store-7';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 5_000n, snapshot: 40 }) });
    // GIVE #1 (request seq 1): its reply sets the floor, the next poll shows it settled.
    markFaucetPending(room, 'give', 1);
    setFaucetReply(room, { op: 'give', ok: true, afterSnapshot: 40 }, 1);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 4_000n, walletSpendableMojos: 4_000n, snapshot: 42 }) });
    expect(faucetPending(room)).toBeNull();
    // GIVE #2 (seq 2) begins; the newest poll on file shows nothing settling.
    markFaucetPending(room, 'give', 2);
    // A reply of GIVE #1 arrives again (a stream read late, or twice). Matched
    // by op alone, its floor (41) would meet the snapshot already on file (42,
    // nothing settling) and clear GIVE #2 at once, before its spend even left.
    // Matched by seq, it is not GIVE #2's.
    setFaucetReply(room, { op: 'give', ok: true, afterSnapshot: 40, status: status({ walletMojos: 5_000n, walletSpendableMojos: 0n, spending: true, snapshot: 41 }) }, 1);
    expect(faucetPending(room)).toBe('give');
    expect(latestFaucetStatus(room)?.snapshot).toBe(42);
    // Nor does a late refusal of GIVE #1 refuse GIVE #2, or show as its error.
    setFaucetReply(room, { op: 'give', ok: false, error: 'your wallet is empty' }, 1);
    expect(faucetPending(room)).toBe('give');
    expect(latestFaucetError(room)).toBeNull();
    // A reply carrying no seq proves nothing about whose it is: no floor either.
    setFaucetReply(room, { op: 'give', ok: true, afterSnapshot: 41 });
    expect(faucetPending(room)).toBe('give');
    // GIVE #2's own reply sets the floor; the poll that shows it settled clears it.
    setFaucetReply(room, { op: 'give', ok: true, afterSnapshot: 42 }, 2);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 4_000n, walletSpendableMojos: 0n, spending: true, snapshot: 43 }) });
    expect(faucetPending(room)).toBe('give');
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 3_000n, walletSpendableMojos: 3_000n, snapshot: 44 }) });
    expect(faucetPending(room)).toBeNull();
    // An action's own refusal does refuse it.
    markFaucetPending(room, 'claim', 3);
    setFaucetReply(room, { op: 'claim', ok: false, error: 'no mojo in the dish right now' }, 3);
    expect(faucetPending(room)).toBeNull();
    expect(latestFaucetError(room)).toBe('no mojo in the dish right now');
    clearFaucetRoom(room);
  });

  it('keeps a give pending when the gateway did not answer the push, says so, and lets the node settle it', () => {
    const room = 'home-store-8';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 5_000n, snapshot: 50 }) });
    markFaucetPending(room, 'give', 1);
    expect(faucetPendingUnanswered(room)).toBeNull();
    // The node pushed the gift and the gateway never answered: the coins stay
    // parked and the reply comes back SENT with the reason — not as a refusal,
    // which would re-enable GIVE while the first gift may still be live.
    setFaucetReply(room, { op: 'give', ok: true, unanswered: 'operation timed out', afterSnapshot: 50, status: status({ walletMojos: 5_000n, walletSpendableMojos: 0n, spending: true, snapshot: 51 }) }, 1);
    expect(faucetPending(room)).toBe('give');
    expect(faucetPendingUnanswered(room)).toBe('operation timed out');
    expect(latestFaucetError(room)).toBeNull();
    // The node's reconciliation settles it (dropped here: the balance is back in
    // full, nothing parked) — over, and the note goes with the action.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 5_000n, walletSpendableMojos: 5_000n, snapshot: 52 }) });
    expect(faucetPending(room)).toBeNull();
    expect(faucetPendingUnanswered(room)).toBeNull();
    // Off the wire.
    expect(parseFaucetReply(b64({ op: 'claim', ok: true, unanswered: 'connection reset' }))?.unanswered).toBe('connection reset');
    expect(parseFaucetReply(b64({ op: 'claim', ok: true, unanswered: 7 }))?.unanswered).toBeUndefined();
    clearFaucetRoom(room);
  });

  it('keeps the newest snapshot by the node\'s numbering, whatever order the replies arrive in', () => {
    const room = 'home-store-4';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, canClaim: true, snapshot: 7 }) });
    // The node captured the post-claim read as snapshot 9 and an older poll as
    // 8 — the poll was SENT first but served second, or simply answered late.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 1n, canClaim: false, snapshot: 9 }) });
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, canClaim: true, snapshot: 8 }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBe(1n);
    expect(latestFaucetStatus(room)?.canClaim).toBe(false);
    // A newer one still replaces it; an older node's unnumbered replies always do.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 2n, snapshot: 10 }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBe(2n);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 3n }) });
    expect(latestFaucetStatus(room)?.walletMojos).toBe(3n);
    clearFaucetRoom(room);
  });

  it('drops a pending take at once when the request never reached the node, and says why', () => {
    const room = 'home-store-3';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    markFaucetPending(room, 'claim', 1);
    expect(faucetPending(room)).toBe('claim');
    failFaucetRequest(room, 'claim', 1, new Error('no connection to your node'));
    expect(faucetPending(room)).toBeNull();
    expect(latestFaucetError(room)).toBe('the request did not reach your node (no connection to your node)');
    // A status that does arrive later clears the error.
    setFaucetReply(room, { op: 'status', ok: true, status: status() });
    expect(latestFaucetError(room)).toBeNull();
    clearFaucetRoom(room);
  });

  it('reads a refusal the node issued before parsing the request (op "?") as the action\'s own when it carries its seq', () => {
    const room = 'home-store-9';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, canClaim: true, snapshot: 60 }) });
    markFaucetPending(room, 'claim', 7);
    // The node refuses a request before reading its op (not its local browser,
    // or not JSON) under op "?". A status poll's refusal (another seq) shows on
    // the screen — the whole dish is refused then — but is not this action's.
    setFaucetReply(room, { op: '?', ok: false, error: "faucet requests are the LOCAL browser's alone" }, 6);
    expect(faucetPending(room)).toBe('claim');
    expect(latestFaucetError(room)).toBe("faucet requests are the LOCAL browser's alone");
    // THIS request's refusal, by its seq: the TAKE is over and the buttons return.
    setFaucetReply(room, { op: '?', ok: false, error: "faucet requests are the LOCAL browser's alone" }, 7);
    expect(faucetPending(room)).toBeNull();
    // Under the action's own op the seq decides the same way.
    markFaucetPending(room, 'give', 8);
    setFaucetReply(room, { op: '?', ok: false, error: 'bad request' });
    expect(faucetPending(room)).toBe('give');
    setFaucetReply(room, { op: 'give', ok: false, error: 'your wallet is empty' }, 8);
    expect(faucetPending(room)).toBeNull();
    clearFaucetRoom(room);
  });

  it('files replies, request failures and pending actions only for the open room, so a room left mid-flight gets nothing back', () => {
    const room = 'home-store-10';
    clearFaucetRoom(room);
    openFaucetRoom(room);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, canClaim: true, snapshot: 70 }) });
    markFaucetPending(room, 'claim', 1);
    expect(latestFaucetStatus(room)?.snapshot).toBe(70);
    // The room is left: its state goes and the gate closes, synchronously.
    clearFaucetRoom(room);
    expect(latestFaucetStatus(room)).toBeNull();
    // A poll answered during the leave's flush, the failure of a request that
    // could not leave, and a click landing late all resolve afterwards: none
    // puts anything back for the departed room.
    setFaucetReply(room, { op: 'status', ok: true, status: status({ walletMojos: 0n, snapshot: 71 }) });
    failFaucetRequest(room, 'claim', 1, new Error('stream closed'));
    markFaucetPending(room, 'give', 2);
    expect(latestFaucetStatus(room)).toBeNull();
    expect(latestFaucetError(room)).toBeNull();
    expect(faucetPending(room)).toBeNull();
    // The next room opened is the only one filed; the departed room's replies
    // still go nowhere.
    const next = 'home-store-11';
    clearFaucetRoom(next);
    openFaucetRoom(next);
    setFaucetReply(room, { op: 'status', ok: true, status: status({ snapshot: 72 }) });
    setFaucetReply(next, { op: 'status', ok: true, status: status({ snapshot: 1 }) });
    failFaucetRequest(room, 'status', 3, new Error('no connection'));
    expect(latestFaucetStatus(room)).toBeNull();
    expect(latestFaucetError(room)).toBeNull();
    expect(latestFaucetStatus(next)?.snapshot).toBe(1);
    clearFaucetRoom(next);
  });
});
