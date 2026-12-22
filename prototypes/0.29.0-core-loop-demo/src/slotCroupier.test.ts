/**
 * 🎰 slotCroupier tests: ONE session operates every slot machine in the room
 * (the room's `slot-operator` lease), against a real Yjs-backed casino map.
 * A player's `bal:` is a whole value, so two sessions settling that player's
 * spins on two machines at once would each write it and the merge would keep
 * only one of the two writes. These tests pin the election that prevents it:
 * the takeover rules, the wind-down of a round on a machine this session no
 * longer operates, the by-hand (venture room) path, earlier builds' per-
 * machine leases, and leaving a room.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  bindCasinoDoc,
  buyInChips,
  creditChips,
  depositSlotFunding,
  drainSlotMachineFunding,
  hasSlotEscrow,
  LEGACY_SLOT_LEASE_READ_CAP,
  readChips,
  readLegacySlotOperatorMachineIds,
  readSlotFundingBalance,
  readSlotFundingConfig,
  readSlotMachineState,
  readSlotOperatorLease,
  readSlotPlayRequests,
  readSlotReveal,
  refundSlotWager,
  reserveSlotWager,
  settleSlotWager,
  slotBankrollShortfall,
  SLOT_OPERATOR_KEY,
  writeSlotFundingConfig,
  writeSlotMachineState,
  writeSlotOddsConfig,
  writeSlotOperatorLease,
  writeSlotPlayRequest,
  writeSlotReveal,
} from './casinoDoc';
import type { SlotOperatorLease } from './casinoDoc';
import { ROOM_STATE_WAIT_MS, setRoomStateArrivedCheck, setSoleCroupierPredicate } from './croupier';
import {
  commitSlotSeed,
  DEFAULT_PAYTABLE,
  hashSlotPaytable,
  initialSlotMachineState,
  randomSlotSeed,
  SLOT_BETS,
  SLOT_SPIN_MS,
  slotReserve,
} from './games/slots';
import type { SlotFundingConfig, SlotPayEntry } from './games/slots';
import { getPlayerId } from './identity';
import {
  closeSlotMachine,
  isManualSlotMachineRunning,
  isSlotOperator,
  leaveSlotMachineRoom,
  OPERATOR_UNCLEAN_TAKEOVER_MS,
  releaseSlotOperatorLease,
  setManualSlotMachineRunning,
  slotOperatorSession,
  slotOperatorState,
  slotOperatorWatchCount,
  slotRoundsInHand,
  tickSlotMachineRoom,
} from './slotCroupier';

const OPERATOR = getPlayerId();
const PLAYER = 'player-Bob';
const OTHER = 'player-Carol';
const M1 = 'slot-machine-1';
const M2 = 'slot-machine-2';
const T0 = 1_000_000_000;
const LEASE_MS = 8_000;
const SETTLE_MS = 2_000;
const BET = 5;
/** What a round locks in escrow (the most a BET can win). */
const RESERVE = slotReserve(BET, DEFAULT_PAYTABLE);
/** This page's device: tabs on it share this prefix in their session ids. */
const DEVICE = slotOperatorSession().split(':')[0];

let doc: Y.Doc;

function at(t: number): number {
  vi.setSystemTime(t);
  return t;
}

/** A lease another session holds (another device unless `sessionId` says). */
function lease(expiresAt: number, sessionId = 'other-device:tab', playerId = OPERATOR): SlotOperatorLease {
  return { playerId, sessionId, expiresAt };
}

/** A machine whose bankroll is `owner`'s own chip balance. */
function fund(machineId: string, owner = OPERATOR): void {
  writeSlotFundingConfig(machineId, { mode: 'owner', ownerId: owner });
}

/** The player's spin request, as their panel writes it; returns the seed the
 *  panel will reveal. */
async function requestSpin(
  machineId: string,
  player = PLAYER,
  requestId = `req-${machineId}`,
  paytable: readonly SlotPayEntry[] = DEFAULT_PAYTABLE,
): Promise<string> {
  const seed = randomSlotSeed();
  writeSlotPlayRequest(machineId, {
    requestId,
    player,
    bet: BET,
    requestedAt: Date.now(),
    playerCommit: await commitSlotSeed(seed),
    paytableHash: await hashSlotPaytable(paytable),
  });
  return seed;
}

/** The player's reveal once the house has committed (their panel's job). */
function reveal(machineId: string, seed: string, player = PLAYER): void {
  const state = readSlotMachineState(machineId)!;
  writeSlotReveal(machineId, player, {
    requestId: state.requestId!,
    seed,
    houseCommit: state.fairness!.commits![1],
  });
}

const TENURE = expect.stringMatching(/^[0-9a-f-]{36}$/);

const spinning = (machineId: string): boolean =>
  readSlotMachineState(machineId)?.phase === 'spinning';

/** SHA-256 digests started and not yet finished. The operator's accepts,
 *  settles and refunds wait on nothing else, so none in flight means they
 *  have run out. */
let digestsInFlight = 0;

/** Let the operator's async accept (it hashes the house seed) run out: turns
 *  of the event loop until no digest has been in flight for ten of them,
 *  however long a loaded machine takes over each one. */
async function acceptsDone(): Promise<void> {
  for (let quiet = 0; quiet < 10;) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    quiet = digestsInFlight === 0 ? quiet + 1 : 0;
  }
}

/** Take the room's lease at `t`, then tick past the settling wait. */
function becomeOperator(machineIds: readonly string[], t = T0, manual = false): number {
  tickSlotMachineRoom(machineIds, manual, at(t));
  const ready = at(t + SETTLE_MS);
  tickSlotMachineRoom(machineIds, manual, ready);
  return ready;
}

// Every digest is counted while it runs (a plain wrapper, not a spy, so the
// tests that spy on digest still can).
beforeAll(() => {
  const digest = SubtleCrypto.prototype.digest;
  Object.defineProperty(crypto.subtle, 'digest', {
    configurable: true,
    writable: true,
    value: (algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> => {
      digestsInFlight += 1;
      return digest.call(crypto.subtle, algorithm, data).finally(() => { digestsInFlight -= 1; });
    },
  });
});

afterAll(() => {
  delete (crypto.subtle as { digest?: unknown }).digest;
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T0);
  doc = new Y.Doc();
  bindCasinoDoc(doc);
  setSoleCroupierPredicate(() => true);
  buyInChips(OPERATOR, 10_000);
  buyInChips(PLAYER, 100);
});

afterEach(async () => {
  await acceptsDone();
  leaveSlotMachineRoom(); // reset this session's operator and watch state
  setSoleCroupierPredicate(() => true);
  vi.useRealTimers();
});

// ── The room's election ──────────────────────────────────────────────────────

