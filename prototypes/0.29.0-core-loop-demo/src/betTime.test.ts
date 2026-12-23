/**
 * 🎡 How long a roulette table's bets stay open, as the module's owner set it
 * (issue #77): the setting in the room's doc (casinoDoc readBetTime), the
 * steps the ⚙ card takes (croupier nextBetTime), and the two timers that go
 * by it: every page's own at a players' table (computedTable windowOf), the
 * robot's at an owner-run one (croupier tickAutoCroupier). Either way a round
 * keeps the time it began with, which the setting names (croupier setBetTime)
 * for the pages that come in later. The card's presses are in
 * computedTablePresses.test.ts and casinoTablePresses.test.ts.
 *
 * Each page is its own load of the casino modules with its own Y.Doc
 * (computedPageKit), synced by hand, every clock explicit.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOUSE_IDLE_MS } from './computedSimHouse';
import {
  clockOf, crapsBet, crapsOf, CRAPS_TABLE, keysIn, openCrapsRoom, openRoom, PAGE_TABLE as TABLE, run, standAt, sync,
} from './computedPageKit';
import type { Page } from './computedPageKit';
import { black, red } from './computedTestKit';

vi.stubGlobal('window', { location: { search: '' } });

const T0 = 2_000_000_000;
const STEP = 200;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const viewOf = (p: Page, now?: number) => p.table.readComputedRoulette(TABLE, now);

describe('the setting', () => {
  it('none set is the 18 seconds a table always had; one set is every page\'s once it has it', async () => {
    const [a, b] = await openRoom(['A', 'B'], T0);
    for (const p of [a, b]) {
      expect(p.casino.readBetTime(TABLE)).toBeNull();
      expect(p.croupier.betWindowMs(TABLE)).toBe(18_000);
    }
    a.casino.writeBetTime(TABLE, 30);
    sync(T0, a, b);
    for (const p of [a, b]) {
      expect(p.casino.readBetTime(TABLE)).toBe(30);
      expect(p.croupier.betWindowMs(TABLE)).toBe(30_000);
      expect(p.croupier.betWindowMs('roulette-other')).toBe(18_000);
    }
  });

  it('anything but whole seconds from 10 to 45 reads as none', async () => {
    const [a] = await openRoom(['A'], T0);
    const casino = a.doc.getMap('casino');
    const round = { inc: 'c1', r: 3 };
    for (const junk of [0, 9, 46, 1e9, -20, 20.5, NaN, Infinity, '20', true, null, {}, [20]]) {
      for (const v of [junk, { s: junk }, { s: junk, keep: { ...round, s: junk } }]) {
        a.doc.transact(() => casino.set(`cfg:bettime:${TABLE}`, v));
        expect(a.casino.readBetTime(TABLE, round), JSON.stringify(v)).toBeNull();
        expect(a.croupier.betWindowMs(TABLE), JSON.stringify(v)).toBe(18_000);
      }
      for (const keep of [junk, { ...round, s: junk }, { ...round, r: junk, s: 30 }, { ...round, inc: junk, s: 30 }]) {
        a.doc.transact(() => casino.set(`cfg:bettime:${TABLE}`, { s: 20, keep }));
        expect(a.casino.readBetTime(TABLE, round), JSON.stringify(keep)).toBe(20);
      }
    }
    for (const s of [10, 17, 45]) {
      a.casino.writeBetTime(TABLE, s);
      expect(a.croupier.betWindowMs(TABLE)).toBe(s * 1000);
    }
  });

  it('the round whose bets are open keeps the time it began with, however often the owner sets another', async () => {
    const [a, b] = await openRoom(['A', 'B'], T0);
    const open = { inc: 'c1', r: 3 };
    /** Seconds: the setting, then what three rounds have. */
    const secs = (p: Page): number[] =>
      [undefined, open, { inc: 'c1', r: 4 }, { inc: 'c2', r: 3 }].map((round) => p.croupier.betWindowMs(TABLE, round) / 1000);
    a.croupier.setBetTime(TABLE, 10, open);
    expect(secs(a)).toEqual([10, 18, 10, 10]);
    a.croupier.setBetTime(TABLE, 30, open);
    sync(T0, a, b);
    for (const p of [a, b]) expect(secs(p)).toEqual([30, 18, 30, 30]);
    b.croupier.setBetTime(TABLE, 40, { inc: 'c1', r: 4 });
    expect(secs(b)).toEqual([40, 40, 30, 40]);
    // With no bets open, it is every round's from now on.
    b.croupier.setBetTime(TABLE, 12, null);
    expect(secs(b)).toEqual([12, 12, 12, 12]);
  });

  it('goes with a table taken out of the room, and stays with one that changes hands', async () => {
    const [a] = await openRoom(['A'], T0);
    const at = clockOf(a, T0);
    a.croupier.noteTablesRunning(at);
    a.casino.writeBetTime(TABLE, 30);
    // The players' table back to the owner, then to the players again.
    expect(a.table.switchComputedOff(TABLE, at)).toBe('ok');
    expect(a.casino.isComputedTable(TABLE)).toBe(false);
    expect(a.casino.readBetTime(TABLE)).toBe(30);
    expect(a.table.switchComputedOn(TABLE, 'roulette', at)).toBe('ok');
    expect(a.casino.isComputedTable(TABLE)).toBe(true);
    expect(a.casino.readBetTime(TABLE)).toBe(30);
    a.croupier.closeTable(TABLE, 'local');
    expect(a.casino.readBetTime(TABLE)).toBeNull();
    expect(a.doc.getMap('casino').has(`cfg:bettime:${TABLE}`)).toBe(false);
  });

  it('steps from 10 to 45 seconds and back, past neither end', async () => {
    const [a] = await openRoom(['A'], T0);
    const walk = (longer: boolean): number[] => {
      const out: number[] = [];
      for (let s = a.croupier.nextBetTime(TABLE, longer); s !== null && out.length < 20; s = a.croupier.nextBetTime(TABLE, longer)) {
        a.casino.writeBetTime(TABLE, s);
        out.push(s);
      }
      return out;
    };
    expect(walk(true)).toEqual([20, 25, 30, 35, 40, 45]); // from the 18 of a table with none set
    expect(walk(false)).toEqual([40, 35, 30, 25, 20, 18, 15, 12, 10]);
    expect(walk(true)).toEqual([12, 15, 18, 20, 25, 30, 35, 40, 45]);
    // A time between two steps (another build's) goes to the next one.
    a.casino.writeBetTime(TABLE, 17);
    expect([a.croupier.nextBetTime(TABLE, false), a.croupier.nextBetTime(TABLE, true)]).toEqual([15, 18]);
  });

  it('at its longest closes well before a quiet table is trimmed, by a page or by the house', async () => {
    const [a] = await openRoom(['A'], T0);
    // (A window starts up to a page's show later than the chip that starts
    // it was written, and each player ranked ahead takes a turn first.)
    const most = a.casino.BET_TIME_MAX * 1000 + 6 * a.table.STAGGER_MS;
    expect(most).toBeLessThan(a.table.IDLE_MS);
    expect(most).toBeLessThan(HOUSE_IDLE_MS);
  });
});

