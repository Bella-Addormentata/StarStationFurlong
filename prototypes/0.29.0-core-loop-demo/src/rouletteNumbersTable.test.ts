/**
 * 🖥🎡 The screen of a wheel's last numbers in the roulette table, on every
 * page of a room (casinoTableSession showNumbers over rouletteNumbers.ts and
 * casinoDoc `nums:`): no number before its ball lies still on that page; the
 * same numbers for everybody then, for a guest who comes in late too, after
 * the room has let go of the rounds; at a players' table and at an owner-run
 * one, and across the change from one to the other. And how the room's list
 * is written: once a round, whoever is there.
 *
 * Each page is its own load of the casino modules with its own Y.Doc
 * (computedPageKit), synced by hand, every clock explicit, over a table
 * whose ball rolls as long as the spec says.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  clockOf, deleteIn, frame, loadPage, PAGE_CTX as CTX, PAGE_TABLE as TABLE, putIn, switchOn, sync, trimByHand, updatesOf,
} from './computedPageKit';
import type { Page } from './computedPageKit';
import { black, ComputedKit, red, testIdentity } from './computedTestKit';
import type { RouletteBet } from './games/roulette';
import { NUMBERS_TURN_MS, numbersOf } from './rouletteNumbers';

vi.stubGlobal('window', { location: { search: '' }, addEventListener: () => {}, removeEventListener: () => {} });

const T0 = 2_000_000_000;
const STEP = 200;
const KEY = `nums:${TABLE}`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Visual = import('./casinoTable3d').CasinoTableVisualHandle;

/** A page with its drawn table: the numbers on the screen, newest first, and
 *  the pockets its ball has been sent to. */
interface Seat {
  p: Page;
  h: Visual;
  screen: () => readonly number[];
  spins: number[];
  /** How long its ball rolls (a slow page's longer). */
  rollMs: number;
  /** The table's frame as World draws one. */
  draw: () => void;
  rolling: () => boolean;
}

async function seatOf(name: string, clientID: number, rollMs = 5_000): Promise<Seat> {
  const p = await loadPage(name, clientID);
  const session = await import('./casinoTableSession');
  const { FURNITURE } = await import('./furniture');
  if (!FURNITURE.some((i) => i.id === TABLE)) {
    FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  }
  let screen: readonly number[] = [];
  let stopsAt = -Infinity;
  const spins: number[] = [];
  const seat: Seat = {
    p, h: null as never, screen: () => screen, spins, rollMs,
    draw: () => session.casinoTablesFrame(STEP / 1000, new Map([[TABLE, seat.h]])),
    rolling: () => Date.now() < stopsAt,
  };
  const does: Record<PropertyKey, unknown> = {
    game: 'roulette', halfX: 0.94, halfZ: 0.44,
    wheelSpinning: () => Date.now() < stopsAt,
    wheelSpin: (pocket: number) => { spins.push(pocket); stopsAt = Date.now() + seat.rollMs; },
    reset: () => { stopsAt = -Infinity; },
    setNumbers: (n: readonly number[]) => { screen = [...n]; },
  };
  seat.h = new Proxy(does, { get: (t, key) => (key in t ? t[key] : () => undefined) }) as unknown as Visual;
  clockOf(p, T0);
  p.croupier.noteTablesRunning(T0);
  p.casino.buyInChips(p.pid, 1_000);
  return seat;
}

const pagesOf = (seats: Seat[]): Page[] => seats.map((s) => s.p);
const keptIn = (p: Page): number[] => numbersOf(p.casino.readWheelNumbers(TABLE));
/** What a list has of incarnation `inc` of a table nothing was ever removed of. */
const fellIn = (inc: string, ...n: (readonly [round: number, pocket: number])[]) => ({ inc, nth: 0, n });

/** Count the writes of the list each page makes. */
function countWrites(seats: Seat[]): number[] {
  const n = seats.map(() => 0);
  seats.forEach(({ p }, i) => p.doc.getMap('casino').observe((ev, tr) => {
    if (tr.local && ev.keysChanged.has(KEY)) n[i] += 1;
  }));
  return n;
}

/** The room from `from` until `until` holds (or `to`): in each step every page
 *  runs its duties and draws its table, and the others hear it. `look` after
 *  each page's frame. */
function room(
  seats: Seat[], from: number, to: number, until: () => boolean = () => false,
  look?: (s: Seat, T: number) => void,
): number {
  for (let T = from; T <= to; T += STEP) {
    sync(T, ...pagesOf(seats));
    for (const s of seats) {
      frame(T, s.p);
      s.draw();
      look?.(s, T);
      sync(T, ...pagesOf(seats));
    }
    if (until()) return T;
  }
  return to + STEP;
}

const viewOf = (p: Page) => p.table.readComputedRoulette(TABLE);

/** A round of a players' table: `who` bets, and the room runs until every
 *  ball lies still and the bets are open again. Its number, and the time. */