describe('one operator for the room', () => {
  it('takes the room lease, then accepts spins on every machine it funds once past its settling wait', async () => {
    fund(M1);
    fund(M2);
    await requestSpin(M1);
    await requestSpin(M2);

    tickSlotMachineRoom([M1, M2], false, at(T0));
    expect(readSlotOperatorLease()).toEqual({
      playerId: OPERATOR,
      sessionId: slotOperatorSession(),
      tenure: TENURE,
      expiresAt: T0 + LEASE_MS,
    });
    tickSlotMachineRoom([M1, M2], false, at(T0 + SETTLE_MS - 1));
    await acceptsDone();
    expect(spinning(M1) || spinning(M2)).toBe(false); // still settling in

    tickSlotMachineRoom([M1, M2], false, at(T0 + SETTLE_MS));
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(spinning(M2)).toBe(true);
    // One writer for the player's balance: both debits are kept.
    expect(readChips(PLAYER)).toBe(100 - 2 * BET);
    expect(readChips(OPERATOR)).toBe(10_000 + 2 * BET - 2 * RESERVE);
  });

  it("keeps off every machine while another session's lease is live, even the machines it funds", async () => {
    fund(M1);
    fund(M2);
    await requestSpin(M1);
    await requestSpin(M2);
    // Another session of the same player (the deed holder's other tab or
    // device) holds the room and keeps renewing.
    writeSlotOperatorLease(lease(T0 + LEASE_MS));
    for (let t = T0; t <= T0 + 30_000; t += 1_000) {
      if ((t - T0) % 3_000 === 0) writeSlotOperatorLease(lease(t + LEASE_MS));
      tickSlotMachineRoom([M1, M2], false, at(t));
    }
    await acceptsDone();
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab');
    expect(isSlotOperator()).toBe(false);
    expect(spinning(M1) || spinning(M2)).toBe(false);
    expect(readSlotPlayRequests(M1)).toHaveLength(1);
    expect(readSlotPlayRequests(M2)).toHaveLength(1);
    expect(readChips(PLAYER)).toBe(100);
  });

  it("takes another device's lapsed lease only after the split window", () => {
    fund(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS));
    tickSlotMachineRoom([M1], false, at(T0)); // first seen now; never renewed
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS + OPERATOR_UNCLEAN_TAKEOVER_MS - 1));
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab');
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS + OPERATOR_UNCLEAN_TAKEOVER_MS));
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it('gives another device the split window whatever player id its lease names', () => {
    // The deed holder's other installs have player ids of their own.
    fund(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS, 'other-device:tab', 'player-other-install'));
    tickSlotMachineRoom([M1], false, at(T0));
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS + 1));
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab');
  });

  it('takes a lapsed lease from a tab on this device at once', () => {
    fund(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS, `${DEVICE}:other-tab`));
    tickSlotMachineRoom([M1], false, at(T0));
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS - 1));
    expect(readSlotOperatorLease()?.sessionId).toBe(`${DEVICE}:other-tab`);
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS));
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it("judges another device's lease by the renewals it sees, never by the expiry it claims", () => {
    fund(M1);
    // A clock 10 s behind ours: every renewal claims an expiry already past.
    for (let t = T0; t <= T0 + 30_000; t += 1_000) {
      if ((t - T0) % 3_000 === 0) writeSlotOperatorLease(lease(t - 10_000 + LEASE_MS));
      tickSlotMachineRoom([M1], false, at(t));
    }
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab');

    // A record claiming a far-future expiry holds the room for one term (and
    // the split window), not forever.
    const t1 = T0 + 40_000;
    writeSlotOperatorLease(lease(t1 + 365 * 24 * 3_600_000));
    tickSlotMachineRoom([M1], false, at(t1));
    tickSlotMachineRoom([M1], false, at(t1 + LEASE_MS + OPERATOR_UNCLEAN_TAKEOVER_MS));
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it('never takes the lease for machines whose bankroll another player owns', () => {
    fund(M1, OTHER);
    fund(M2, OTHER);
    tickSlotMachineRoom([M1, M2], false, at(T0));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('lets the lease go once it has no machine left to operate', () => {
    fund(M1);
    becomeOperator([M1]);
    expect(isSlotOperator()).toBe(true);
    tickSlotMachineRoom([], false, at(T0 + SETTLE_MS + 1));
    expect(readSlotOperatorLease()).toBeNull();
    expect(isSlotOperator()).toBe(false);
  });

  it('lets the lease go when this client may no longer run the croupier', () => {
    fund(M1);
    becomeOperator([M1]);
    setSoleCroupierPredicate(() => false);
    tickSlotMachineRoom([M1], false, at(T0 + SETTLE_MS + 1));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it("stops once another session has taken the lease, and leaves that session's record alone", () => {
    fund(M1);
    const ready = becomeOperator([M1]);
    writeSlotOperatorLease(lease(ready + LEASE_MS)); // another session took the room over
    tickSlotMachineRoom([M1], false, at(ready + 100));
    expect(isSlotOperator()).toBe(false);
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab');
  });

  it('forgets a round of a machine that has left the room, and lets the lease go at once', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    expect(slotRoundsInHand()).toBe(1);
    // A peer removed the machine, and this client may not tear it down.
    closeSlotMachine(M1, false);
    tickSlotMachineRoom([], false, at(ready + 100));
    expect(slotRoundsInHand()).toBe(0);
    expect(isSlotOperator()).toBe(false);
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('writes a fresh tenure each time it takes the lease, and keeps it when renewing', () => {
    fund(M1);
    becomeOperator([M1]);
    const first = readSlotOperatorLease()?.tenure;
    expect(first).toEqual(TENURE);
    tickSlotMachineRoom([M1], false, at(T0 + 3_000)); // a renewal
    expect(readSlotOperatorLease()?.expiresAt).toBe(T0 + 3_000 + LEASE_MS);
    expect(readSlotOperatorLease()?.tenure).toBe(first);
    tickSlotMachineRoom([], false, at(T0 + 3_016)); // lets it go…
    tickSlotMachineRoom([M1], false, at(T0 + 3_032)); // …and takes it again
    expect(readSlotOperatorLease()?.tenure).toEqual(TENURE);
    expect(readSlotOperatorLease()?.tenure).not.toBe(first);
  });

  it('reads a retake with a new tenure as a new term, even when it never saw the lease go', () => {
    fund(M1);
    const other = `${DEVICE}:other-tab`;
    writeSlotOperatorLease({ playerId: OPERATOR, sessionId: other, tenure: 'first', expiresAt: T0 + 60_000 });
    tickSlotMachineRoom([M1], false, at(T0));
    // Let go and taken again between two of this page's frames, claiming the
    // same expiry: only the tenure tells the new take from the old record.
    writeSlotOperatorLease({ playerId: OPERATOR, sessionId: other, tenure: 'second', expiresAt: T0 + 60_000 });
    tickSlotMachineRoom([M1], false, at(T0 + 5_000));
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS)); // the first take's term is over
    expect(readSlotOperatorLease()?.sessionId).toBe(other);
    tickSlotMachineRoom([M1], false, at(T0 + 5_000 + LEASE_MS)); // and now the second's
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it('renews its lease every 3 s while it operates', () => {
    fund(M1);
    becomeOperator([M1]);
    tickSlotMachineRoom([M1], false, at(T0 + 2_999));
    expect(readSlotOperatorLease()?.expiresAt).toBe(T0 + LEASE_MS);
    tickSlotMachineRoom([M1], false, at(T0 + 3_000));
    expect(readSlotOperatorLease()?.expiresAt).toBe(T0 + 3_000 + LEASE_MS);
  });

  it('clears a lapsed lease of its own at once, and takes the lease afresh on the next frame', () => {
    fund(M1);
    becomeOperator([M1]);
    // No frames for a while (a background tab): the lease lapses.
    tickSlotMachineRoom([M1], false, at(T0 + 20_000));
    expect(readSlotOperatorLease()).toBeNull();
    tickSlotMachineRoom([M1], false, at(T0 + 20_001));
    expect(readSlotOperatorLease()).toEqual({
      playerId: OPERATOR,
      sessionId: slotOperatorSession(),
      tenure: TENURE,
      expiresAt: T0 + 20_001 + LEASE_MS,
    });
  });

  it('accepts nothing once the lease is lost while it is accepting', async () => {
    fund(M1);
    await requestSpin(M1);
    becomeOperator([M1]); // starts the accept, which awaits its hashes
    writeSlotOperatorLease(lease(T0 + SETTLE_MS + LEASE_MS)); // taken over meanwhile
    await acceptsDone();
    expect(spinning(M1)).toBe(false);
    expect(readSlotPlayRequests(M1)).toHaveLength(1);
    expect(readChips(PLAYER)).toBe(100);
  });

  it('takes no wager once this client may no longer run the machine while it is accepting', async () => {
    fund(M1);
    const ready = becomeOperator([M1]);
    await requestSpin(M1);
    tickSlotMachineRoom([M1], false, at(ready + 300)); // the accept starts, then awaits its hashes
    setSoleCroupierPredicate(() => false); // the deed changed hands meanwhile
    tickSlotMachineRoom([M1], false, at(ready + 301)); // the lease is kept while the accept is at work
    await acceptsDone();
    expect(spinning(M1)).toBe(false);
    expect(readSlotPlayRequests(M1)).toHaveLength(1);
    expect(readChips(PLAYER)).toBe(100);
  });

  it('ends its take when the record naming this page carries another take, then takes the lease afresh with its settling wait', async () => {
    fund(M1);
    const ready = becomeOperator([M1]);
    const mine = readSlotOperatorLease()!;
    writeSlotOperatorLease({ ...mine, tenure: 'forged' }); // a peer, naming this page
    expect(isSlotOperator()).toBe(false);
    tickSlotMachineRoom([M1], false, at(ready + 100));
    expect(readSlotOperatorLease()).toBeNull(); // not renewed over
    await requestSpin(M1);
    tickSlotMachineRoom([M1], false, at(ready + 200)); // a fresh take
    const retaken = readSlotOperatorLease()!;
    expect(retaken.sessionId).toBe(slotOperatorSession());
    expect([mine.tenure, 'forged']).not.toContain(retaken.tenure);
    tickSlotMachineRoom([M1], false, at(ready + 500));
    await acceptsDone();
    expect(spinning(M1)).toBe(false); // still settling
    tickSlotMachineRoom([M1], false, at(ready + 200 + SETTLE_MS));
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
  });

  it('locks the stake and publishes the spin in one update, so no peer sees one without the other', async () => {
    fund(M1);
    await requestSpin(M1);
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    const consistent: boolean[] = [];
    doc.on('update', (update: Uint8Array) => {
      Y.applyUpdate(peer, update);
      const casino = peer.getMap('casino');
      const state = casino.get(`slot:${M1}`) as { phase?: string } | undefined;
      consistent.push(!casino.has(`slot-escrow:${M1}`) || state?.phase === 'spinning');
    });
    becomeOperator([M1]);
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(hasSlotEscrow(M1)).toBe(true);
    expect(consistent.length).toBeGreaterThan(0);
    expect(consistent.every(Boolean)).toBe(true);
  });
});

// ── Winding a round down ─────────────────────────────────────────────────────

describe('a doc holding part of an update', () => {
  /** Another page's two writes elsewhere, the second given to the doc first.
   *  Returns the rest. */
  function partOfAnUpdate(): Uint8Array {
    const other = new Y.Doc();
    const updates: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => updates.push(u));
    other.getMap('elsewhere').set('a', 1);
    other.getMap('elsewhere').set('b', 2);
    Y.applyUpdate(doc, updates[1]);
    return updates[0];
  }

  it('takes no lease until the rest comes: a renewal parked there would read as none', async () => {
    fund(M1);
    await requestSpin(M1);
    const rest = partOfAnUpdate();
    const ready = becomeOperator([M1]);
    await acceptsDone();
    expect(readSlotOperatorLease()).toBeNull();
    expect(spinning(M1)).toBe(false);
    Y.applyUpdate(doc, rest);
    becomeOperator([M1], ready + 1_000);
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it("doesn't tell who runs a machine until the rest comes", () => {
    fund(M1);
    const rest = partOfAnUpdate();
    expect(slotOperatorState(M1)).toBe('unknown');
    Y.applyUpdate(doc, rest);
    expect(slotOperatorState(M1)).toBe('ready');
  });

  it('tears down no machine whose stake reads as gone there, and refunds the stake once the rest comes', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    expect(readChips(PLAYER)).toBe(100 - BET);
    // Another page rewrites the stake just after a write this page has yet
    // to get, and this page gets the rewrite first.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const updates: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => updates.push(u));
    other.getMap('elsewhere').set('a', 1);
    const key = `slot-escrow:${M1}`;
    other.getMap('casino').set(key, other.getMap('casino').get(key));
    Y.applyUpdate(doc, updates[1]);
    expect(hasSlotEscrow(M1)).toBe(false);
    closeSlotMachine(M1, true);
    tickSlotMachineRoom([], false, at(ready + 100));
    await acceptsDone();
    Y.applyUpdate(doc, updates[0]);
    tickSlotMachineRoom([], false, at(ready + 200));
    await acceptsDone();
    expect(readSlotMachineState(M1)).toBeNull();
    expect(hasSlotEscrow(M1)).toBe(false);
    expect(readChips(PLAYER)).toBe(100);
  });

  it('refunds the stake of a machine whose teardown was under way when its stake read as gone, once the rest comes', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    expect(readChips(PLAYER)).toBe(100 - BET);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const updates: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => updates.push(u));
    other.getMap('elsewhere').set('a', 1);
    const key = `slot-escrow:${M1}`;
    other.getMap('casino').set(key, other.getMap('casino').get(key));
    closeSlotMachine(M1, true);
    // The rewrite comes in while the teardown awaits, after its start saw a
    // whole doc.
    queueMicrotask(() => Y.applyUpdate(doc, updates[1]));
    tickSlotMachineRoom([], false, at(ready + 100));
    await acceptsDone();
    expect(hasSlotEscrow(M1)).toBe(false);
    Y.applyUpdate(doc, updates[0]);
    expect(hasSlotEscrow(M1)).toBe(true);
    tickSlotMachineRoom([], false, at(ready + 200));
    await acceptsDone();
    expect(readSlotMachineState(M1)).toBeNull();
    expect(hasSlotEscrow(M1)).toBe(false);
    expect(readChips(PLAYER)).toBe(100);
  });

  // A wind-down's refund that finds the doc holding part of an update (it
  // came in while the refund awaited) is tried again once the rest comes.
  for (const [why, windDown] of [
    ['the bankroll changes hands, this session still operating another machine', () => fund(M1, OTHER)],
    ['this client may no longer run the croupier', () => setSoleCroupierPredicate(() => false)],
  ] as const) {
    it(`refunds a round it winds down once the rest comes (${why})`, async () => {
      fund(M1);
      fund(M2);
      await requestSpin(M1);
      const ready = becomeOperator([M1, M2]);
      await acceptsDone();
      expect(spinning(M1)).toBe(true);
      expect(readChips(PLAYER)).toBe(100 - BET);
      windDown();
      const other = new Y.Doc();
      const updates: Uint8Array[] = [];
      other.on('update', (u: Uint8Array) => updates.push(u));
      other.getMap('elsewhere').set('a', 1);
      other.getMap('elsewhere').set('b', 2);
      queueMicrotask(() => Y.applyUpdate(doc, updates[1]));
      tickSlotMachineRoom([M1, M2], false, at(ready + 100));
      await acceptsDone();
      expect(spinning(M1)).toBe(true); // nothing written on the partial doc
      Y.applyUpdate(doc, updates[0]);
      tickSlotMachineRoom([M1, M2], false, at(ready + 200));
      await acceptsDone();
      expect(readSlotMachineState(M1)?.phase).toBe('settled');
      expect(hasSlotEscrow(M1)).toBe(false);
      expect(readChips(PLAYER)).toBe(100);
    });
  }

  it('the operator takes no wager until the rest comes: chips on a felt may read as free there', async () => {
    fund(M1);
    const ready = becomeOperator([M1]);
    await requestSpin(M1);
    const rest = partOfAnUpdate();
    tickSlotMachineRoom([M1], false, at(ready + 1_000));
    await acceptsDone();
    expect(spinning(M1)).toBe(false);
    expect(readChips(PLAYER)).toBe(100);
    Y.applyUpdate(doc, rest);
    tickSlotMachineRoom([M1], false, at(ready + 2_000));
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  // The accept hashes three times (its house seed, then the odds before and
  // after); the room's updates come in while each one runs.
  for (const [during, hash] of [[1, 'house seed'], [2, 'odds'], [3, 'odds read again']] as const) {
    it(`takes a spin on the owner's odds once the rest comes, their rewrite in part during its ${hash} hash`, async () => {
      fund(M1);
      const paytable = DEFAULT_PAYTABLE.slice(1); // the owner's odds: no jackpot
      writeSlotOddsConfig(M1, { paytable });
      const ready = becomeOperator([M1]);
      await requestSpin(M1, PLAYER, 'req-odds', paytable);
      // Another page writes the same odds again just after a write this page
      // has yet to get, and this page gets the rewrite first; the rest comes
      // with the next hash, or after the accept.
      const other = new Y.Doc();
      Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
      const updates: Uint8Array[] = [];
      other.on('update', (u: Uint8Array) => updates.push(u));
      other.getMap('elsewhere').set('a', 1);
      other.getMap('casino').set(`slot-odds:${M1}`, { paytable });
      let rested = false;
      const rest = (): void => {
        if (!rested) Y.applyUpdate(doc, updates[0]);
        rested = true;
      };
      const digest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
      let hashes = 0;
      const spy = vi.spyOn(globalThis.crypto.subtle, 'digest').mockImplementation((...args) => {
        hashes += 1;
        if (hashes === during) Y.applyUpdate(doc, updates[1]);
        if (hashes === during + 1) rest();
        return digest(...args);
      });
      try {
        tickSlotMachineRoom([M1], false, at(ready + 1_000));
        await acceptsDone();
      } finally {
        spy.mockRestore();
      }
      expect(hashes).toBeGreaterThanOrEqual(during);
      expect(readSlotMachineState(M1)?.failure).toBeUndefined();
      expect(readSlotPlayRequests(M1).map((r) => r.requestId)).toEqual(['req-odds']);
      rest();
      tickSlotMachineRoom([M1], false, at(ready + 2_000));
      await acceptsDone();
      expect(spinning(M1)).toBe(true);
      expect(readChips(PLAYER)).toBe(100 - BET);
    });
  }

  it('RUN takes no lease until the rest comes', () => {
    setSoleCroupierPredicate(() => false);
    fund(M1);
    const rest = partOfAnUpdate();
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(false);
    expect(readSlotOperatorLease()).toBeNull();
    Y.applyUpdate(doc, rest);
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0 + 100))).toBe(true);
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });
});

describe('a round on a machine this session no longer operates', () => {
  it('is refunded here when the bankroll changes hands, then the lease goes', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);

    fund(M1, OTHER); // another house member takes the machine's bankroll
    tickSlotMachineRoom([M1], false, at(ready + 100));
    await acceptsDone();
    const state = readSlotMachineState(M1);
    expect(state?.phase).toBe('settled');
    expect(state?.failure).toBe('invalid-house-commit'); // shown as REFUNDED
    expect(readChips(PLAYER)).toBe(100);
    expect(readChips(OPERATOR)).toBe(10_000);
    // The lease was held for the refund; with nothing left, it goes.
    expect(isSlotOperator()).toBe(true);
    tickSlotMachineRoom([M1], false, at(ready + 200));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('is refunded here when this client may no longer run the croupier', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    setSoleCroupierPredicate(() => false); // the deed changed hands
    tickSlotMachineRoom([M1], false, at(ready + 100));
    await acceptsDone();
    expect(readSlotMachineState(M1)?.phase).toBe('settled');
    expect(readChips(PLAYER)).toBe(100);
    tickSlotMachineRoom([M1], false, at(ready + 200));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('keeps operating its other machines meanwhile', async () => {
    fund(M1);
    fund(M2);
    await requestSpin(M1);
    const ready = becomeOperator([M1, M2]);
    await acceptsDone();
    fund(M1, OTHER);
    await requestSpin(M2);
    tickSlotMachineRoom([M1, M2], false, at(ready + 300));
    await acceptsDone();
    expect(readSlotMachineState(M1)?.phase).toBe('settled');
    expect(spinning(M2)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
    expect(isSlotOperator()).toBe(true);
  });

  it('is dropped, never refunded twice, once another operator has resolved it', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    // Another operator refunded the round meanwhile: the player has the stake
    // back, the escrow is gone, and the machine shows the refund.
    const map = doc.getMap('casino');
    doc.transact(() => {
      map.delete(`slot-escrow:${M1}`);
      creditChips(PLAYER, 100 - readChips(PLAYER));
      creditChips(OPERATOR, 10_000 - readChips(OPERATOR));
    });
    writeSlotMachineState(M1, { ...readSlotMachineState(M1)!, phase: 'settled', credited: 0 });
    fund(M1, OTHER);
    tickSlotMachineRoom([M1], false, at(ready + 100));
    await acceptsDone();
    expect(readChips(PLAYER)).toBe(100);
    expect(readChips(OPERATOR)).toBe(10_000);
    expect(readSlotOperatorLease()).toBeNull(); // nothing held it
  });
});

// ── Rounds in flight when the lease goes, and rounds resolved elsewhere ─────

describe('a round once this session no longer holds the lease', () => {
  it('writes nothing from a settle paused at an await: the round stays for the next operator', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    tickSlotMachineRoom([M1], false, at(ready + SLOT_SPIN_MS + 10)); // the settle starts, then awaits
    releaseSlotOperatorLease(); // the page is put away (pagehide), or leaves the room
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
    expect(hasSlotEscrow(M1)).toBe(true);
  });

  it('writes nothing from a settle paused at an await once another session has taken the lease', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    tickSlotMachineRoom([M1], false, at(ready + SLOT_SPIN_MS + 10)); // the settle starts, then awaits
    writeSlotOperatorLease(lease(ready + SLOT_SPIN_MS + 10 + LEASE_MS)); // taken over meanwhile
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('writes nothing from a settle paused under one take once this page has taken the lease again, then settles it under the new take', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    const t = ready + SLOT_SPIN_MS + 10;
    tickSlotMachineRoom([M1], false, at(t)); // the settle starts under the first take, then awaits
    releaseSlotOperatorLease(); // released (pagehide)…
    tickSlotMachineRoom([M1], false, at(t + 1)); // …and taken again at once (a page restored from the cache)
    const second = readSlotOperatorLease()?.tenure;
    await acceptsDone();
    expect(spinning(M1)).toBe(true); // the first take's settle wrote nothing
    expect(readChips(PLAYER)).toBe(100 - BET);
    // Past the new take's settling wait, the round is settled under it.
    tickSlotMachineRoom([M1], false, at(t + 1 + SETTLE_MS));
    await acceptsDone();
    expect(readSlotMachineState(M1)?.phase).toBe('settled');
    expect(readSlotOperatorLease()?.tenure).toBe(second);
  });

  it('writes nothing from a settle whose take a peer has overwritten, even naming this page', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    const t = ready + SLOT_SPIN_MS + 10;
    tickSlotMachineRoom([M1], false, at(t)); // the settle starts, then awaits
    const mine = readSlotOperatorLease()!;
    writeSlotOperatorLease({ ...mine, tenure: 'forged' }); // this page's session, another take
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('writes nothing from a settle begun under a take this page has since replaced, even if that take is written back', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    const t = ready + SLOT_SPIN_MS + 10;
    tickSlotMachineRoom([M1], false, at(t)); // the settle starts under the first take, then awaits
    const first = readSlotOperatorLease()!;
    releaseSlotOperatorLease();
    tickSlotMachineRoom([M1], false, at(t + 1)); // a new take…
    writeSlotOperatorLease({ ...first, expiresAt: t + 1 + LEASE_MS }); // …and a peer writes the old one back
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('writes nothing from a settle that resumes after its own lease has lapsed', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    tickSlotMachineRoom([M1], false, at(ready + SLOT_SPIN_MS + 10)); // the settle starts, then awaits
    at(ready + SLOT_SPIN_MS + 10 + 20_000); // the page is frozen past its lease's term
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('accepts nothing from an accept paused under one take once this page has taken the lease again', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]); // the accept starts under the first take, then awaits
    releaseSlotOperatorLease();
    tickSlotMachineRoom([M1], false, at(ready + 1)); // taken again at once
    await acceptsDone();
    expect(spinning(M1)).toBe(false);
    expect(readSlotPlayRequests(M1)).toHaveLength(1);
    expect(readChips(PLAYER)).toBe(100);
    // Accepted once, under the new take, when its settling wait is over.
    tickSlotMachineRoom([M1], false, at(ready + 1 + SETTLE_MS));
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('writes nothing from a refund paused at an await', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    fund(M1, OTHER); // the bankroll changes hands: the round is wound down…
    tickSlotMachineRoom([M1], false, at(ready + 100));
    releaseSlotOperatorLease(); // …but the lease goes while the refund awaits
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
    expect(hasSlotEscrow(M1)).toBe(true);
  });

  it("writes nothing from a settle paused at an await once an earlier build's lease appears", async () => {
    fund(M1);
    fund(M2);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1, M2]);
    await acceptsDone();
    reveal(M1, seed);
    const t = ready + SLOT_SPIN_MS + 10;
    tickSlotMachineRoom([M1, M2], false, at(t)); // the settle starts, then awaits
    // An earlier build takes up machine 2 before the next frame.
    doc.getMap('casino').set(`slot-operator:${M2}`, {
      playerId: OPERATOR, sessionId: 'a'.repeat(64), expiresAt: t + LEASE_MS,
    });
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('writes nothing from a settle paused at an await once an earlier build starts on a machine placed since the last frame', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    const t = ready + SLOT_SPIN_MS + 10;
    tickSlotMachineRoom([M1], false, at(t)); // the settle starts, then awaits
    // A machine placed after that frame, which an earlier build takes up.
    doc.getMap('casino').set('slot-operator:slot-machine-new', {
      playerId: OPERATOR, sessionId: 'a'.repeat(64), expiresAt: t + LEASE_MS,
    });
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('leaves a mismatched reveal alone once the take is over while the settle checks it', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, randomSlotSeed()); // not the seed the player committed to
    tickSlotMachineRoom([M1], false, at(ready + SLOT_SPIN_MS + 10)); // the settle starts, then awaits
    releaseSlotOperatorLease();
    await acceptsDone();
    expect(readSlotReveal(M1, PLAYER)).not.toBeNull();
  });

  it('clears a mismatched reveal while it operates', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, randomSlotSeed());
    tickSlotMachineRoom([M1], false, at(ready + SLOT_SPIN_MS + 10));
    await acceptsDone();
    expect(readSlotReveal(M1, PLAYER)).toBeNull();
    expect(spinning(M1)).toBe(true);
  });

  it('writes nothing from a reveal-timeout refund paused at an await', async () => {
    fund(M1);
    await requestSpin(M1);
    let t = becomeOperator([M1]);
    await acceptsDone();
    // No reveal comes; the operator keeps renewing past the 30 s reveal
    // timeout, whose refund then starts and awaits.
    for (let i = 0; i < 11; i++) tickSlotMachineRoom([M1], false, at(t += 3_000));
    releaseSlotOperatorLease();
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('drops a round another operator refunded meanwhile, and refunds nothing from the next round\'s escrow', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    const first = readSlotMachineState(M1)!;
    const funding = { mode: 'owner' as const, ownerId: OPERATOR };
    // While this session had lost the lease for a while (a hidden tab gets no
    // frames), another operator refunded its round and accepted the next
    // player's spin, then went away.
    expect(refundSlotWager(M1, PLAYER, BET, funding)).toBe(true);
    buyInChips(OTHER, 100);
    expect(reserveSlotWager(M1, OTHER, BET, funding, RESERVE)).toBe('ok');
    writeSlotMachineState(M1, {
      ...first,
      round: first.round + 1,
      player: OTHER,
      requestId: 'req-other',
      fairness: { mode: 'commit-reveal', commits: ['a'.repeat(64), 'b'.repeat(64)] },
    });
    tickSlotMachineRoom([M1], false, at(ready + 100));
    await acceptsDone();
    expect(slotRoundsInHand()).toBe(0);
    // The orphaned spin is refunded to its own player, from its own escrow.
    expect(readSlotMachineState(M1)).toMatchObject({ phase: 'settled', requestId: 'req-other' });
    expect(readChips(OTHER)).toBe(100);
    expect(readChips(PLAYER)).toBe(100); // refunded once, by the other operator
    expect(readChips(OPERATOR)).toBe(10_000);
    expect(hasSlotEscrow(M1)).toBe(false);
  });

  it('drops a round another operator already refunded, without trying again', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    const first = readSlotMachineState(M1)!;
    expect(refundSlotWager(M1, PLAYER, BET, { mode: 'owner', ownerId: OPERATOR })).toBe(true);
    const refunded = { ...first, phase: 'settled' as const, credited: 0, failure: 'invalid-house-commit' as const };
    writeSlotMachineState(M1, refunded);
    tickSlotMachineRoom([M1], false, at(ready + 100));
    await acceptsDone();
    expect(slotRoundsInHand()).toBe(0);
    expect(readSlotMachineState(M1)).toEqual(refunded);
    expect(readChips(PLAYER)).toBe(100);
    expect(readChips(OPERATOR)).toBe(10_000);
  });
});

