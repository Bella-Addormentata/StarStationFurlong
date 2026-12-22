/**
 * 🎰 Sitting at a slot machine (createSlotMachineUI's cabinet session, issue
 * #343): the bet a player sits down to, what the bet buttons do where the
 * bank can't cover them, what a pull says when it can't go through, and what
 * becomes of a pull nobody answers. Against a real casino doc, with this
 * page's own operator ticked by hand, a stand-in window, and the sign, the
 * HUD line and the lever logged.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  bindCasinoDoc,
  buyInChips,
  clearSlotOperatorLease,
  hasSlotEscrow,
  readChips,
  readSlotFundingConfig,
  readSlotMachineState,
  readSlotOperatorLease,
  readSlotPlayRequests,
  readSlotReveal,
  spendChips,
  writeSlotFundingConfig,
  writeSlotMachineState,
  writeSlotOperatorLease,
} from './casinoDoc';
import { stubDom } from './computedCrapsUiKit';
import { setSoleCroupierPredicate } from './croupier';
import { createSlotMachineUI, operateActiveSlotMachine, type DeviceUI } from './devices';
import {
  commitSlotSeed, initialSlotMachineState, SLOT_REQUEST_TTL_MS, SLOT_SPIN_MS,
  type SlotMachineState, type SlotPlayRequest,
} from './games/slots';
import { getPlayerId } from './identity';
import { leaveSlotMachineRoom, tickSlotMachineRoom } from './slotCroupier';

const ME = getPlayerId();
const OWNER = 'player-Owner';
const M = 'slot-machine-1';
const T0 = 1_000_000_000;

let doc: Y.Doc;
let ui: DeviceUI | null = null;
/** Whether this page's player owns the room (isHouse). */
let house = true;
/** What the cabinet and the HUD were told, in order. */
let bets: number[] = [];
let signs: string[] = [];
let hints: string[] = [];
let pulls = 0;
let keyDown: ((e: unknown) => void) | null = null;

/** Sit down at the machine. */
function sit(): void {
  ui = createSlotMachineUI({
    itemId: M,
    isHouse: () => house,
    onDenominationChange: (amount) => bets.push(amount),
    onMessage: (message) => signs.push(message),
    onHint: (text) => hints.push(text),
    onPull: () => { pulls += 1; },
  });
  ui.mount({} as HTMLElement);
}

const press = (bet: number): boolean => operateActiveSlotMachine(M, 'denomination', bet);

/** Pull the lever and let the pull's hashes run out. */
async function pull(): Promise<void> {
  operateActiveSlotMachine(M, 'pull');
  await settleWork();
}

/** SHA-256 digests started and not yet finished: a pull and the operator wait
 *  on nothing else. */
let digestsInFlight = 0;

/** Turns of the event loop until no digest has been in flight for ten of
 *  them, however long a loaded machine takes over each. */
async function settleWork(): Promise<void> {
  for (let quiet = 0; quiet < 10;) {
    await new Promise((resolve) => setImmediate(resolve));
    quiet = digestsInFlight === 0 ? quiet + 1 : 0;
  }
}

/** Tick this page's operator through `ms`, a quarter second at a time. */
async function run(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 250) {
    vi.advanceTimersByTime(250);
    tickSlotMachineRoom([M], false, Date.now());
    await settleWork();
  }
}

/** The room's owner on another device, at work on this machine (or not). */
function ownerElsewhere(chips: number, present = true): void {
  house = false;
  setSoleCroupierPredicate(() => false);
  if (chips > 0) buyInChips(OWNER, chips);
  writeSlotFundingConfig(M, { mode: 'owner', ownerId: OWNER });
  if (present) ownerRenews();
}

let renewal = 0;
function ownerRenews(playerId = OWNER): void {
  renewal += 1;
  writeSlotOperatorLease({ playerId, sessionId: 'other-device:tab', expiresAt: Date.now() + 8_000 + renewal });
}

/** The spin the owner's page puts on the machine when it takes a pull up. */
function spinFor(request: SlotPlayRequest): SlotMachineState {
  return {
    ...initialSlotMachineState(),
    phase: 'spinning',
    round: 2,
    player: request.player,
    bet: request.bet,
    requestId: request.requestId,
    acceptedAt: Date.now(),
    funding: { mode: 'owner', ownerId: OWNER },
    fairness: { mode: 'commit-reveal', commits: [request.playerCommit, 'c'.repeat(64)] },
  };
}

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
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(T0);
  keyDown = null;
  stubDom({
    addEventListener: (type: string, fn: (e: unknown) => void) => { if (type === 'keydown') keyDown = fn; },
    removeEventListener: () => { keyDown = null; },
  });
  vi.stubGlobal('Element', class {});
  doc = new Y.Doc();
  bindCasinoDoc(doc);
  setSoleCroupierPredicate(() => true);
  house = true;
  bets = [];
  signs = [];
  hints = [];
  pulls = 0;
});