/** The round whose bets are open on page `p` at a players' table, as its card names it. */
const openRound = (p: Page, now: number) => {
  const v = viewOf(p, clockOf(p, now))!;
  return { inc: v.inc, r: v.round };
};

describe('at a players\' table', () => {
  it('every page counts the owner\'s time from the first chip, and the bets close then', async () => {
    for (const secs of [10, 45]) {
      const pages = await openRoom(['A', 'B', 'C'], T0);
      const [a, b] = pages;
      a.casino.writeBetTime(TABLE, secs);
      sync(T0, ...pages);
      expect(b.table.writeComputedSlip(TABLE, [black(20)], clockOf(b, T0))).toBe('ok');
      sync(T0, ...pages);
      for (const p of pages) expect(viewOf(p, clockOf(p, T0))).toMatchObject({ phase: 'betting', round: 1, phaseDeadline: T0 + secs * 1000 });
      const closedAt = run(pages, T0 + STEP, T0 + 60_000, { step: STEP, until: () => keysIn(a, 'c', 1).length > 0 });
      expect(closedAt).toBe(T0 + secs * 1000);
    }
  });

  for (const [what, before, after] of [['shorter', 30, 10], ['longer', 10, 30]] as const) {
    it(`a time made ${what} while bets are open is the next round's: this one runs out as it began`, async () => {
      const pages = await openRoom(['A', 'B'], T0);
      const [a, b] = pages;
      a.casino.writeBetTime(TABLE, before);
      sync(T0, ...pages);
      b.table.writeComputedSlip(TABLE, [black(20)], clockOf(b, T0));
      sync(T0, ...pages);
      run(pages, T0 + STEP, T0 + 5_000, { step: STEP });
      a.croupier.setBetTime(TABLE, after, openRound(a, T0 + 5_000));
      sync(T0 + 5_000, ...pages);
      // (Another player's chip doesn't start it anew.)
      a.table.writeComputedSlip(TABLE, [red(10)], clockOf(a, T0 + 5_000));
      sync(T0 + 5_000, ...pages);
      for (const p of pages) expect(viewOf(p, clockOf(p, T0 + 5_000))!.phaseDeadline).toBe(T0 + before * 1000);
      const closedAt = run(pages, T0 + 5_000 + STEP, T0 + 60_000, { step: STEP, until: () => keysIn(a, 'c', 1).length > 0 });
      expect(closedAt).toBe(T0 + before * 1000);
      // The next round, once the result has shown.
      const open = run(pages, closedAt + STEP, closedAt + 40_000, { step: STEP, until: () => pages.every((p) => viewOf(p)?.phase === 'betting') });
      b.table.writeComputedSlip(TABLE, [black(20)], clockOf(b, open));
      sync(open, ...pages);
      for (const p of pages) expect(viewOf(p, clockOf(p, open))).toMatchObject({ phase: 'betting', round: 2, phaseDeadline: open + after * 1000 });
    });
  }

  for (const [what, before, after] of [['shorter', 45, 10], ['longer', 10, 45]] as const) {
    it(`a player who comes in while bets are open, after the time was made ${what}, bets in a round of the time it began with`, async () => {
      const pages = await openRoom(['A', 'B', 'C'], T0);
      const [a, b, c] = pages;
      a.casino.writeBetTime(TABLE, before);
      sync(T0, a, b);
      b.table.writeComputedSlip(TABLE, [black(20)], clockOf(b, T0));
      sync(T0, a, b);
      run([a, b], T0 + STEP, T0 + 5_000, { step: STEP });
      a.croupier.setBetTime(TABLE, after, openRound(a, T0 + 5_000));
      run([a, b], T0 + 5_000 + STEP, T0 + 8_000, { step: STEP });
      sync(T0 + 8_000, ...pages);
      expect(c.table.writeComputedSlip(TABLE, [red(10)], clockOf(c, T0 + 8_000))).toBe('ok');
      sync(T0 + 8_000, ...pages);
      // (Its own count starts as it comes in. The player who was there closes the round, after a turn left to the other.)
      expect(viewOf(c, clockOf(c, T0 + 8_000))!.phaseDeadline).toBe(T0 + 8_000 + before * 1000);
      const closedAt = run(pages, T0 + 8_000 + STEP, T0 + 70_000, { step: STEP, until: () => keysIn(a, 'c', 1).length > 0 });
      expect(closedAt).toBeGreaterThanOrEqual(T0 + before * 1000);
      expect(closedAt).toBeLessThanOrEqual(T0 + before * 1000 + a.table.STAGGER_MS + STEP);
    });
  }

  it('a window that ran out with every chip taken down starts again with the round\'s own time, on a page that comes in then too', async () => {
    const [a, b] = await openRoom(['A', 'B'], T0);
    a.casino.writeBetTime(TABLE, 10);
    a.table.writeComputedSlip(TABLE, [red(10)], T0);
    expect(viewOf(a, T0)!.phaseDeadline).toBe(T0 + 10_000);
    a.table.writeComputedSlip(TABLE, [], clockOf(a, T0 + 5_000));
    a.croupier.setBetTime(TABLE, 25, openRound(a, T0 + 5_000));
    expect(viewOf(a, clockOf(a, T0 + 5_000))!.phaseDeadline).toBe(T0 + 10_000);
    expect(viewOf(a, clockOf(a, T0 + 10_000))!.phaseDeadline).toBeUndefined();
    a.table.writeComputedSlip(TABLE, [red(10)], clockOf(a, T0 + 12_000));
    expect(viewOf(a, clockOf(a, T0 + 12_000))!.phaseDeadline).toBe(T0 + 22_000);
    sync(T0 + 13_000, a, b);
    expect(viewOf(b, clockOf(b, T0 + 13_000))!.phaseDeadline).toBe(T0 + 23_000);
    // Set while no window runs, the new time goes for the round that waits.
    a.table.writeComputedSlip(TABLE, [], clockOf(a, T0 + 15_000));
    expect(viewOf(a, clockOf(a, T0 + 22_000))!.phaseDeadline).toBeUndefined();
    a.croupier.setBetTime(TABLE, 25, null);
    a.table.writeComputedSlip(TABLE, [red(10)], clockOf(a, T0 + 30_000));
    expect(viewOf(a, clockOf(a, T0 + 30_000))).toMatchObject({ round: 1, phaseDeadline: T0 + 55_000 });
  });

  it('is not a craps table\'s: its window stays as it was', async () => {
    const [a] = await openCrapsRoom(['A'], T0);
    standAt(a, 1);
    a.casino.writeBetTime(CRAPS_TABLE, 45);
    expect(crapsBet(a, [{ type: 'pass', amount: 10 }], T0)).toBe('ok');
    expect(crapsOf(a, T0)).toMatchObject({ phase: 'betting', phaseDeadline: T0 + a.croupier.CRAPS_BET_WINDOW_MS });
  });
});