// ── What a spin needs behind it (issue #343) ───────────────────────────────

describe('the chips behind a stake', () => {
  const owner: SlotFundingConfig = { mode: 'owner', ownerId: OPERATOR };

  /** The operator with exactly `chips`. */
  function ownerHolds(chips: number): void {
    doc = new Y.Doc();
    bindCasinoDoc(doc);
    if (chips > 0) buyInChips(OPERATOR, chips);
    buyInChips(PLAYER, 200);
    fund(M1);
  }

  it("lets an owner play a machine on their own chips with no more than the stake", async () => {
    ownerHolds(BET);
    const seed = await requestSpin(M1, OPERATOR);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(readChips(OPERATOR)).toBe(0); // the stake is in, and nothing else is locked
    reveal(M1, seed, OPERATOR);
    tickSlotMachineRoom([M1], false, at(ready + SLOT_SPIN_MS + 10));
    await acceptsDone();
    expect(readSlotMachineState(M1)).toMatchObject({ phase: 'settled', player: OPERATOR });
    expect(readSlotMachineState(M1)!.failure).toBeUndefined();
    expect(readChips(OPERATOR)).toBe(BET);
    expect(hasSlotEscrow(M1)).toBe(false);
  });

  it("settles any prize of an owner's own without making or losing a chip", () => {
    for (const payout of [0, BET, RESERVE]) {
      ownerHolds(20);
      expect(reserveSlotWager(M1, OPERATOR, BET, owner, RESERVE)).toBe('ok');
      expect(readChips(OPERATOR)).toBe(20 - BET);
      expect(settleSlotWager(M1, OPERATOR, owner, payout)).toBe(true);
      expect(readChips(OPERATOR)).toBe(20);
      expect(hasSlotEscrow(M1)).toBe(false);
    }
  });

  it("hands an owner's stake back when their spin is called off", () => {
    ownerHolds(20);
    expect(reserveSlotWager(M1, OPERATOR, BET, owner, RESERVE)).toBe('ok');
    expect(refundSlotWager(M1, OPERATOR, BET, owner)).toBe(true);
    expect(readChips(OPERATOR)).toBe(20);
  });

  it('still locks the biggest prize for anyone else, and never pays past it', () => {
    ownerHolds(RESERVE - BET);
    expect(reserveSlotWager(M1, PLAYER, BET, owner, RESERVE)).toBe('ok');
    expect(readChips(OPERATOR)).toBe(0);
    expect(settleSlotWager(M1, PLAYER, owner, RESERVE + 1)).toBe(false);
    expect(settleSlotWager(M1, PLAYER, owner, RESERVE)).toBe(true);
    expect(readChips(PLAYER)).toBe(200 - BET + RESERVE);
    expect(readChips(OPERATOR)).toBe(0);
  });

  it("locks the biggest prize for an owner too where the machine has a bank of its own", () => {
    ownerHolds(1_000);
    const machine: SlotFundingConfig = { mode: 'machine', ownerId: OPERATOR };
    writeSlotFundingConfig(M1, machine);
    expect(reserveSlotWager(M1, OPERATOR, BET, machine, RESERVE)).toBe('insufficient-bankroll');
    expect(slotBankrollShortfall(M1, OPERATOR, BET, machine, RESERVE)).toBe(RESERVE - BET);
    expect(depositSlotFunding(M1, OPERATOR, RESERVE - BET)).toBe(true);
    expect(slotBankrollShortfall(M1, OPERATOR, BET, machine, RESERVE)).toBe(0);
    expect(reserveSlotWager(M1, OPERATOR, BET, machine, RESERVE)).toBe('ok');
  });

  it('counts the chips a bank is short by the sum a spin goes by, for every bet button', () => {
    for (const bet of SLOT_BETS) {
      const reserve = slotReserve(bet, DEFAULT_PAYTABLE);
      for (const held of [0, reserve - bet - 1, reserve - bet, reserve]) {
        ownerHolds(held);
        const short = slotBankrollShortfall(M1, PLAYER, bet, owner, reserve);
        expect(short).toBe(Math.max(0, reserve - bet - held));
        // Asked for nobody in particular, it is the same as for a guest.
        expect(slotBankrollShortfall(M1, null, bet, owner, reserve)).toBe(short);
        expect(reserveSlotWager(M1, PLAYER, bet, owner, reserve))
          .toBe(short === 0 ? 'ok' : 'insufficient-bankroll');
      }
    }
    ownerHolds(0);
    expect(slotBankrollShortfall(M1, OPERATOR, 100, owner, slotReserve(100))).toBe(0); // their stake, not a cover
  });

  it('counts what an overdrawn bank owes too', () => {
    ownerHolds(0);
    creditChips(OPERATOR, 10);
    // Two pages spent the same ten chips at once: the ledger adds both up.
    doc.getMap('casinoChips').set('other-page', { p: OPERATOR, d: -40, b: 0, c: 0, at: 0 });
    const short = slotBankrollShortfall(M1, PLAYER, BET, owner, RESERVE);
    expect(readChips(OPERATOR)).toBe(0);
    expect(short).toBe(RESERVE - BET + 30);
    expect(reserveSlotWager(M1, PLAYER, BET, owner, RESERVE)).toBe('insufficient-bankroll');
  });
});