function playRound(seats: Seat[], T: number, who: Seat, look?: (s: Seat, T: number) => void): { pocket: number; at: number } {
  const had = who.spins.length;
  expect(who.p.table.writeComputedSlip(TABLE, [red(5)] as RouletteBet[], clockOf(who.p, T))).toBe('ok');
  const at = room(seats, T, T + 60_000, () => who.spins.length > had
    && seats.every((s) => !s.rolling() && viewOf(s.p)?.phase === 'betting'), look);
  return { pocket: who.spins.at(-1)!, at };
}

describe('at a players\' table', () => {
  async function seated(...rolls: number[]): Promise<Seat[]> {
    const seats: Seat[] = [];
    for (const [i, ms] of rolls.entries()) seats.push(await seatOf('ABCDE'[i], i + 1, ms));
    switchOn(seats[0].p);
    sync(T0, ...pagesOf(seats));
    return seats;
  }

  /** One page at a table nothing moves but what is written there by hand: it
   *  is drawn and awake, and does no duties. Of two players more, W's close
   *  of round 1 ranks above L's. */
  async function byHand() {
    const [a] = await seated(1_000);
    const [W, L] = [testIdentity('bob', 'player-Bob'), testIdentity('cat', 'player-Cat')]
      .sort((x, y) => (a.p.fold.dutyRank('close', CTX, 1, x.pub) < a.p.fold.dutyRank('close', CTX, 1, y.pub) ? -1 : 1));
    a.p.doc.transact(() => {
      for (const id of [W, L]) a.p.doc.getMap('players').set(id.pid, { keyB64: id.pub, name: id.pid });
    });
    let T = T0;
    const on = (ms: number, look?: () => void): void => {
      for (const until = T + ms; T < until; T += STEP) {
        a.p.croupier.noteTablesRunning(clockOf(a.p, T));
        a.draw();
        look?.();
      }
    };
    const put = (...recs: { key: string; rec: unknown }[]): void => {
      clockOf(a.p, T);
      putIn(a.p, recs.map((r): [string, unknown] => [r.key, r.rec]));
    };
    return { a, kit: new ComputedKit(CTX), W, L, on, put, now: () => T };
  }

  it('each page shows a number once its own ball lies still, never before, and the room\'s list gets it once', async () => {
    const seats = await seated(5_000, 8_600, 5_000);
    const writes = countWrites(seats);
    const fell: number[] = [];
    let T = T0;
    for (let r = 1; r <= 3; r++) {
      const before = [...fell].reverse();
      const seen = seats.map(() => 0);
      const { pocket, at } = playRound(seats, T, seats[r % 3], (s) => {
        const i = seats.indexOf(s);
        const spun = s.spins.length === r;
        // (The other pages' balls may lie still, and the number be in the
        // room's list, while this one's rolls.)
        if (!spun || s.rolling()) expect(s.screen(), `round ${r}, ${s.p.name}`).toEqual(before);
        else {
          expect(s.screen()).toEqual([s.spins[r - 1], ...before]);
          seen[i] += 1;
        }
        if (spun && s.rolling() && keptIn(s.p).length === r) seen[i] += 1000; // ahead of its ball
      });
      fell.push(pocket);
      T = at;
      for (const s of seats) {
        expect(s.spins).toEqual(fell);
        expect(s.screen()).toEqual([...fell].reverse());
        expect(keptIn(s.p)).toEqual([...fell].reverse());
      }
      expect(seen[1]).toBeGreaterThan(1000); // the slow page was behind the list, and kept quiet
      expect(writes.reduce((x, y) => x + y, 0)).toBe(r);
    }
  });

  it('a guest who comes in after the rounds have left the room\'s records sees the numbers all the same, no ball rolling', async () => {
    const seats = await seated(5_000, 5_000);
    const [a, b] = seats;
    let T = T0;
    const fell: number[] = [];
    for (let r = 1; r <= 3; r++) {
      const { pocket, at } = playRound(seats, T, seats[r % 2]);
      fell.unshift(pocket);
      T = at;
    }
    // A quiet minute: the session is trimmed to its checkpoint.
    T = room(seats, T, T + 120_000, () => a.p.casino.computedFoldOf(TABLE)!.base.u === 3);
    expect(a.p.casino.computedFoldOf(TABLE)!.rounds).toEqual([]);
    const c = await seatOf('C', 9);
    sync(T, a.p, b.p, c.p);
    c.draw(); // the first frame
    expect(c.screen()).toEqual(fell);
    const writes = countWrites([a, b, c]);
    T = room([a, b, c], T, T + 10_000, undefined, (s) => expect(s.screen()).toEqual(fell));
    expect(c.spins).toEqual([]);
    expect(writes).toEqual([0, 0, 0]);
    // The next number is everybody's.
    const { pocket } = playRound([a, b, c], T, c);
    for (const s of [a, b, c]) expect(s.screen()).toEqual([pocket, ...fell]);
  });

  for (const listed of [0, 1]) it(`a room played in by builds without the screen, ${listed ? 'its list two rounds behind' : 'no list begun'}, gets it from the first page with one, before its records are trimmed`, async () => {
    const seats = await seated(5_000, 5_000);
    const [a, b] = seats;
    let T = T0;
    const fell: number[] = [];
    // (Older pages: duties, and nothing drawn that writes the list.)
    for (let r = 1; r <= 3; r++) {
      a.p.table.writeComputedSlip(TABLE, [red(5)] as RouletteBet[], clockOf(a.p, T));
      for (const until = T + 60_000; T < until; T += STEP) {
        sync(T, a.p, b.p);
        for (const s of seats) frame(T, s.p);
        if ((a.p.casino.computedFoldOf(TABLE)?.rounds.length ?? 0) === r && viewOf(a.p)?.phase === 'betting') break;
      }
      fell.unshift(a.p.casino.computedFoldOf(TABLE)!.rounds[r - 1].pocket!);
    }
    expect(keptIn(a.p)).toEqual([]);
    const before = fell.slice(3 - listed);
    if (listed) a.p.casino.writeWheelNumbers(TABLE, [fellIn(CTX.inc, [1, fell[2]])]);
    // This build's page looks, and the session is trimmed right then, before its turn to write.
    a.p.croupier.noteTablesRunning(clockOf(a.p, T));
    a.draw();
    expect(a.screen()).toEqual(fell);
    expect(keptIn(a.p)).toEqual(before);
    const BOB = testIdentity('bob', 'player-Bob');
    a.p.doc.transact(() => a.p.doc.getMap('players').set(BOB.pid, { keyB64: BOB.pub, name: 'Bob' }));
    trimByHand(a.p, BOB);
    expect(a.p.casino.computedFoldOf(TABLE)!.base.u).toBe(3);
    room([a], T + STEP, T + STEP + NUMBERS_TURN_MS);
    expect(a.screen()).toEqual(fell);
    expect(keptIn(a.p)).toEqual(fell);
  });

  it('a round decided another way shows its new number once the ball has rolled again, and the list is mended; one undone goes', async () => {
    const { a, kit, W, L, on, put, now } = await byHand();
    const numberNow = (): number => a.p.casino.computedFoldOf(TABLE)!.rounds[0].pocket!;
    const sw = kit.slip(W, 1, [red(10)]);
    const sl = kit.slip(L, 1, [black(10)]);
    put(sw, sl);
    on(19_000);
    put(kit.close(L, 1, kit.sidAfter(null), [sl]), kit.reveal(1, L.pid));
    on(1_000, () => expect(a.screen()).toEqual([]));
    const first = numberNow();
    on(3_000, () => expect(a.screen()).toEqual([first]));
    expect(keptIn(a.p)).toEqual([first]);
    // W's close ranks above it.
    const cw = kit.close(W, 1, kit.sidAfter(null), [sw, sl]);
    put(cw, kit.reveal(1, W.pid));
    const second = numberNow();
    expect(second).not.toBe(first);
    on(1_000, () => expect(a.screen()).toEqual([]));
    on(3_000, () => expect(a.screen()).toEqual([second]));
    expect(a.spins).toEqual([first, second]);
    expect(keptIn(a.p)).toEqual([second]);
    // Both closes gone: the round is open again, and has no number.
    deleteIn(a.p, [cw.key, kit.close(L, 1, kit.sidAfter(null), [sl]).key]);
    on(3_000);
    expect(a.p.casino.computedFoldOf(TABLE)!.rounds).toEqual([]);
    expect(a.screen()).toEqual([]);
    // (It stands in the list until the round has a number again: the list is ahead, for all this page can tell.)
    expect(keptIn(a.p)).toEqual([second]);
    // Nor does it come back with the wheel handed over to the owner.
    expect(a.p.table.switchComputedOff(TABLE, clockOf(a.p, now()))).toBe('ok');
    on(3_000, () => expect(a.screen()).toEqual([]));
    expect(keptIn(a.p)).toEqual([]);
  });

  it('a round that comes out void after all leaves the list, the only one in it too', async () => {
    const { a, kit, W, L, on, put } = await byHand();
    const [sw, sl] = [kit.slip(W, 1, [red(10)]), kit.slip(L, 1, [black(10)])];
    put(sw, sl);
    on(19_000);
    put(kit.close(L, 1, kit.sidAfter(null), [sl]), kit.reveal(1, L.pid));
    on(4_000);
    expect(keptIn(a.p)).toEqual(a.spins);
    expect(a.screen()).toHaveLength(1);
    // W's close ranks above it, and is given up with no reveal.
    const cw = kit.close(W, 1, kit.sidAfter(null), [sw, sl]);
    put(cw, kit.abandon(W, 1, cw.hash));
    on(4_000);
    expect(a.p.casino.computedFoldOf(TABLE)!.rounds.map((r) => r.pocket)).toEqual([null]);
    expect(a.screen()).toEqual([]);
    expect(a.p.casino.readWheelNumbers(TABLE)).toEqual([]);
  });

  it('whatever a changed client writes, the rounds the room has records of show their own numbers; and no page goes on writing over it', async () => {
    const seats = await seated(1_000, 1_000);
    const writes = countWrites(seats);
    const { pocket, at } = playRound(seats, T0, seats[0]);
    let T = room(seats, at, at + 3_000);
    expect(writes[0] + writes[1]).toBe(1);
    const wrong = (pocket + 1) % 37;
    const inc = seats[0].p.casino.computedIncOf(TABLE)!;
    const foe = await seatOf('Foe', 7);
    for (const junk of [[fellIn(inc, [1, wrong])], 'junk', [fellIn(inc, [1, 99])]]) {
      // (It writes its own back whenever the list is another.)
      T = room([...seats, foe], T, T + 15_000, undefined, (s) => {
        if (s === foe) foe.p.doc.getMap('casino').set(KEY, junk);
        else expect(s.screen()).toEqual([pocket]);
      });
    }
    // (Each page puts it right a few times, and lets it be then.)
    for (const n of writes) expect(n).toBeLessThanOrEqual(3);
    // Of the numbers before those rounds the list alone tells, and says what it says until they are off the screen.
    foe.p.doc.getMap('casino').set(KEY, [fellIn('c0', [3, 1], [2, 2], [1, 3])]);
    sync(T, ...pagesOf(seats), foe.p);
    room(seats, T, T + 3_000);
    for (const s of seats) expect(s.screen()).toEqual([pocket, 1, 2, 3]);
  });

  it('keeps what it shows while the room\'s data holds part of an update, and writes nothing then', async () => {
    const [a, b] = await seated(1_000, 1_000);
    const inc = a.p.casino.computedIncOf(TABLE)!;
    const before = fellIn('c00', [1, 7]);
    a.p.casino.writeWheelNumbers(TABLE, [fellIn('c0', [9, 5], [8, 6]), before]);
    let T = room([a, b], T0, T0 + 1_000);
    expect(b.screen()).toEqual([5, 6, 7]);
    // A write elsewhere, then the list rewritten: b hears the second alone, which takes the old list off and can't put the new one up yet.
    const updates = updatesOf(a.p, () => {
      a.p.doc.getMap('elsewhere').set('x', 1);
      a.p.casino.writeWheelNumbers(TABLE, [fellIn('c0', [10, 4], [9, 5], [8, 6]), before]);
    });
    expect(updates).toHaveLength(2);
    clockOf(b.p, T);
    Y.applyUpdate(b.p.doc, updates[1]);
    expect(b.p.casino.readWheelNumbers(TABLE)).toBeNull();
    expect(b.p.casino.casinoWhole(TABLE)).toBe(false);
    const writes = countWrites([b]);
    for (const until = T + 3_000; T < until; T += STEP) {
      b.p.croupier.noteTablesRunning(clockOf(b.p, T));
      b.draw();
      expect(b.screen()).toEqual([5, 6, 7]);
    }
    Y.applyUpdate(b.p.doc, updates[0]);
    b.draw();
    expect(b.screen()).toEqual([4, 5, 6, 7]);
    // A number it owes the list as such a part comes goes in once the rest is there.
    sync(T, a.p, b.p);
    expect(b.p.table.writeComputedSlip(TABLE, [red(5)] as RouletteBet[], clockOf(b.p, T))).toBe('ok');
    T = room([b], T, T + 60_000, () => b.spins.length === 1 && !b.rolling());
    const parts = updatesOf(a.p, () => {
      a.p.doc.getMap('elsewhere').set('x', 2);
      a.p.doc.getMap('elsewhere').set('y', 2);
    });
    Y.applyUpdate(b.p.doc, parts[1]);
    T = room([b], T, T + 3_000, undefined, () => expect(b.screen()).toEqual([b.spins[0], 4, 5, 6, 7]));
    expect(writes).toEqual([0]);
    Y.applyUpdate(b.p.doc, parts[0]);
    room([b], T, T + 1_000);
    expect(writes).toEqual([1]);
    expect(b.p.casino.readWheelNumbers(TABLE)).toEqual([fellIn(inc, [1, b.spins[0]]), fellIn('c0', [10, 4], [9, 5], [8, 6]), before]);
  });

  it('a number is known though its round is trimmed away while the ball rolls, whatever the list says of it', async () => {
    const [a] = await seated(5_000);
    const BOB = testIdentity('bob', 'player-Bob');
    a.p.doc.transact(() => a.p.doc.getMap('players').set(BOB.pid, { keyB64: BOB.pub, name: 'Bob' }));
    expect(a.p.table.writeComputedSlip(TABLE, [red(5)] as RouletteBet[], clockOf(a.p, T0))).toBe('ok');
    let T = room([a], T0, T0 + 60_000, () => a.rolling());
    trimByHand(a.p, BOB);
    expect(a.p.casino.computedFoldOf(TABLE)).toMatchObject({ base: { u: 1 }, rounds: [] });
    T = room([a], T, T + 60_000, () => {
      expect(a.screen()).toEqual(a.rolling() ? [] : a.spins);
      return keptIn(a.p).length === 1;
    });
    const inc = a.p.casino.computedIncOf(TABLE)!;
    a.p.casino.writeWheelNumbers(TABLE, [fellIn(inc, [1, (a.spins[0] + 1) % 37])]);
    room([a], T, T + 1_000);
    expect(a.screen()).toEqual(a.spins);
  });

  it('bets that come in all the while don\'t put off a page\'s turn', async () => {
    const [a] = await seated(1_000);
    expect(a.p.table.writeComputedSlip(TABLE, [red(5)] as RouletteBet[], clockOf(a.p, T0))).toBe('ok');
    const until = room([a], T0, T0 + 60_000, () => a.spins.length === 1 && !a.rolling());
    expect(keptIn(a.p)).toEqual([]);
    const kit = new ComputedKit(CTX);
    const BOB = testIdentity('bob', 'player-Bob');
    a.p.doc.transact(() => a.p.doc.getMap('players').set(BOB.pid, { keyB64: BOB.pub, name: 'Bob' }));
    let v = 0;
    room([a], until + STEP, until + NUMBERS_TURN_MS, undefined, () => {
      const was = a.p.casino.computedFoldOf(TABLE);
      const slip = kit.slip(BOB, 2, [black(++v)], { v });
      putIn(a.p, [[slip.key, slip.rec]]);
      expect(a.p.casino.computedFoldOf(TABLE)).not.toBe(was);
    });
    expect(keptIn(a.p)).toEqual(a.spins);
  });

  it('a page still checking the rounds\' signatures as it comes in shows the list, not what it has checked so far', async () => {
    const seats = await seated(1_000);
    let T = T0;
    for (let r = 1; r <= 2; r++) T = playRound(seats, T, seats[0]).at;
    const fell = [...seats[0].spins].reverse();
    T = room(seats, T, T + 2_000);
    const b = await seatOf('B', 2);
    b.p.casino.setComputedVerifyForTests({ now: () => 0, budgetMs: 0 });
    clockOf(b.p, T);
    Y.applyUpdate(b.p.doc, Y.encodeStateAsUpdate(seats[0].p.doc));
    b.draw();
    expect(b.p.casino.computedSettled(TABLE)).toBe(false);
    expect(b.screen()).toEqual(fell);
    // …as does one that has heard the game's name so far, and nothing of it.
    const c = await seatOf('C', 3);
    c.p.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: 'c' + '7'.repeat(24) });
    c.p.casino.writeWheelNumbers(TABLE, [fellIn('c0', [4, 9])]);
    c.draw();
    expect(viewOf(c.p)).toBeNull();
    expect(c.screen()).toEqual([9]);
  });

  it('a page that slept through its turn adds the number once it is awake again, not as it opens its eyes', async () => {
    const [a] = await seated(1_000);
    expect(a.p.table.writeComputedSlip(TABLE, [red(5)] as RouletteBet[], clockOf(a.p, T0))).toBe('ok');
    let T = room([a], T0, T0 + 60_000, () => a.spins.length === 1 && !a.rolling());
    expect(a.screen()).toEqual(a.spins);
    expect(keptIn(a.p)).toEqual([]);
    T += 600_000;
    a.p.croupier.noteTablesRunning(clockOf(a.p, T));
    a.draw();
    expect(a.p.croupier.tablesAwake()).toBe(false);
    expect(a.screen()).toEqual(a.spins);
    expect(keptIn(a.p)).toEqual([]);
    room([a], T, T + 20_000);
    expect(keptIn(a.p)).toEqual(a.spins);
  });
});