afterEach(async () => {
  ui?.unmount();
  ui = null;
  await settleWork();
  leaveSlotMachineRoom();
  setSoleCroupierPredicate(() => true);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('an owner at their own machine', () => {
  it('spins at a bet of 5 with only 5 chips, and keeps them whatever the reels say', async () => {
    buyInChips(ME, 5);
    sit();
    expect(readSlotFundingConfig(M)).toEqual({ mode: 'owner', ownerId: ME });
    expect(bets).toEqual([5]);
    await run(2_500); // this page takes the room's lease and waits its settling time
    await pull();
    expect(pulls).toBe(1);
    expect(signs).toEqual(['WAIT']);
    await run(500);
    expect(readSlotMachineState(M)).toMatchObject({ phase: 'spinning', bet: 5, player: ME });
    await run(SLOT_SPIN_MS + 500);
    const state = readSlotMachineState(M)!;
    expect(state.phase).toBe('settled');
    expect(state.failure).toBeUndefined();
    expect(readChips(ME)).toBe(5);
    // Told once why the count never moves, not at every spin.
    expect(hints).toEqual([expect.stringContaining('your chip count stays the same')]);
    await pull();
    await run(SLOT_SPIN_MS + 1_000);
    expect(readSlotMachineState(M)!.round).toBe(state.round + 1);
    expect(hints).toHaveLength(1);
  });

  it('sits down to a bet of 1 with fewer than 5 chips, and says what a bigger one takes', async () => {
    buyInChips(ME, 3);
    sit();
    expect(bets).toEqual([1]);
    press(25);
    expect(bets).toEqual([1, 25]); // their own bank covers it; their chips don't
    await pull();
    expect(signs).toEqual(['NO CHIPS']);
    expect(hints).toEqual(['This bet takes 25 chips and you have 3. Pick a smaller bet, or buy more at a cashier.']);
    expect(readSlotPlayRequests(M)).toEqual([]);
  });

  it('is sent to the cashier with no chips at all, and the lever still moves', async () => {
    sit();
    await pull();
    expect(pulls).toBe(1);
    expect(signs).toEqual(['NO CHIPS']);
    expect(hints).toEqual(['You have no chips. Buy some at a cashier, then pull again.']);
  });

  it('pulls with Space, but not into a field being typed in', async () => {
    buyInChips(ME, 10);
    sit();
    const space = { code: 'Space', repeat: false, target: null, preventDefault: () => {} };
    keyDown!({ ...space, repeat: true });
    expect(pulls).toBe(0);
    keyDown!(space);
    await settleWork();
    expect(pulls).toBe(1);
    expect(readSlotPlayRequests(M)).toMatchObject([{ player: ME, bet: 5 }]);
  });

  it('is told how short a machine with a bank of its own is, and where to add chips', async () => {
    buyInChips(ME, 1_000);
    writeSlotFundingConfig(M, { mode: 'machine', ownerId: ME });
    sit();
    expect(bets).toEqual([5]);
    await pull();
    expect(signs).toEqual(['HOUSE SHORT']);
    expect(hints[0]).toBe('This machine\'s bank needs 99 more chips to cover its prizes. Add some in its ⚙️ settings.');
  });
});

describe('a guest', () => {
  it('sits down to the highest bet up to 5 that the bank covers', () => {
    buyInChips(ME, 100);
    ownerElsewhere(495);
    sit();
    expect(bets).toEqual([5]);
    ui!.unmount();
    bindCasinoDoc(new Y.Doc());
    buyInChips(ME, 100);
    ownerElsewhere(494);
    sit();
    expect(bets).toEqual([5, 1]);
  });

  it('pressing a bet the bank can\'t cover sets the highest it can, and says so', () => {
    buyInChips(ME, 100);
    ownerElsewhere(600);
    sit();
    press(100);
    expect(bets).toEqual([5, 5]);
    expect(signs).toEqual(['MAX BET 5']);
    expect(hints).toEqual(['A bet of 100 could win 10000 chips, and its owner can only cover bets up to 5 right now.']);
    press(1);
    expect(bets).toEqual([5, 5, 1]);
    expect(press(7)).toBe(true); // no such button
    expect(bets).toEqual([5, 5, 1]);
  });

  it('is told when the bank has shrunk since they sat down, and nothing is spun at another stake', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(600);
    sit();
    expect(spendChips(OWNER, 450)).toBe(true);
    await pull();
    expect(signs).toEqual(['MAX BET 1']);
    expect(bets).toEqual([5, 1]);
    expect(readSlotPlayRequests(M)).toEqual([]);
    await pull();
    expect(readSlotPlayRequests(M)).toMatchObject([{ player: ME, bet: 1 }]);
  });

  it('is told how short the owner is where not even 1 chip is covered', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(40);
    sit();
    await pull();
    expect(signs).toEqual(['HOUSE SHORT']);
    expect(hints).toEqual(['The owner needs 59 more chips to cover this machine\'s prizes. No chips were taken.']);
    expect(readSlotPlayRequests(M)).toEqual([]);
  });

  it('is told at once when the owner is away, before anything about chips', async () => {
    ownerElsewhere(10_000, false);
    sit();
    await pull();
    expect(signs).toEqual(['OWNER AWAY']);
    expect(hints).toEqual([expect.stringContaining('only runs while its owner is here')]);
    expect(readSlotPlayRequests(M)).toEqual([]);
  });

  it('has a pull called off once the owner leaves while it waits', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(10_000);
    sit();
    await pull();
    expect(signs).toEqual(['WAIT']);
    expect(readSlotPlayRequests(M)).toHaveLength(1);
    vi.advanceTimersByTime(4_000);
    expect(readSlotPlayRequests(M)).toHaveLength(1);
    clearSlotOperatorLease(); // the owner's page closed
    vi.advanceTimersByTime(1_000);
    expect(readSlotPlayRequests(M)).toEqual([]);
    expect(signs).toEqual(['WAIT', 'OWNER AWAY']);
    expect(readChips(ME)).toBe(100);
    // The lever works again straight away.
    ownerRenews();
    await pull();
    expect(signs).toEqual(['WAIT', 'OWNER AWAY', 'WAIT']);
  });

  it('has a pull called off when an operator that is there never answers', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(10_000);
    sit();
    await pull();
    for (let waited = 0; waited < SLOT_REQUEST_TTL_MS - 1_000; waited += 1_000) {
      ownerRenews();
      vi.advanceTimersByTime(1_000);
    }
    expect(signs).toEqual(['WAIT']);
    ownerRenews();
    vi.advanceTimersByTime(1_000);
    expect(signs).toEqual(['WAIT', 'NO ANSWER']);
    expect(readSlotPlayRequests(M)).toEqual([]);
  });

  it('leaves a pull the owner has taken up to them, however long it spins', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(10_000);
    sit();
    await pull();
    writeSlotMachineState(M, spinFor(readSlotPlayRequests(M)[0]));
    clearSlotOperatorLease();
    vi.advanceTimersByTime(SLOT_REQUEST_TTL_MS + 5_000);
    expect(signs).toEqual(['WAIT']); // still the operator's to end
    // The next operator calls the spin off: the player hears why.
    writeSlotMachineState(M, { ...readSlotMachineState(M)!, phase: 'settled', credited: 0, failure: 'invalid-house-commit' });
    expect(hints).toEqual(['The spin was called off. Your chips are back.']);
  });

  it.each([
    {
      why: 'nothing more was heard of the owner',
      callOff: () => {
        clearSlotOperatorLease();
        vi.advanceTimersByTime(1_000);
      },
      again: () => ownerRenews(),
    },
    { why: 'they stood up', callOff: () => ui!.unmount(), again: sit },
  ])('still plays a pull called off because $why, when the owner had just taken it up', async ({ callOff, again }) => {
    buyInChips(ME, 100);
    ownerElsewhere(10_000);
    sit();
    await pull();
    const [request] = readSlotPlayRequests(M);
    callOff();
    expect(readSlotPlayRequests(M)).toEqual([]);
    expect(hints.join()).not.toContain('No chips were taken'); // this page can't know that
    // What the owner's page wrote before then arrives late: its spin gets
    // the seed it waits for, and ends as any other.
    writeSlotMachineState(M, spinFor(request));
    const reveal = readSlotReveal(M, ME)!;
    expect(reveal).toMatchObject({ requestId: request.requestId, houseCommit: 'c'.repeat(64) });
    expect(await commitSlotSeed(reveal.seed)).toBe(request.playerCommit);
    writeSlotMachineState(M, { ...readSlotMachineState(M)!, phase: 'settled', credited: 0 });
    again();
    signs = [];
    await pull();
    expect(signs).toEqual(['WAIT']);
  });

  it('still plays one called off before the last, when that is the one the owner had taken up', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(10_000);
    const requests: SlotPlayRequest[] = [];
    for (let i = 0; i < 2; i += 1) {
      ownerRenews();
      sit();
      await pull();
      requests.push(readSlotPlayRequests(M)[0]);
      ui!.unmount();
      vi.advanceTimersByTime(20_000);
    }
    writeSlotMachineState(M, spinFor(requests[0]));
    const reveal = readSlotReveal(M, ME)!;
    expect(reveal.requestId).toBe(requests[0].requestId);
    expect(await commitSlotSeed(reveal.seed)).toBe(requests[0].playerCommit);
  });

  it('waits, and pulls nothing new, while this page holds only part of an update', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(10_000);
    sit();
    await pull();
    // Another page renews the lease just after a write this page has yet to
    // get, and this page gets the renewal first: the lease reads as gone.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    const updates: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => updates.push(u));
    other.getMap('elsewhere').set('a', 1);
    other.getMap('casino').set('slot-operator', { ...readSlotOperatorLease()!, expiresAt: Date.now() + 20_000 });
    Y.applyUpdate(doc, updates[1]);
    expect(readSlotOperatorLease()).toBeNull();
    vi.advanceTimersByTime(5_000);
    expect(signs).toEqual(['WAIT']);
    expect(readSlotPlayRequests(M)).toHaveLength(1);
    await pull();
    expect(signs).toEqual(['WAIT', 'RECONNECTING']);
    expect(hints).toEqual([expect.stringContaining('still catching up')]);
    Y.applyUpdate(doc, updates[0]);
    vi.advanceTimersByTime(5_000);
    expect(signs).toEqual(['WAIT', 'RECONNECTING']);
    expect(readSlotPlayRequests(M)).toHaveLength(1);
  });

  it('is not held up by a spin whose end it never saw', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(10_000);
    sit();
    await pull();
    const spin = spinFor(readSlotPlayRequests(M)[0]);
    writeSlotMachineState(M, spin);
    // The settled state came in the same update as the next player's round.
    writeSlotMachineState(M, { ...spin, round: 4, player: 'player-Bob', requestId: 'req-bob', phase: 'settled', credited: 0 });
    signs = [];
    await pull();
    expect(signs).toEqual(['WAIT']);
  });

  it('is told nothing more once they have stood up', async () => {
    buyInChips(ME, 100);
    ownerElsewhere(10_000);
    sit();
    await pull();
    ui!.unmount();
    expect(readSlotPlayRequests(M)).toEqual([]);
    clearSlotOperatorLease();
    vi.advanceTimersByTime(SLOT_REQUEST_TTL_MS);
    expect(signs).toEqual(['WAIT']);
    expect(hints).toEqual([]);
    expect(hasSlotEscrow(M)).toBe(false);
  });
});