// ── Whether anyone would answer a pull ─────────────────────────────────────

describe('who would answer a pull', () => {
  it('is this page, for a machine it runs or is about to run', () => {
    fund(M1);
    expect(slotOperatorState(M1)).toBe('ready');
    becomeOperator([M1]);
    expect(isSlotOperator()).toBe(true);
    expect(slotOperatorState(M1)).toBe('ready');
  });

  it("is nobody where the bank's owner has no page here", () => {
    expect(slotOperatorState(M1)).toBe('away'); // never set up
    fund(M1, OTHER);
    expect(slotOperatorState(M1)).toBe('away');
    setSoleCroupierPredicate(() => false);
    fund(M1);
    expect(slotOperatorState(M1)).toBe('away'); // a venture room: nobody runs it by itself
  });

  it("is the bank's owner while their lease is being renewed, and nobody once it lapses", () => {
    setSoleCroupierPredicate(() => false); // a guest's page
    fund(M1, OTHER);
    writeSlotOperatorLease(lease(T0 + LEASE_MS, 'other-device:tab', OTHER));
    expect(slotOperatorState(M1, at(T0))).toBe('ready');
    writeSlotOperatorLease(lease(T0 + 3_000 + LEASE_MS, 'other-device:tab', OTHER));
    expect(slotOperatorState(M1, at(T0 + 3_000))).toBe('ready');
    expect(slotOperatorState(M1, at(T0 + 3_000 + LEASE_MS - 1))).toBe('ready');
    expect(slotOperatorState(M1, at(T0 + 3_000 + LEASE_MS))).toBe('away');
    // Another owner's session at work here doesn't answer for this machine.
    writeSlotOperatorLease(lease(T0 + 60_000, 'third-device:tab', PLAYER));
    expect(slotOperatorState(M1, at(T0 + 20_000))).toBe('away');
  });

  it("is this page in a while, once another device's lease has run out", () => {
    fund(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS));
    expect(slotOperatorState(M1, at(T0))).toBe('ready'); // the owner's other device
    const lapsed = T0 + LEASE_MS;
    expect(slotOperatorState(M1, at(lapsed))).toBe('starting');
    expect(slotOperatorState(M1, at(lapsed + OPERATOR_UNCLEAN_TAKEOVER_MS - 1))).toBe('starting');
    expect(slotOperatorState(M1, at(lapsed + OPERATOR_UNCLEAN_TAKEOVER_MS))).toBe('ready');
  });

  it('is this page for a machine started by hand, and nobody for the ones that were not', () => {
    setSoleCroupierPredicate(() => false);
    fund(M1);
    fund(M2);
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(true);
    expect(slotOperatorState(M1)).toBe('ready');
    expect(slotOperatorState(M2)).toBe('away');
  });

  it('is nobody in a room this page is leaving', () => {
    fund(M1);
    leaveSlotMachineRoom();
    expect(slotOperatorState(M1)).toBe('away');
  });
});