describe('at an owner-run table, its robot driving', () => {
  const T = 'roulette-owners';

  /** The owner's page alone, table T open and plain RNG, Bob with chips. */
  async function ownersTable(): Promise<Page> {
    const [a] = await openRoom(['A'], T0);
    a.croupier.noteTablesRunning(T0);
    a.casino.writeCrapsFairnessPref(T, 'rng');
    a.casino.buyInChips('player-Bob', 100);
    a.croupier.openBetting(T, 1);
    return a;
  }
  const bet = (a: Page, round: number): void => {
    a.casino.writeMyBets(T, 'player-Bob', round, [{ type: 'red', amount: 10 }]);
  };
  const stateOf = (a: Page) => a.casino.readTableState(T)!;
  const roundOf = (a: Page) => ({ inc: a.casino.tableIncOf(T, stateOf(a)), r: stateOf(a).round });
  /** The robot's ticks from `from` until its state passes `until` (or `to`):
   *  the time of that tick. */
  async function tick(a: Page, from: number, to: number, until: () => boolean): Promise<number> {
    for (let t = from; t <= to; t += 100) {
      a.croupier.noteTablesRunning(clockOf(a, t));
      a.croupier.tickAutoCroupier(T);
      for (let i = 0; i < 5; i++) await Promise.resolve();
      if (until()) return t;
    }
    throw new Error(`not by ${to}`);
  }

  it('the robot closes at the owner\'s time', async () => {
    const a = await ownersTable();
    a.casino.writeBetTime(T, 25);
    bet(a, 1);
    await tick(a, T0, T0, () => true);
    expect(stateOf(a).phaseDeadline).toBe(T0 + 25_000);
    expect(await tick(a, T0 + 100, T0 + 60_000, () => stateOf(a).phase === 'closing')).toBe(T0 + 25_000);
  });

  for (const [what, before, after] of [['shorter', 40, 10], ['longer', 10, 40]] as const) {
    it(`a time made ${what} while bets are open is the next round's`, async () => {
      const a = await ownersTable();
      a.casino.writeBetTime(T, before);
      bet(a, 1);
      await tick(a, T0, T0 + 3_000, () => a.croupier.betWindowMs(T) === before * 1000 && Date.now() === T0 + 3_000);
      a.croupier.setBetTime(T, after, roundOf(a));
      expect(await tick(a, T0 + 3_100, T0 + 60_000, () => stateOf(a).phase === 'closing')).toBe(T0 + before * 1000);
      const open = await tick(a, T0 + before * 1000, T0 + 90_000, () => stateOf(a).round === 2);
      bet(a, 2);
      await tick(a, open + 100, open + 100, () => true);
      expect(stateOf(a)).toMatchObject({ phase: 'betting', round: 2, phaseDeadline: open + 100 + after * 1000 });
    });
  }

  it('another page of the owner\'s that takes over leaves a round the time it began with, not a shorter one set since', async () => {
    const [a, b] = await openRoom(['A', 'B'], T0);
    a.croupier.noteTablesRunning(T0);
    a.casino.writeCrapsFairnessPref(T, 'rng');
    a.casino.writeBetTime(T, 40);
    a.casino.buyInChips('player-Bob', 100);
    a.croupier.openBetting(T, 1);
    bet(a, 1);
    a.croupier.tickAutoCroupier(T);
    a.croupier.setBetTime(T, 10, roundOf(a));
    sync(T0 + 5_000, a, b);
    expect(await tick(b, T0 + 12_000, T0 + 60_000, () => stateOf(b).phase === 'closing')).toBe(T0 + 40_000);
    const open = await tick(b, T0 + 40_100, T0 + 90_000, () => stateOf(b).round === 2);
    bet(b, 2);
    await tick(b, open + 100, open + 100, () => true);
    expect(stateOf(b).phaseDeadline).toBe(open + 100 + 10_000);
  });

  it('a page that takes over from one whose clock ran ahead gives the round the owner\'s time on its own', async () => {
    const [a, b] = await openRoom(['A', 'B'], T0);
    const ahead = T0 + 3_600_000;
    a.croupier.noteTablesRunning(ahead);
    a.casino.writeCrapsFairnessPref(T, 'rng');
    a.casino.writeBetTime(T, 30);
    a.casino.buyInChips('player-Bob', 100);
    vi.setSystemTime(ahead);
    a.croupier.openBetting(T, 1);
    bet(a, 1);
    a.croupier.tickAutoCroupier(T);
    expect(stateOf(a).phaseDeadline).toBe(ahead + 30_000);
    sync(T0, a, b);
    b.croupier.noteTablesRunning(clockOf(b, T0));
    b.croupier.tickAutoCroupier(T);
    expect(stateOf(b).phaseDeadline).toBe(T0 + 30_000);
  });
});