describe('a machine nobody runs by itself (a venture room)', () => {
  beforeEach(() => setSoleCroupierPredicate(() => false));

  it('tells its owner to start it', async () => {
    buyInChips(ME, 100);
    sit();
    await pull();
    expect(signs).toEqual(['NOT RUNNING']);
    expect(hints).toEqual(['Nobody is running this machine. Press RUN MANUAL CROUPIER in its ⚙️ settings.']);
  });

  it('tells another owner whose chips it plays with, and how to change that', async () => {
    buyInChips(ME, 100);
    writeSlotFundingConfig(M, { mode: 'owner', ownerId: OWNER });
    sit();
    await pull();
    expect(signs).toEqual(['NOT RUNNING']);
    expect(hints).toEqual([expect.stringContaining('Press SOURCE in its ⚙️ settings to use yours.')]);
  });

  it.each([
    { whose: 'their own', ownerId: ME, button: 'RUN MANUAL CROUPIER' },
    { whose: "another owner's", ownerId: OWNER, button: 'SOURCE' },
  ])('tells an owner that their pull is off once nobody runs a machine playing with $whose chips', async ({ ownerId, button }) => {
    for (const player of [ME, OWNER]) buyInChips(player, 10_000);
    writeSlotFundingConfig(M, { mode: 'owner', ownerId });
    ownerRenews(ownerId); // from another device
    sit();
    await pull();
    expect(signs).toEqual(['WAIT']);
    clearSlotOperatorLease();
    vi.advanceTimersByTime(1_000);
    expect(signs).toEqual(['WAIT', 'NOT RUNNING']);
    expect(hints).toEqual([expect.stringMatching(new RegExp(`^Your pull was called off\\. .*Press ${button} in its`))]);
  });
});

it('a guest at a machine never set up is told its owner has to sit down first', async () => {
  house = false;
  sit();
  await pull();
  expect(signs).toEqual(['HOUSE SETUP']);
  expect(readSlotFundingConfig(M)).toBeNull();
});