// ── A round's stake and its spin reach a peer together ─────────────────────

/**
 * A peer applying every update this doc emits, one at a time. After each, it
 * records whether the machine shows a spin exactly when a stake is locked.
 */
function peerSeesSpinWithStake(machineId = M1): boolean[] {
  const peer = new Y.Doc();
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
  const seen: boolean[] = [];
  doc.on('update', (update: Uint8Array) => {
    Y.applyUpdate(peer, update);
    const casino = peer.getMap('casino');
    const state = casino.get(`slot:${machineId}`) as { phase?: string } | undefined;
    seen.push(casino.has(`slot-escrow:${machineId}`) === (state?.phase === 'spinning'));
  });
  return seen;
}

/** A spin another operator accepted on `machineId`: its stake is locked. */
function spinElsewhere(machineId: string, funding: SlotFundingConfig): void {
  expect(reserveSlotWager(machineId, PLAYER, BET, funding, RESERVE)).toBe('ok');
  writeSlotMachineState(machineId, {
    ...initialSlotMachineState(),
    phase: 'spinning',
    player: PLAYER,
    bet: BET,
    requestId: 'req-elsewhere',
    acceptedAt: Date.now(),
    funding,
    fairness: { mode: 'commit-reveal', commits: ['a'.repeat(64), 'b'.repeat(64)] },
  });
}

describe("a round's stake and its spin", () => {
  it('a settle pays out and ends the spin in one update', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    const seen = peerSeesSpinWithStake();
    tickSlotMachineRoom([M1], false, at(ready + SLOT_SPIN_MS + 10));
    await acceptsDone();
    expect(readSlotMachineState(M1)?.phase).toBe('settled');
    expect(hasSlotEscrow(M1)).toBe(false);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });

  it('a reveal-timeout refund returns the stake and ends the spin in one update', async () => {
    fund(M1);
    await requestSpin(M1);
    let t = becomeOperator([M1]);
    await acceptsDone();
    const seen = peerSeesSpinWithStake();
    // No reveal comes: past the 30 s reveal timeout, the round is refunded.
    for (let i = 0; i < 11; i++) tickSlotMachineRoom([M1], false, at(t += 3_000));
    await acceptsDone();
    expect(readSlotMachineState(M1)?.failure).toBe('reveal-timeout');
    expect(readChips(PLAYER)).toBe(100);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });

  it('a refund returns the stake and ends the spin in one update', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    const seen = peerSeesSpinWithStake();
    fund(M1, OTHER); // the bankroll changes hands: the round is wound down
    tickSlotMachineRoom([M1], false, at(ready + 100));
    await acceptsDone();
    expect(readSlotMachineState(M1)?.failure).toBe('invalid-house-commit');
    expect(readChips(PLAYER)).toBe(100);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });

  it('a teardown refunds the stake and removes the machine in one update', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    const seen = peerSeesSpinWithStake();
    closeSlotMachine(M1, true);
    tickSlotMachineRoom([], false, at(ready + 100)); // the operator tears it down
    await acceptsDone();
    expect(readSlotMachineState(M1)).toBeNull();
    expect(readChips(PLAYER)).toBe(100);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });

  it('a spin left with no stake locked is ended without moving chips', async () => {
    fund(M1);
    const funding = { mode: 'owner' as const, ownerId: OPERATOR };
    // Another operator accepted a spin and paid it out, but its settled state
    // never arrived: it left between the two, as an earlier build can.
    spinElsewhere(M1, funding);
    expect(settleSlotWager(M1, PLAYER, funding, 2 * BET)).toBe(true);
    becomeOperator([M1]);
    await acceptsDone();
    expect(readSlotMachineState(M1)).toMatchObject({
      phase: 'settled', requestId: 'req-elsewhere', credited: 0,
    });
    expect(readChips(PLAYER)).toBe(100 + BET);
    expect(readChips(OPERATOR)).toBe(10_000 - BET);
  });

  it("a round of this session's whose stake was returned elsewhere is ended, not paid again", async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    // Another operator refunded the round meanwhile; its state never arrived.
    expect(refundSlotWager(M1, PLAYER, BET, { mode: 'owner', ownerId: OPERATOR })).toBe(true);
    tickSlotMachineRoom([M1], false, at(ready + SLOT_SPIN_MS + 10));
    await acceptsDone();
    expect(readSlotMachineState(M1)).toMatchObject({ phase: 'settled', credited: 0 });
    expect(slotRoundsInHand()).toBe(0);
    expect(readChips(PLAYER)).toBe(100);
    expect(readChips(OPERATOR)).toBe(10_000);
  });

  it("a teardown of a machine left spinning with no stake locked still returns the machine's bankroll", async () => {
    const funding = { mode: 'machine' as const, ownerId: OPERATOR };
    writeSlotFundingConfig(M1, funding);
    expect(depositSlotFunding(M1, OPERATOR, 1_000)).toBe(true);
    spinElsewhere(M1, funding);
    expect(settleSlotWager(M1, PLAYER, funding, 0)).toBe(true); // its state never arrived
    closeSlotMachine(M1, true);
    becomeOperator([]); // the bankroll is chips: the room's operator tears it down
    await acceptsDone();
    expect(readSlotMachineState(M1)).toBeNull();
    // The bankroll, with the lost stake, is back with its owner.
    expect(readChips(OPERATOR)).toBe(10_000 + BET);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });
});

