/**
 * 🎡 How long a roulette table's bets stay open, as the module's owner set it
 * (issue #77): the setting in the room's doc (casinoDoc readBetTime), the
 * steps the ⚙ card takes (croupier nextBetTime), and the two timers that go
 * by it: every page's own at a players' table (computedTable windowOf), the
 * robot's at an owner-run one (croupier tickAutoCroupier). Either way a round
 * keeps the time its window started with. The card's presses are in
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
    for (const junk of [0, 9, 46, 1e9, -20, 20.5, NaN, Infinity, '20', true, null, { s: 20 }, [20]]) {
      a.doc.transact(() => casino.set(`cfg:bettime:${TABLE}`, junk));
      expect(a.casino.readBetTime(TABLE), String(junk)).toBeNull();
      expect(a.croupier.betWindowMs(TABLE), String(junk)).toBe(18_000);
    }
    for (const s of [10, 17, 45]) {
      a.casino.writeBetTime(TABLE, s);
      expect(a.croupier.betWindowMs(TABLE)).toBe(s * 1000);
    }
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
      a.casino.writeBetTime(TABLE, after);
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

  it('a window that ran out with every chip taken down starts again with the time as it is by then', async () => {
    const [a] = await openRoom(['A'], T0);
    a.casino.writeBetTime(TABLE, 10);
    a.table.writeComputedSlip(TABLE, [red(10)], T0);
    expect(viewOf(a, T0)!.phaseDeadline).toBe(T0 + 10_000);
    a.table.writeComputedSlip(TABLE, [], clockOf(a, T0 + 5_000));
    a.casino.writeBetTime(TABLE, 25);
    expect(viewOf(a, clockOf(a, T0 + 5_000))!.phaseDeadline).toBe(T0 + 10_000);
    expect(viewOf(a, clockOf(a, T0 + 10_000))!.phaseDeadline).toBeUndefined();
    a.table.writeComputedSlip(TABLE, [red(10)], clockOf(a, T0 + 12_000));
    expect(viewOf(a, clockOf(a, T0 + 12_000))!.phaseDeadline).toBe(T0 + 37_000);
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
      a.casino.writeBetTime(T, after);
      expect(await tick(a, T0 + 3_100, T0 + 60_000, () => stateOf(a).phase === 'closing')).toBe(T0 + before * 1000);
      const open = await tick(a, T0 + before * 1000, T0 + 90_000, () => stateOf(a).round === 2);
      bet(a, 2);
      await tick(a, open + 100, open + 100, () => true);
      expect(stateOf(a)).toMatchObject({ phase: 'betting', round: 2, phaseDeadline: open + 100 + after * 1000 });
    });
  }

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