describe('at an owner-run table', () => {
  /** The owner's page first (its robot runs the table), the round open. */
  async function seated(...rolls: number[]): Promise<Seat[]> {
    const seats: Seat[] = [];
    for (const [i, ms] of rolls.entries()) seats.push(await seatOf('ABCDE'[i], i + 1, ms));
    seats[0].p.casino.writeCrapsFairnessPref(TABLE, 'rng');
    seats[0].p.croupier.openBetting(TABLE, 1);
    sync(T0, ...pagesOf(seats));
    return seats;
  }
  const stateOf = (p: Page) => p.casino.readTableState(TABLE);

  /** The robot and everybody's table from `from` until `until` holds: the time. */
  async function robot(seats: Seat[], from: number, until: () => boolean, look?: (s: Seat) => void): Promise<number> {
    for (let T = from; T <= from + 90_000; T += STEP) {
      for (const s of seats) {
        s.p.croupier.noteTablesRunning(clockOf(s.p, T));
        if (s === seats[0]) {
          s.p.croupier.tickAutoCroupier(TABLE);
          for (let i = 0; i < 5; i++) await Promise.resolve();
        }
        s.draw();
        look?.(s);
        sync(T, ...pagesOf(seats));
      }
      if (until()) return T;
    }
    throw new Error('the robot stands still');
  }
  /** A round with `who`'s chips on it, until the next is open and every ball lies still. */
  async function play(seats: Seat[], T: number, who: Seat, look?: (s: Seat) => void): Promise<number> {
    const r = stateOf(who.p)!.round;
    clockOf(who.p, T);
    who.p.casino.writeMyBets(TABLE, who.p.pid, r, [{ type: 'red', amount: 5 }]);
    sync(T, ...pagesOf(seats));
    return robot(seats, T, () => stateOf(who.p)!.round === r + 1 && seats.every((s) => !s.rolling()), look);
  }

  it('the same: no number before the ball lies still, once in the list, and there for a guest who comes in late', async () => {
    const seats = await seated(5_000, 12_000); // the guest's page is slow: the next round is open before its ball lies still
    const [a, b] = seats;
    const writes = countWrites(seats);
    const fell: number[] = [];
    let T = T0;
    let behind = 0;
    for (let r = 1; r <= 3; r++) {
      const before = [...fell].reverse();
      T = await play(seats, T, seats[r % 2], (s) => {
        const spun = s.spins.length === r;
        expect(s.screen(), `round ${r}, ${s.p.name}`).toEqual(spun && !s.rolling() ? [s.spins[r - 1], ...before] : before);
        if (s === b && s.rolling() && stateOf(b.p)!.round === r + 1) behind += 1;
      });
      expect(b.spins).toEqual(a.spins);
      fell.push(a.spins[r - 1]);
      expect(keptIn(b.p)).toEqual([...fell].reverse());
      expect(writes[0] + writes[1]).toBe(r);
    }
    expect(behind).toBeGreaterThan(0);
    const c = await seatOf('C', 9);
    sync(T, a.p, b.p, c.p);
    c.draw();
    expect(c.screen()).toEqual([...fell].reverse());
    expect(c.spins).toEqual([]);
  });

  it('the last number is there for a guest who comes in after it though nobody put it in the list', async () => {
    const [a] = await seated(1_000);
    // (An older build's page: its robot runs the table, and it draws no screen.)
    const draw = a.draw;
    a.draw = () => {};
    clockOf(a.p, T0);
    a.p.casino.writeMyBets(TABLE, a.p.pid, 1, [{ type: 'red', amount: 5 }]);
    const T = await robot([a], T0, () => stateOf(a.p)!.round === 2);
    a.draw = draw;
    expect(a.p.casino.readWheelNumbers(TABLE)).toBeNull();
    const b = await seatOf('B', 2);
    sync(T, a.p, b.p);
    b.draw();
    const pocket = (a.p.casino.readTableBook(TABLE, a.p.casino.tableIncOf(TABLE, stateOf(a.p)!))!.st as { result: number }).result;
    expect(b.screen()).toEqual([pocket]);
    await robot([a, b], T, () => keptIn(a.p).length === 1);
    expect(keptIn(b.p)).toEqual([pocket]);
  });

  it('a result with no book behind it (an earlier build settled it) shows too', async () => {
    const [a] = await seated(1_000);
    a.draw();
    a.p.casino.writeTableState(TABLE, { ...stateOf(a.p)!, phase: 'settled', result: 29, resultAt: T0, payouts: {} });
    expect(a.p.casino.readTableBook(TABLE, a.p.casino.tableIncOf(TABLE, stateOf(a.p)!))).toBeNull();
    a.p.croupier.noteTablesRunning(clockOf(a.p, T0 + STEP));
    a.draw();
    expect([a.spins, a.screen()]).toEqual([[29], []]);
    clockOf(a.p, T0 + 2_000);
    a.draw();
    expect(a.screen()).toEqual([29]);
  });

  for (const [when, rollMs] of [['as its ball comes to rest', 1_000], ['while its ball rolls', 5_000]] as const) {
    it(`a wheel that changes hands ${when} keeps that number too, back and forth`, async () => {
      const seats = await seated(rollMs, rollMs);
      const [a, b] = seats;
      let T = await play(seats, T0, b);
      T = await robot(seats, T, () => keptIn(b.p).length === 1);
      const [first] = a.spins;
      // Handed over before anybody has put the second number in the list.
      const due = (): boolean => a.spins.length === 2 && b.spins.length === 2 && (rollMs > 1_000 || seats.every((s) => s.screen().length === 2));
      clockOf(b.p, T);
      b.p.casino.writeMyBets(TABLE, b.p.pid, 2, [{ type: 'red', amount: 5 }]);
      T = await robot(seats, T, due);
      const second = a.spins[1];
      expect(keptIn(a.p)).toEqual([first]);
      expect(seats.map((s) => s.rolling())).toEqual(rollMs > 1_000 ? [true, true] : [false, false]);
      expect(a.p.table.switchComputedOn(TABLE, 'roulette', clockOf(a.p, T))).toBe('ok');
      sync(T, a.p, b.p);
      T = room(seats, T, T + 3_000, undefined, (s) => expect(s.screen()).toEqual([second, first]));
      expect(keptIn(b.p)).toEqual([second, first]);
      // And back to the owner.
      const had = a.spins.length;
      expect(b.p.table.writeComputedSlip(TABLE, [red(5)] as RouletteBet[], clockOf(b.p, T))).toBe('ok');
      T = room(seats, T, T + 60_000, () => seats.every((s) => s.spins.length > had && (rollMs > 1_000 || s.screen().length === 3)));
      const third = a.spins.at(-1)!;
      expect(keptIn(a.p)).toEqual([second, first]);
      expect(a.p.table.switchComputedOff(TABLE, clockOf(a.p, T))).toBe('ok');
      sync(T, a.p, b.p);
      const drawn = (ms: number): void => {
        for (const until = T + ms; T < until; T += STEP) {
          for (const s of seats) {
            s.p.croupier.noteTablesRunning(clockOf(s.p, T));
            s.draw();
            expect(s.screen()).toEqual([third, second, first]);
            sync(T, a.p, b.p);
          }
        }
      };
      // Its robot may open the next game before anybody has put the third number in the list, or take its time.
      const soon = rollMs > 1_000;
      drawn(soon ? STEP : 3_000);
      expect(stateOf(a.p)).toBeNull();
      if (soon) {
        expect(keptIn(a.p)).toEqual([second, first]);
        a.p.croupier.openBetting(TABLE, 1);
        sync(T, a.p, b.p);
        drawn(3_000);
      }
      const c = await seatOf('C', 9);
      sync(T, a.p, b.p, c.p);
      c.draw();
      expect(c.screen()).toEqual([third, second, first]);
    });
  }

  it('a full screen stays full while a ball rolls, though the list has that number already and has let go of the oldest', async () => {
    const seats = await seated(1_000, 5_000); // (the guest's page is slower)
    const [a, b] = seats;
    const before = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
    clockOf(a.p, T0);
    a.p.casino.writeWheelNumbers(TABLE, [fellIn('c0', ...before.map((pocket, i) => [before.length - i, pocket] as const))]);
    sync(T0, a.p, b.p);
    let ahead = 0;
    await play(seats, T0, b, (s) => {
      const fell = s.spins.length > 0 && !s.rolling();
      expect(s.screen()).toEqual(fell ? [s.spins[0], ...before.slice(0, -1)] : before);
      if (s.rolling() && keptIn(s.p)[0] === s.spins[0]) ahead += 1;
    });
    expect(ahead).toBeGreaterThan(0);
    for (const s of seats) expect(keptIn(s.p)).toEqual([a.spins[0], ...before.slice(0, -1)]);
  });

  it('a list written by a page that had yet to hear of the newest number takes it away for a moment only', async () => {
    const seats = await seated(1_000, 1_000);
    const [a, b] = seats;
    const settle = (result: number): void => a.p.casino.writeSettledState(TABLE, { ...stateOf(a.p)!, phase: 'settled', result, resultAt: Date.now(), payouts: {} });
    const drawn = (s: Seat, from: number, ms = 4_000): void => {
      for (let T = from; T < from + ms; T += STEP) {
        s.p.croupier.noteTablesRunning(clockOf(s.p, T));
        s.draw();
      }
    };
    settle(5);
    sync(T0, a.p, b.p);
    // Both put the first number in the list, neither knowing it of the other; and one more falls before the guest's word,
    // the one that counts (Yjs), is there: its last, for the guest has left.
    drawn(b, T0);
    drawn(a, T0);
    expect([keptIn(a.p), keptIn(b.p)]).toEqual([[5], [5]]);
    a.p.croupier.openBetting(TABLE, 2);
    settle(17);
    drawn(a, T0 + 4_000);
    expect(keptIn(a.p)).toEqual([17, 5]);
    Y.applyUpdate(a.p.doc, Y.encodeStateAsUpdate(b.p.doc));
    expect(keptIn(a.p)).toEqual([5]);
    // (Not at once: others of its last words may be on their way.)
    drawn(a, T0 + 8_000);
    expect([keptIn(a.p), a.screen()]).toEqual([[5], [17, 5]]);
    drawn(a, T0 + 12_000);
    expect([keptIn(a.p), a.screen()]).toEqual([[17, 5], [17, 5]]);
  });

  it('every page comes to the same numbers, each once and in their order, however late and in whatever order it hears of the others', async () => {
    const seats = await seated(1_000, 3_000, 6_000);
    const [a] = seats;
    let seed = 5;
    const random = (upTo: number): number => (seed = (seed * 48_271) % 2_147_483_647) % upTo;
    let T = T0;
    // What a page writes comes to each of the others in the order it was written: soon, or up to 12 seconds later, another
    // way with every game.
    const post = seats.flatMap(({ p: from }) => seats.filter((s) => s.p !== from).map(({ p: to }) => {
      const way = { to, late: 0, on: [] as { at: number; u: Uint8Array }[] };
      from.doc.on('update', (u: Uint8Array, _origin: unknown, _doc: unknown, tr: Y.Transaction) => {
        if (tr.local) way.on.push({ at: Math.max(way.on.at(-1)?.at ?? 0, T + random(way.late)), u });
      });
      return way;
    }));
    // (No pocket falls again before all the others have.)
    const fell: number[] = [];
    const full = new Set<Seat>();
    const pass = (ms: number): void => {
      for (const until = T + ms; T < until; T += STEP) {
        for (const s of seats) {
          s.p.croupier.noteTablesRunning(clockOf(s.p, T));
          for (const { to, on } of post) while (to === s.p && on.length > 0 && on[0].at <= T) Y.applyUpdate(to.doc, on.shift()!.u);
          s.draw();
          const order = s.screen().map((n) => fell.lastIndexOf(n));
          expect(order.every((at, i) => at >= 0 && (i === 0 || at < order[i - 1])), `${s.p.name} shows ${s.screen()} of ${fell}`).toBe(true);
          if (order.length === 12) full.add(s);
          expect(order).toHaveLength(full.has(s) ? 12 : order.length);
          const result = stateOf(s.p)?.result ?? -1;
          if (s.rolling() && s.spins.at(-1) === result) expect(s.screen()).not.toContain(result);
        }
      }
      clockOf(a.p, T);
    };
    // (The owner's page does nothing while it has part of an update.)
    const open = (r: number): void => {
      while (stateOf(a.p)?.phase !== 'betting') {
        a.p.croupier.openBetting(TABLE, r);
        pass(STEP);
      }
    };
    for (let game = 1; game <= 12; game++) {
      for (const way of post) way.late = random(3) ? 600 : 12_000;
      for (let r = 1, rounds = random(5); r <= rounds; r++) {
        if (r > 1) open(r);
        pass(random(4_000));
        fell.push((fell.length * 7) % 37);
        a.p.casino.writeSettledState(TABLE, { ...stateOf(a.p)!, phase: 'settled', result: fell.at(-1)!, resultAt: T, payouts: {} });
        pass(STEP + random(8_000));
      }
      // To the players and back.
      while (a.p.table.switchComputedOn(TABLE, 'roulette', clockOf(a.p, T)) !== 'ok') pass(STEP);
      pass(random(3_000));
      while (a.p.table.switchComputedOff(TABLE, clockOf(a.p, T)) !== 'ok') pass(STEP);
      pass(random(3_000));
      open(1);
      if (game % 3 > 0) continue;
      pass(60_000);
      const last = fell.slice(-12).reverse();
      for (const s of seats) expect([s.screen(), keptIn(s.p)], `${s.p.name}, game ${game}`).toEqual([last, last]);
    }
  });

  it('goes on across RUN WITHOUT THE OWNER and BACK TO THE OWNER, and goes with a table taken out of the room', async () => {
    const seats = await seated(1_000, 1_000);
    const [a, b] = seats;
    let T = await play(seats, T0, b);
    T = await play(seats, T, b);
    const owners = [...a.spins].reverse();
    for (const s of seats) expect(s.screen()).toEqual(owners);
    // (By how many of the table's have ended, one more with each change, the pages know which game came later.)
    const endings = (): number[] => seats.map((s) => s.p.casino.tableEndings(TABLE));
    a.p.doc.getMap('casino').set('gone:another-table:c0', 1);
    expect(endings()).toEqual([0, 0]);
    expect(a.p.table.switchComputedOn(TABLE, 'roulette', clockOf(a.p, T))).toBe('ok');
    sync(T, a.p, b.p);
    expect(endings()).toEqual([2, 2]); // (the first marks the table too)
    T = room(seats, T, T + 2_000, undefined, (s) => expect(s.screen()).toEqual(owners));
    const { pocket, at } = playRound(seats, T, b);
    for (const s of seats) expect(s.screen()).toEqual([pocket, ...owners]);
    expect(keptIn(b.p)).toEqual([pocket, ...owners]);
    T = at + 1_000;
    a.p.croupier.noteTablesRunning(clockOf(a.p, T));
    expect(a.p.table.switchComputedOff(TABLE, T)).toBe('ok');
    expect(endings()).toEqual([3, 2]); // (the guest has yet to hear)
    expect(stateOf(a.p)).toBeNull(); // (no game up)
    a.draw();
    expect(a.screen()).toEqual([pocket, ...owners]);
    a.p.croupier.openBetting(TABLE, 1);
    sync(T, a.p, b.p);
    T = await play(seats, T, b, (s) => expect(s.screen().slice(-3)).toEqual([pocket, ...owners]));
    for (const s of seats) {
      expect(s.screen()).toEqual([s.spins.at(-1), pocket, ...owners]);
      expect(keptIn(s.p)).toEqual(s.screen());
    }
    clockOf(a.p, T);
    a.p.croupier.closeTable(TABLE, 'local');
    expect(a.p.doc.getMap('casino').has(KEY)).toBe(false);
    sync(T, a.p, b.p);
    b.draw();
    expect(b.screen()).toEqual([]);
  });
});