// ── Removed machines (TEARDOWN) ─────────────────────────────────────────────

/** A machine with its own bankroll (1,000 chips) and a round another operator
 *  accepted on it: both hold chips a teardown pays out. */
function machineHoldingChips(machineId: string): void {
  const funding = { mode: 'machine' as const, ownerId: OPERATOR };
  writeSlotFundingConfig(machineId, funding);
  expect(depositSlotFunding(machineId, OPERATOR, 1_000)).toBe(true);
  spinElsewhere(machineId, funding);
}

describe('a removed machine', () => {
  it('holding chips, is paid out only by the room\'s operator, past its settling wait', async () => {
    machineHoldingChips(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS)); // another device operates the room
    closeSlotMachine(M1, true);
    tickSlotMachineRoom([], false, at(T0 + 100));
    await acceptsDone();
    // Nothing is paid out while another session holds the lease.
    expect(readSlotMachineState(M1)?.phase).toBe('spinning');
    expect(hasSlotEscrow(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
    expect(isSlotOperator()).toBe(false);
    // That session lets the lease go: this one takes it for the teardown, and
    // pays out only once past its settling wait.
    doc.getMap('casino').delete(SLOT_OPERATOR_KEY);
    const t = T0 + 200;
    tickSlotMachineRoom([], false, at(t));
    await acceptsDone();
    expect(isSlotOperator()).toBe(true);
    expect(hasSlotEscrow(M1)).toBe(true);
    tickSlotMachineRoom([], false, at(t + SETTLE_MS));
    await acceptsDone();
    expect(readSlotMachineState(M1)).toBeNull();
    expect(hasSlotEscrow(M1)).toBe(false);
    expect(readChips(PLAYER)).toBe(100); // the stake back
    expect(readChips(OPERATOR)).toBe(10_000); // the bankroll back with its owner
    // With nothing left to tear down, the lease goes.
    tickSlotMachineRoom([], false, at(t + SETTLE_MS + 100));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('holding no chips, is torn down at once by whoever queued it, without the lease', async () => {
    fund(M1); // its bankroll is the owner's balance: nothing of its own
    await requestSpin(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS)); // another device operates the room
    closeSlotMachine(M1, true);
    tickSlotMachineRoom([], false, at(T0 + 100));
    expect(readSlotFundingConfig(M1)).toBeNull();
    expect(readSlotPlayRequests(M1)).toHaveLength(0);
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab'); // never taken here
    expect(slotOperatorWatchCount()).toBe(1); // the other session's lease; no teardown left
  });

  it('once the operator has paid it out, is dropped here without taking the lease', async () => {
    machineHoldingChips(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS)); // another device operates the room
    closeSlotMachine(M1, true);
    tickSlotMachineRoom([], false, at(T0 + 100));
    expect(slotOperatorWatchCount()).toBe(2); // the lease, and the teardown waiting
    // The operator tears it down (its stake refunded, its bankroll paid out).
    expect(refundSlotWager(M1, PLAYER, BET, { mode: 'machine', ownerId: OPERATOR })).toBe(true);
    expect(drainSlotMachineFunding(M1)).toBe(true);
    tickSlotMachineRoom([], false, at(T0 + 200));
    expect(slotOperatorWatchCount()).toBe(1);
    expect(readSlotMachineState(M1)).toBeNull();
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab');
  });

  it('is torn down once a settle in flight on it here has finished', async () => {
    fund(M1);
    const seed = await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    reveal(M1, seed);
    const t = ready + SLOT_SPIN_MS + 10;
    tickSlotMachineRoom([M1], false, at(t)); // the settle starts, then awaits
    closeSlotMachine(M1, true); // removed meanwhile
    tickSlotMachineRoom([], false, at(t + 1));
    await acceptsDone();
    const settled = readSlotMachineState(M1);
    expect(settled?.phase).toBe('settled'); // the settle ran to the end
    tickSlotMachineRoom([], false, at(t + 2));
    await acceptsDone();
    expect(readSlotMachineState(M1)).toBeNull();
    expect(readChips(PLAYER)).toBe(100 - BET + (settled?.credited ?? 0));
  });

  it('writes nothing from a teardown paused at an await once the lease goes', async () => {
    fund(M1);
    await requestSpin(M1);
    const ready = becomeOperator([M1]);
    await acceptsDone();
    closeSlotMachine(M1, true);
    tickSlotMachineRoom([], false, at(ready + 100)); // the teardown starts, then awaits
    releaseSlotOperatorLease();
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(hasSlotEscrow(M1)).toBe(true);
    expect(readChips(PLAYER)).toBe(100 - BET);
  });

  it('put back before its teardown ran, is not torn down', async () => {
    machineHoldingChips(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS)); // another device operates the room
    closeSlotMachine(M1, true);
    tickSlotMachineRoom([M1], false, at(T0 + 100)); // back in the room
    expect(slotOperatorWatchCount()).toBe(1);
    doc.getMap('casino').delete(SLOT_OPERATOR_KEY);
    becomeOperator([M1], T0 + 200);
    await acceptsDone();
    expect(readSlotFundingConfig(M1)).not.toBeNull();
    expect(readChips(OPERATOR)).toBe(9_000);
  });

  it('whose stake can\'t be refunded here keeps its keys, and the lease goes', async () => {
    // A legacy shared-bankroll round: this build never touches its escrow.
    const funding = { mode: 'shared' as const, ownerId: OPERATOR };
    writeSlotFundingConfig(M1, funding);
    writeSlotMachineState(M1, {
      ...initialSlotMachineState(),
      phase: 'spinning',
      player: PLAYER,
      bet: BET,
      requestId: 'req-legacy',
      funding,
      fairness: { mode: 'commit-reveal', commits: ['a'.repeat(64), 'b'.repeat(64)] },
    });
    doc.getMap('casino').set(`slot-escrow:${M1}`, RESERVE);
    closeSlotMachine(M1, true);
    const ready = becomeOperator([]); // one attempt, under the lease
    await acceptsDone();
    expect(hasSlotEscrow(M1)).toBe(true);
    tickSlotMachineRoom([], false, at(ready + 100));
    expect(readSlotOperatorLease()).toBeNull();
    expect(slotOperatorWatchCount()).toBe(0);
  });

  it('whose refund fails keeps its keys after one attempt, and the lease goes', async () => {
    const funding = { mode: 'machine' as const, ownerId: OPERATOR };
    writeSlotFundingConfig(M1, funding);
    writeSlotMachineState(M1, {
      ...initialSlotMachineState(),
      phase: 'spinning',
      player: PLAYER,
      bet: BET,
      requestId: 'req-short',
      funding,
      fairness: { mode: 'commit-reveal', commits: ['a'.repeat(64), 'b'.repeat(64)] },
    });
    // A stake locked that can't cover its own refund, with an empty bankroll.
    doc.getMap('casino').set(`slot-escrow:${M1}`, 0);
    closeSlotMachine(M1, true);
    const ready = becomeOperator([]);
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(hasSlotEscrow(M1)).toBe(true);
    tickSlotMachineRoom([], false, at(ready + 100));
    expect(readSlotOperatorLease()).toBeNull();
    expect(slotOperatorWatchCount()).toBe(0);
  });

  it('whose bankroll its owner can\'t be credited keeps it, and the lease goes', async () => {
    const funding = { mode: 'machine' as const, ownerId: OPERATOR };
    writeSlotFundingConfig(M1, funding);
    expect(depositSlotFunding(M1, OPERATOR, 1_000)).toBe(true);
    // The owner's balance can't take another 1,000 chips.
    doc.getMap('casino').set(`bal:${OPERATOR}`, Number.MAX_SAFE_INTEGER - 10);
    closeSlotMachine(M1, true);
    const ready = becomeOperator([]);
    await acceptsDone();
    expect(readSlotFundingBalance(M1, funding)).toBe(1_000);
    expect(readSlotFundingConfig(M1)).not.toBeNull();
    tickSlotMachineRoom([], false, at(ready + 100));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('whose bankroll has no owner on record keeps it', async () => {
    const funding = { mode: 'machine' as const, ownerId: OPERATOR };
    writeSlotFundingConfig(M1, funding);
    expect(depositSlotFunding(M1, OPERATOR, 1_000)).toBe(true);
    doc.getMap('casino').delete(`slot-funding:${M1}`); // a peer deleted its funding record
    closeSlotMachine(M1, true);
    becomeOperator([]);
    await acceptsDone();
    expect(readSlotFundingBalance(M1, funding)).toBe(1_000);
  });

  it('with a stake locked but no round to refund it by, keeps the stake and the machine', async () => {
    // An earlier build's stake whose spin never arrived: an escrow, no spin.
    const funding = { mode: 'machine' as const, ownerId: OPERATOR };
    writeSlotFundingConfig(M1, funding);
    expect(depositSlotFunding(M1, OPERATOR, 1_000)).toBe(true);
    expect(reserveSlotWager(M1, PLAYER, BET, funding, RESERVE)).toBe('ok');
    closeSlotMachine(M1, true);
    const ready = becomeOperator([]);
    await acceptsDone();
    expect(hasSlotEscrow(M1)).toBe(true);
    expect(readSlotFundingBalance(M1, funding)).toBe(1_000 + BET - RESERVE);
    expect(readChips(PLAYER)).toBe(100 - BET);
    tickSlotMachineRoom([], false, at(ready + 100));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('is left to the sessions that may still manage the room', async () => {
    machineHoldingChips(M1);
    closeSlotMachine(M1, true);
    setSoleCroupierPredicate(() => false); // the deed changed hands
    becomeOperator([]); // …and this client may not run machines by hand either
    await acceptsDone();
    expect(slotOperatorWatchCount()).toBe(0);
    expect(readSlotOperatorLease()).toBeNull();
    expect(hasSlotEscrow(M1)).toBe(true);
    expect(readSlotFundingBalance(M1, { mode: 'machine', ownerId: OPERATOR })).toBeGreaterThan(0);
  });

  it('takes no wager from an accept paused at an await when it is removed', async () => {
    fund(M1);
    await requestSpin(M1);
    becomeOperator([M1]); // the accept starts, then awaits
    closeSlotMachine(M1, true); // removed before the next room tick
    await acceptsDone();
    expect(spinning(M1)).toBe(false);
    expect(hasSlotEscrow(M1)).toBe(false);
    expect(readChips(PLAYER)).toBe(100);
  });

  it('belongs to the room it was queued in', () => {
    closeSlotMachine(M1, true); // queued in this room
    // The next room's doc, bound without a leave, holds a machine of that id.
    bindCasinoDoc(new Y.Doc());
    buyInChips(OPERATOR, 10_000);
    buyInChips(PLAYER, 100);
    machineHoldingChips(M1);
    tickSlotMachineRoom([], false, at(T0 + 100));
    expect(readSlotOperatorLease()).toBeNull();
    expect(slotOperatorWatchCount()).toBe(0);
  });

  it('is forgotten on leaving the room', () => {
    machineHoldingChips(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS));
    closeSlotMachine(M1, true);
    tickSlotMachineRoom([], false, at(T0 + 100));
    expect(slotOperatorWatchCount()).toBe(2);
    leaveSlotMachineRoom();
    expect(slotOperatorWatchCount()).toBe(0);
  });
});

// ── By hand (venture rooms) ──────────────────────────────────────────────────

describe('running machines by hand', () => {
  beforeEach(() => setSoleCroupierPredicate(() => false));

  it('RUN takes the room lease at once and operates only the machines started here', async () => {
    fund(M1);
    fund(M2);
    await requestSpin(M1);
    await requestSpin(M2);
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(true);
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
    expect(isManualSlotMachineRunning(M1, OPERATOR)).toBe(true);
    expect(isManualSlotMachineRunning(M2, OPERATOR)).toBe(false);
    tickSlotMachineRoom([M1, M2], true, at(T0 + SETTLE_MS));
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    expect(spinning(M2)).toBe(false);
  });

  it("RUN takes no lease until the room's state is in, or it has waited long enough for it", () => {
    setRoomStateArrivedCheck(() => false);
    try {
      fund(M1);
      expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(false);
      expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0 + ROOM_STATE_WAIT_MS - 1))).toBe(false);
      expect(readSlotOperatorLease()).toBeNull();
      expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0 + ROOM_STATE_WAIT_MS))).toBe(true);
      expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
    } finally {
      setRoomStateArrivedCheck(() => true);
    }
  });

  it('keeps running a machine by hand across a lapse of its own lease, and takes the lease again', () => {
    fund(M1);
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(true);
    tickSlotMachineRoom([M1], true, at(T0 + SETTLE_MS));
    // No frames for a while (a background tab): its own lease lapses.
    tickSlotMachineRoom([M1], true, at(T0 + 20_000));
    expect(readSlotOperatorLease()).toBeNull();
    tickSlotMachineRoom([M1], true, at(T0 + 20_001));
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
    expect(isManualSlotMachineRunning(M1, OPERATOR)).toBe(true);
  });

  it('stops running a machine by hand once another session takes the lease, and leaves it stopped', () => {
    fund(M1);
    setManualSlotMachineRunning(M1, OPERATOR, true, at(T0));
    writeSlotOperatorLease(lease(T0 + LEASE_MS)); // another session took the room over
    tickSlotMachineRoom([M1], true, at(T0 + 100));
    expect(isManualSlotMachineRunning(M1, OPERATOR)).toBe(false);
    // Not taken back up when that session lets go: RUN is pressed again.
    doc.getMap('casino').delete(SLOT_OPERATOR_KEY);
    tickSlotMachineRoom([M1], true, at(T0 + 200));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('forgets them too when another session takes the lease between its own lapse and its next frame', () => {
    fund(M1);
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(true);
    tickSlotMachineRoom([M1], true, at(T0 + SETTLE_MS));
    // No frames for a while: its own lease lapses, and this frame clears it.
    tickSlotMachineRoom([M1], true, at(T0 + 20_000));
    expect(readSlotOperatorLease()).toBeNull();
    // Another session takes the room before this page's next frame.
    writeSlotOperatorLease(lease(T0 + 20_000 + LEASE_MS));
    tickSlotMachineRoom([M1], true, at(T0 + 20_001));
    expect(isManualSlotMachineRunning(M1, OPERATOR)).toBe(false);
    // Not taken back up when that session lets go: RUN is pressed again.
    doc.getMap('casino').delete(SLOT_OPERATOR_KEY);
    tickSlotMachineRoom([M1], true, at(T0 + 20_100));
    expect(readSlotOperatorLease()).toBeNull();
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0 + 20_200))).toBe(true);
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it('RUN takes the lease afresh when the record naming this page carries another take', () => {
    fund(M1);
    fund(M2);
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(true);
    const first = readSlotOperatorLease()!;
    writeSlotOperatorLease({ ...first, tenure: 'forged' });
    expect(isManualSlotMachineRunning(M1, OPERATOR)).toBe(false);
    expect(setManualSlotMachineRunning(M2, OPERATOR, true, at(T0 + 10))).toBe(true);
    expect([first.tenure, 'forged']).not.toContain(readSlotOperatorLease()!.tenure);
    expect(isManualSlotMachineRunning(M2, OPERATOR)).toBe(true);
  });

  it('STOP lets the lease go on the next frame once no machine is run here', () => {
    fund(M1);
    setManualSlotMachineRunning(M1, OPERATOR, true, at(T0));
    expect(setManualSlotMachineRunning(M1, OPERATOR, false, at(T0 + 10))).toBe(true);
    tickSlotMachineRoom([M1], true, at(T0 + 20));
    expect(readSlotOperatorLease()).toBeNull();
  });

  it("RUN is refused while another session operates the room's slots, or for another's bankroll", () => {
    fund(M1);
    fund(M2, OTHER);
    expect(setManualSlotMachineRunning(M2, OPERATOR, true, at(T0))).toBe(false);
    writeSlotOperatorLease(lease(T0 + LEASE_MS, 'other-device:tab', OTHER));
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(false);
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab');
  });

  it('stops running them when this client may no longer edit the room, refunding a round in flight', async () => {
    fund(M1);
    await requestSpin(M1);
    setManualSlotMachineRunning(M1, OPERATOR, true, at(T0));
    tickSlotMachineRoom([M1], true, at(T0 + SETTLE_MS));
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    tickSlotMachineRoom([M1], false, at(T0 + SETTLE_MS + 100));
    await acceptsDone();
    expect(isManualSlotMachineRunning(M1, OPERATOR)).toBe(false);
    expect(readChips(PLAYER)).toBe(100);
    tickSlotMachineRoom([M1], false, at(T0 + SETTLE_MS + 200));
    expect(readSlotOperatorLease()).toBeNull();
  });
});

// ── Earlier builds ───────────────────────────────────────────────────────────

describe("earlier builds' per-machine leases", () => {
  const legacyKey = `slot-operator:${M1}`;
  const legacy = (expiresAt: number): SlotOperatorLease => ({
    playerId: OPERATOR,
    sessionId: 'a'.repeat(64), // an earlier build's session id
    expiresAt,
  });

  it('keep this build off every machine in the room while one is being renewed', async () => {
    fund(M1);
    fund(M2);
    await requestSpin(M2);
    const map = doc.getMap('casino');
    for (let t = T0; t <= T0 + 20_000; t += 1_000) {
      if ((t - T0) % 3_000 === 0) map.set(legacyKey, legacy(t + LEASE_MS));
      tickSlotMachineRoom([M1, M2], false, at(t));
    }
    await acceptsDone();
    expect(readSlotOperatorLease()).toBeNull();
    expect(spinning(M2)).toBe(false);
    setSoleCroupierPredicate(() => false);
    expect(setManualSlotMachineRunning(M2, OPERATOR, true, at(T0 + 20_000))).toBe(false);
  });

  it('once lapsed, are deleted by a session that could operate, which then takes the room', () => {
    fund(M1);
    doc.getMap('casino').set(legacyKey, legacy(T0 + LEASE_MS));
    tickSlotMachineRoom([M1], false, at(T0));
    expect(readSlotOperatorLease()).toBeNull();
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS));
    expect(doc.getMap('casino').has(legacyKey)).toBe(false);
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it("count for a machine the room doesn't list, and one nobody renews is tidied after a term", () => {
    fund(M1);
    const leftover = 'slot-operator:slot-machine-gone';
    doc.getMap('casino').set(leftover, legacy(T0 + LEASE_MS));
    tickSlotMachineRoom([M1], false, at(T0));
    expect(readSlotOperatorLease()).toBeNull(); // held off while it may be live
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS));
    expect(doc.getMap('casino').has(leftover)).toBe(false);
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it("are found through an index that follows the doc's writes, local and remote, without walking the map", () => {
    const map = doc.getMap('casino');
    map.set(`slot-operator:${M1}`, legacy(T0 + LEASE_MS));
    // Another client's write, merged in.
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    peer.getMap('casino').set(`slot-operator:${M2}`, legacy(T0 + LEASE_MS));
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(doc)));
    const walks = (['keys', 'entries', 'values', 'forEach'] as const)
      .map((method) => vi.spyOn(Y.Map.prototype, method));
    expect(readLegacySlotOperatorMachineIds().machineIds.sort()).toEqual([M1, M2].sort());
    map.delete(`slot-operator:${M1}`);
    expect(readLegacySlotOperatorMachineIds()).toEqual({ machineIds: [M2], more: false });
    // The room's own lease is not an earlier build's.
    writeSlotOperatorLease(lease(T0 + LEASE_MS));
    expect(readLegacySlotOperatorMachineIds()).toEqual({ machineIds: [M2], more: false });
    for (const walk of walks) expect(walk).not.toHaveBeenCalled();
    for (const walk of walks) walk.mockRestore();
    // A doc bound with records already in it is indexed when it is bound.
    bindCasinoDoc(peer);
    expect(readLegacySlotOperatorMachineIds().machineIds.sort()).toEqual([M1, M2].sort());
  });

  it('past the read cap, hold the room off, and are tidied a batch a term until the rest fit', () => {
    fund(M1);
    const map = doc.getMap('casino');
    const key = (i: number): string => `slot-operator:flood-${i}`;
    const past = 10;
    for (let i = 0; i < LEGACY_SLOT_LEASE_READ_CAP; i++) map.set(key(i), legacy(T0 + LEASE_MS));
    expect(readLegacySlotOperatorMachineIds().more).toBe(false); // exactly the cap: all read
    for (let i = LEGACY_SLOT_LEASE_READ_CAP; i < LEGACY_SLOT_LEASE_READ_CAP + past; i++) {
      map.set(key(i), legacy(T0 + LEASE_MS));
    }
    const first = readLegacySlotOperatorMachineIds();
    expect(first.machineIds).toHaveLength(LEGACY_SLOT_LEASE_READ_CAP);
    expect(first.more).toBe(true);
    // The unread ones may be live: nothing is taken, even once the read batch lapses.
    tickSlotMachineRoom([M1], false, at(T0));
    expect(readSlotOperatorLease()).toBeNull();
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS));
    expect(readSlotOperatorLease()).toBeNull();
    expect(map.has(key(0))).toBe(false); // the batch it read, lapsed, is deleted
    // The rest now fit, and are first seen on the next frame: a term of their own.
    const rest = readLegacySlotOperatorMachineIds();
    expect(rest.more).toBe(false);
    expect(rest.machineIds).toHaveLength(past);
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS + 1));
    expect(readSlotOperatorLease()).toBeNull();
    tickSlotMachineRoom([M1], false, at(T0 + 2 * LEASE_MS + 1));
    expect(readLegacySlotOperatorMachineIds()).toEqual({ machineIds: [], more: false });
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it("read no more than the cap's worth of records a frame, however many a peer writes", () => {
    fund(M1);
    const map = doc.getMap('casino');
    doc.transact(() => {
      for (let i = 0; i < 5_000; i++) map.set(`slot-operator:flood-${i}`, legacy(T0 + LEASE_MS));
    });
    const get = vi.spyOn(Y.Map.prototype, 'get');
    tickSlotMachineRoom([M1], false, at(T0));
    const leaseReads = get.mock.calls.filter(([k]) => String(k).startsWith(`${SLOT_OPERATOR_KEY}:`));
    get.mockRestore();
    expect(leaseReads.length).toBeGreaterThan(0);
    expect(leaseReads.length).toBeLessThanOrEqual(LEGACY_SLOT_LEASE_READ_CAP);
    expect(readSlotOperatorLease()).toBeNull();
  });

  it('count only records that are leases: junk under the prefix neither fills the cap nor holds the room off', () => {
    fund(M1);
    const map = doc.getMap('casino');
    doc.transact(() => {
      for (let i = 0; i < LEGACY_SLOT_LEASE_READ_CAP * 2; i++) {
        map.set(`slot-operator:junk-${i}`, i % 2 ? 'not a lease' : { expiresAt: T0 + LEASE_MS });
      }
    });
    expect(readLegacySlotOperatorMachineIds()).toEqual({ machineIds: [], more: false });
    // A real one among the junk is still found, and held for its term.
    map.set(legacyKey, legacy(T0 + LEASE_MS));
    expect(readLegacySlotOperatorMachineIds()).toEqual({ machineIds: [M1], more: false });
    tickSlotMachineRoom([M1], false, at(T0));
    expect(readSlotOperatorLease()).toBeNull();
    tickSlotMachineRoom([M1], false, at(T0 + LEASE_MS));
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it('follow a record rewritten to junk and back, and ignore junk a doc is bound with', () => {
    const map = doc.getMap('casino');
    map.set(legacyKey, legacy(T0 + LEASE_MS));
    expect(readLegacySlotOperatorMachineIds().machineIds).toEqual([M1]);
    map.set(legacyKey, { playerId: OPERATOR }); // no longer a lease
    expect(readLegacySlotOperatorMachineIds().machineIds).toEqual([]);
    map.set(legacyKey, legacy(T0 + LEASE_MS));
    expect(readLegacySlotOperatorMachineIds().machineIds).toEqual([M1]);
    const other = new Y.Doc();
    other.getMap('casino').set(`slot-operator:${M2}`, 42);
    other.getMap('casino').set(`slot-operator:${M1}`, legacy(T0 + LEASE_MS));
    bindCasinoDoc(other);
    expect(readLegacySlotOperatorMachineIds().machineIds).toEqual([M1]);
  });

  it('are forgotten once their record is gone, whoever deleted it', () => {
    fund(M1);
    const map = doc.getMap('casino');
    map.set(`slot-operator:${M1}`, legacy(T0 + LEASE_MS));
    map.set(`slot-operator:${M2}`, legacy(T0 + LEASE_MS));
    tickSlotMachineRoom([M1], false, at(T0));
    expect(slotOperatorWatchCount()).toBe(2);
    map.delete(`slot-operator:${M1}`); // an earlier build letting it go
    tickSlotMachineRoom([M1], false, at(T0 + 100));
    expect(slotOperatorWatchCount()).toBe(1);
  });

  it('are never deleted by a visitor', () => {
    setSoleCroupierPredicate(() => false);
    fund(M1);
    doc.getMap('casino').set(legacyKey, legacy(T0 + LEASE_MS));
    tickSlotMachineRoom([M1], false, at(T0));
    tickSlotMachineRoom([M1], false, at(T0 + 60_000));
    expect(doc.getMap('casino').has(legacyKey)).toBe(true);
  });

  it('are never written by this build', async () => {
    fund(M1);
    await requestSpin(M1);
    becomeOperator([M1]);
    await acceptsDone();
    expect(spinning(M1)).toBe(true);
    const keys = [...doc.getMap('casino').keys()].filter((k) => k.startsWith('slot-operator'));
    expect(keys).toEqual([SLOT_OPERATOR_KEY]);
  });

  it('refuse RUN when one is renewed after the last room tick, before the click', () => {
    setSoleCroupierPredicate(() => false);
    fund(M1);
    fund(M2);
    tickSlotMachineRoom([M1, M2], true, at(T0)); // no earlier build here yet
    // An earlier build takes machine 1 up between that frame and a click on machine 2.
    doc.getMap('casino').set(legacyKey, legacy(T0 + LEASE_MS));
    expect(setManualSlotMachineRunning(M2, OPERATOR, true, at(T0 + 10))).toBe(false);
    expect(readSlotOperatorLease()).toBeNull();
    expect(isManualSlotMachineRunning(M2, OPERATOR)).toBe(false);
    // Not renewed again: RUN works once it has lapsed.
    expect(setManualSlotMachineRunning(M2, OPERATOR, true, at(T0 + 10 + LEASE_MS))).toBe(true);
  });

  it("refuse RUN on a machine no room tick has seen yet, while that machine's is renewed", () => {
    setSoleCroupierPredicate(() => false);
    fund(M1);
    doc.getMap('casino').set(legacyKey, legacy(T0 + LEASE_MS));
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0))).toBe(false);
    expect(readSlotOperatorLease()).toBeNull();
  });
});

// ── Leaving ──────────────────────────────────────────────────────────────────

describe('leaving the room', () => {
  it('releases the lease, then operates and watches nothing there until another doc is bound', async () => {
    fund(M1);
    becomeOperator([M1]);
    leaveSlotMachineRoom();
    expect(readSlotOperatorLease()).toBeNull();
    await requestSpin(M1);
    tickSlotMachineRoom([M1], false, at(T0 + 10_000));
    await acceptsDone();
    expect(readSlotOperatorLease()).toBeNull();
    expect(spinning(M1)).toBe(false);
    expect(slotOperatorWatchCount()).toBe(0);
    setSoleCroupierPredicate(() => false);
    expect(setManualSlotMachineRunning(M1, OPERATOR, true, at(T0 + 10_000))).toBe(false);

    // The next room's doc lifts it.
    setSoleCroupierPredicate(() => true);
    bindCasinoDoc(new Y.Doc());
    fund(M1);
    tickSlotMachineRoom([M1], false, at(T0 + 20_000));
    expect(readSlotOperatorLease()?.sessionId).toBe(slotOperatorSession());
  });

  it('forgets what it watched in the room', () => {
    fund(M1);
    writeSlotOperatorLease(lease(T0 + LEASE_MS));
    doc.getMap('casino').set(`slot-operator:${M2}`, {
      playerId: OPERATOR, sessionId: 'b'.repeat(64), expiresAt: T0 + LEASE_MS,
    });
    tickSlotMachineRoom([M1, M2], false, at(T0));
    expect(slotOperatorWatchCount()).toBe(2); // the room's lease + an earlier build's
    leaveSlotMachineRoom();
    expect(slotOperatorWatchCount()).toBe(0);
  });

  it("releasing leaves another session's lease alone", () => {
    writeSlotOperatorLease(lease(T0 + LEASE_MS));
    releaseSlotOperatorLease();
    expect(readSlotOperatorLease()?.sessionId).toBe('other-device:tab');
  });
});
