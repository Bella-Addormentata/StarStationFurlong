/**
 * 🧮🎡 Presses at a computed roulette table (casinoTableSession over
 * computedTable): a felt goes down, comes back and comes down as signed
 * slips; nothing to SPIN or open; the house's switch row (with the dev
 * flag, never at craps) and its confirm step; the status lines and notices
 * only a computed table has; the plaque; and the wheel, spun once per
 * result.
 *
 * The UI needs a DOM: this file stubs just enough of one (as
 * casinoTablePresses.test.ts does) to mount the focused table, press its
 * keys and its card's buttons. Each page is its own load of the casino
 * modules (computedPageKit), the table's UI loaded with it; the other
 * players are test identities (computedTestKit) whose records a spec
 * writes by hand, so nothing moves a round but what the spec writes and
 * the page's own duties when a spec runs them.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { seedTable } from './computedFold';
import type { FoldCtx, SlipRec } from './computedFold';
import { beatKey, delegationKey, HOUSE_HEARD_MS, houseSign, roomSignBytes } from './computedHouse';
import {
  clockOf, CRAPS_INC, CRAPS_TABLE, deleteIn, keysIn, loadPage, PAGE_CTX as CTX, PAGE_TABLE as TABLE, putIn, switchOn, trimByHand,
} from './computedPageKit';
import type { Page } from './computedPageKit';
import { FAIR_ONLY_RV, faironlyInc, NO_CLOSE, sealCk, sealFin } from './computedFairOnly';
import { delegation, hex, house as FO_HOUSE, NAME as FO_NAME, owner as FO_OWNER, rootOf, trimOf } from './computedFairOnlyKit';
import { nextSid3 } from './computedFold';
import { beatOf, crapsBet, PAGE_ROOM, rigRoll, run, standAt } from './computedPageKit';
import { black, ComputedKit, red, straight, testHouse, testIdentity } from './computedTestKit';
import type { Built, TestIdentity } from './computedTestKit';

// ── A minimal DOM ────────────────────────────────────────────────────────────

class FakeEl {
  id = '';
  tabIndex = -1;
  textContent = '';
  innerHTML = '';
  parentElement: FakeEl | null = null;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  children: FakeEl[] = [];
  listeners = new Map<string, ((e: unknown) => void)[]>();
  private sub = new Map<string, FakeEl>();
  setAttribute(): void {}
  addEventListener(type: string, fn: (e: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(): void {}
  appendChild(child: FakeEl): FakeEl {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove(): void {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = null;
  }
  focus(): void {}
  hasPointerCapture(): boolean { return false; }
  contains(): boolean { return false; }
  closest(): FakeEl | null { return null; }
  querySelector(sel: string): FakeEl {
    let el = this.sub.get(sel);
    if (!el) {
      el = new FakeEl();
      this.sub.set(sel, el);
    }
    return el;
  }
  querySelectorAll(): FakeEl[] { return []; }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: 100, height: 100 };
  }
  fire(type: string, e: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }
}

vi.stubGlobal('document', {
  createElement: () => new FakeEl(),
  activeElement: null,
  addEventListener: () => {},
  removeEventListener: () => {},
});
vi.stubGlobal('window', {
  location: { search: '' },
  innerWidth: 1000,
  addEventListener: () => {},
  removeEventListener: () => {},
  innerHeight: 800,
  // Through to the (faked) timers at call time.
  setInterval: (fn: () => void, ms: number) => globalThis.setInterval(fn, ms),
  clearInterval: (id: number) => globalThis.clearInterval(id),
  setTimeout: (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id: number) => globalThis.clearTimeout(id),
});

// ── Pages with a table UI ────────────────────────────────────────────────────

type CasinoTableVisualHandle = import('./casinoTable3d').CasinoTableVisualHandle;

interface UIPage extends Page {
  session: typeof import('./casinoTableSession');
  furniture: typeof import('./furniture');
  focus: typeof import('./deviceFocus');
}

/** Page `name` with the table UI loaded over its own modules. */
async function loadUIPage(name: string, clientID: number): Promise<UIPage> {
  const p = await loadPage(name, clientID);
  const session = await import('./casinoTableSession');
  const furniture = await import('./furniture');
  const focus = await import('./deviceFocus');
  // Keyboard play aims with the focused view's camera: any will do here (the
  // fake table puts no box on screen, so the first box is the one chosen).
  vi.spyOn(focus.deviceFocus, 'getCamera').mockReturnValue({} as never);
  return { ...p, session, furniture, focus };
}

/** A table handle that remembers its felt chips, the spins it was asked
 *  for and what its plaque was last set to (Fair or not), and is never
 *  mid-spin. */
function fakeTable(): { h: CasinoTableVisualHandle; chips: () => readonly unknown[]; spins: [number, number][]; fair: () => boolean | null } {
  let last: readonly unknown[] = [];
  let fair: boolean | null = null;
  const spins: [number, number][] = [];
  const h = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (_t, key) => {
      if (key === 'game') return 'roulette';
      if (key === 'halfX') return 0.94;
      if (key === 'halfZ') return 0.44;
      if (key === 'diceState') return () => 'rest';
      if (key === 'wheelSpinning') return () => false;
      if (key === 'wheelSpin') return (pocket: number, seed: number) => { spins.push([pocket, seed]); };
      if (key === 'setFeltChips') return (s: readonly unknown[]) => { last = s; };
      if (key === 'setFairBadge') return (f: boolean) => { fair = f; };
      if (key === 'toScreen') return () => null;
      return () => undefined;
    },
  }) as unknown as CasinoTableVisualHandle;
  return { h, chips: () => last, spins, fair: () => fair };
}

interface AtTable {
  host: FakeEl;
  /** A key at the table. */
  key: (k: string) => void;
  /** The last notice (the screen reader's live line, zero-width space off). */
  said: () => string;
  /** The on-screen notice showing (the last said, for 2.6 s). */
  flash: () => string;
  /** The status line. */
  status: () => string;
  /** The plaque line. */
  plaque: () => string;
  /** The ⚙ card's markup (opened if it isn't). */
  card: () => string;
  /** A press on the open card. */
  press: (act: string) => void;
  /** Pick up one chip (keys 1–6: 1, 5, 25, …) and bet the hand on the
   *  focused box (the first). The hand stays loaded: Enter bets it again. */
  bet: (keyNo?: string) => void;
  /** The frame World runs. */
  update: () => void;
  unmount: () => void;
}

/** Mount the focused table on page p as a player at stand 0. */
function atTable(p: UIPage, opts: { game?: 'roulette' | 'craps'; house?: boolean; t?: string } = {}): AtTable {
  const game = opts.game ?? 'roulette';
  const { h } = fakeTable();
  const ui = p.session.createCasinoTableUI({
    itemId: opts.t ?? TABLE, game, isHouse: () => opts.house ?? false, stand: 0, visual: h,
  });
  const host = new FakeEl();
  ui.mount(host as unknown as HTMLElement);
  const capture = host.children[0];
  const bar = host.children[1];
  const key = (k: string): void => capture.fire('keydown', { key: k, preventDefault() {}, stopPropagation() {} });
  const cardEl = (): FakeEl | undefined => host.children.find((c) => c !== capture && c !== bar);
  const open = (): FakeEl => {
    if (!cardEl()) key('s');
    return cardEl()!;
  };
  key('ArrowLeft'); // a box chosen
  return {
    host,
    key,
    said: () => bar.querySelector('[data-live]').textContent.replace(/\u200b/g, ''),
    flash: () => bar.querySelector('[data-flash]').textContent,
    status: () => bar.querySelector('[data-status]').textContent,
    plaque: () => bar.querySelector('[data-fair]').textContent,
    card: () => open().innerHTML,
    press: (act: string) => open().fire('click', {
      target: { closest: () => ({ dataset: { act } }) }, preventDefault() {}, stopPropagation() {},
    }),
    bet: (keyNo = '1') => {
      key(keyNo);
      key('Enter');
    },
    update: () => ui.update(1 / 60),
    unmount: () => ui.unmount(),
  };
}

const T0 = 2_000_000_000;
const kit = new ComputedKit(CTX);
const BOB = testIdentity('bob', 'player-Bob');
const CAT = testIdentity('cat', 'player-Cat');

/** Test identities as players of the room: each pinned on page p. */
function pinOn(p: Page, ...ids: TestIdentity[]): void {
  p.doc.transact(() => {
    for (const id of ids) p.doc.getMap('players').set(id.pid, { keyB64: id.pub, name: id.pid });
  });
}

/** Page p at the spec's time T, its tables running (no duties: nothing
 *  moves a round but what the spec writes). */
function at(p: Page, T: number): number {
  const now = clockOf(p, T);
  p.croupier.noteTablesRunning(now);
  return now;
}

let a: UIPage;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(T0);
  a = await loadUIPage('A', 1);
  a.casino.buyInChips(a.pid, 1_000);
  pinOn(a, BOB, CAT);
  at(a, T0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});


const LAPSE = 6_000;
const STEP = 200;
const FRIENDLY_RED = '#F28B87';
const RECONNECTING = 'RECONNECTING — PRESS AGAIN IN A MOMENT';
const NO_HAND_SPIN = "NOBODY SPINS THIS TABLE BY HAND — IT SPINS ONCE THE BETTORS' SEEDS ARE IN";

const myFelt = (p: Page, round = 1) => p.table.readMyComputedBets(TABLE, p.pid, round);
const foldOf = (p: Page) => p.casino.computedFoldOf(TABLE)!;
const sesOf = (p: Page) => p.casino.computedSessionForWrite(TABLE)!;
/** My written slips of round r, newest last. */
const mySlips = (p: Page, r = 1): SlipRec[] => keysIn(p, 's', r).filter((k) => k.startsWith(`s:${r}:${p.pid}:`))
  .map((k) => sesOf(p).get(k) as SlipRec).sort((x, y) => x.v - y.v);
/** My newest written slip of round r, as Built (for a close to freeze). */
function myNewest(p: Page, r = 1): Built<SlipRec> {
  const key = keysIn(p, 's', r).filter((k) => k.startsWith(`s:${r}:${p.pid}:`))
    .sort((x, y) => (sesOf(p).get(y) as SlipRec).v - (sesOf(p).get(x) as SlipRec).v)[0];
  return { key, hash: key.slice(key.lastIndexOf(':') + 1), rec: sesOf(p).get(key) as SlipRec };
}
/** The seed behind my slip `s` (my page's seed store). */
const mySeed = (p: Page, s: SlipRec): string =>
  p.fair.seedFor(s.c, { room: CTX.room, table: seedTable(CTX), round: s.r, party: p.pid, house: '' })!;
/** Frames of page p (its tables marked running, no duties) every STEP ms
 *  from `from` to `to`, the focused table's frame each time. */
function wait(p: Page, from: number, to: number, t?: AtTable): void {
  for (let T = from; T <= to; T += STEP) {
    at(p, T);
    t?.update();
  }
}
/** Records written into the live session at T. */
function put(p: Page, T: number, ...recs: Built<unknown>[]): void {
  at(p, T);
  putIn(p, recs.map((r): [string, unknown] => [r.key, r.rec]));
}

/** Another page's two writes elsewhere, the second given to p's doc first:
 *  the doc holds part of an update. Returns the rest. */
function partOfAnUpdate(p: Page): Uint8Array {
  const other = new Y.Doc();
  const updates: Uint8Array[] = [];
  other.on('update', (u: Uint8Array) => updates.push(u));
  other.getMap('elsewhere').set('a', 1);
  other.getMap('elsewhere').set('b', 2);
  Y.applyUpdate(p.doc, updates[1]);
  return updates[0];
}

const SID = kit.sidAfter(null);
/** Bob's felt down at T0 + 500, then his close of round 1 at T0 + 19 s
 *  freezing his felt and `others` (the page's frames running to it). */
function bobCloses(p: Page, others: Built<SlipRec>[], t?: AtTable): { bob: Built<SlipRec>; close: Built<import('./computedFold').CloseRec>; at: number } {
  const bob = kit.slip(BOB, 1, [red(10)]);
  put(p, T0 + 500, bob);
  wait(p, T0 + 500, T0 + 19_000, t);
  const close = kit.close(BOB, 1, SID, [bob, ...others]);
  put(p, T0 + 19_000, close);
  t?.update();
  return { bob, close, at: T0 + 19_000 };
}

describe('a felt at a computed table', () => {
  it('goes down, comes back and comes down as slips, with no owner-run list', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    expect(myFelt(a)).toEqual([{ type: 'straight', pick: 0, amount: 1 }]);
    expect(mySlips(a)).toHaveLength(1);
    expect(a.casino.readChips(a.pid)).toBe(999);
    expect(t.flash()).toBe('🤝 FRIENDLY TABLE — SEEDS COME FROM THE PLAYERS ONLY · A MODIFIED GAME CAN STEER OR REWRITE A ROUND');
    expect(a.casino.readAllBets(TABLE, 1)).toEqual({});
    expect([...a.doc.getMap('casino').keys()].filter((k) => k.startsWith('bets:'))).toEqual([]);
    // The same again within the coalescing shows at once, and goes as one version.
    t.key('Enter');
    expect(myFelt(a)).toEqual([{ type: 'straight', pick: 0, amount: 1 }, { type: 'straight', pick: 0, amount: 1 }]);
    expect(mySlips(a)).toHaveLength(1);
    at(a, T0 + 400);
    a.table.tickComputedTables([TABLE], T0 + 400);
    expect(mySlips(a).map((s) => s.b.length)).toEqual([1, 2]);
    expect(a.casino.readChips(a.pid)).toBe(998);
    // ⌫ takes this window's chips back off the box.
    at(a, T0 + 800);
    t.key('Delete');
    expect(myFelt(a)).toEqual([]);
    expect(mySlips(a).at(-1)!.b).toEqual([]);
    expect(a.casino.readChips(a.pid)).toBe(1_000);
    // C takes everything down.
    at(a, T0 + 1_200);
    t.key('0'); // (the hand back on the rail)
    t.bet('3');
    expect(myFelt(a)).toEqual([{ type: 'straight', pick: 0, amount: 25 }]);
    at(a, T0 + 1_600);
    t.key('c');
    expect(t.flash()).toBe('TAKEN DOWN — 25 BACK TO YOUR RAIL');
    expect(myFelt(a)).toEqual([]);
    expect(mySlips(a).at(-1)!.b).toEqual([]);
    expect(a.casino.readChips(a.pid)).toBe(1_000);
    // And with nothing down, says so.
    t.key('c');
    expect(t.flash()).toBe('NO BETS OF YOURS ON THE TABLE');
    t.unmount();
  });

  it('says RECONNECTING on a doc holding part of an update, and on a page just woken, and nothing goes down', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    const rest = partOfAnUpdate(a);
    t.bet('1');
    expect(t.flash()).toBe(RECONNECTING);
    expect(mySlips(a)).toEqual([]);
    Y.applyUpdate(a.doc, rest);
    // Frames stopped for a lapse: the page waits out its wake.
    at(a, T0 + LAPSE + 1_000);
    expect(a.croupier.tablesAwake(T0 + LAPSE + 1_000)).toBe(false);
    t.bet('1');
    expect(t.flash()).toBe(RECONNECTING);
    expect(mySlips(a)).toEqual([]);
    expect(a.casino.readChips(a.pid)).toBe(1_000);
    // Awake again, it goes.
    wait(a, T0 + LAPSE + 1_000, T0 + 2 * LAPSE + 1_200);
    t.bet('1');
    expect(mySlips(a)).toHaveLength(1);
    t.unmount();
  });

  it("refuses past the window ('NO MORE BETS'), and once the close is in", () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    wait(a, T0, T0 + 18_000, t);
    at(a, T0 + 18_200);
    t.bet('1');
    expect(t.flash()).toBe('NO MORE BETS');
    t.key('c');
    expect(t.flash()).toBe('NO MORE BETS — THOSE CHIPS STAY');
    expect(myFelt(a)).toHaveLength(1);
    t.unmount();
  });
});

describe("a computed table's ⚙ card", () => {
  it('has no SPIN, NEW ROUND or fairness to set, and says why on a press', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a, { house: true });
    const card = t.card();
    expect(card).not.toContain('NOBODY RUNS THIS TABLE');
    expect(card).not.toContain('YOU RUN THIS TABLE');
    expect(card).not.toContain('THE OWNER SETS THIS TABLE');
    expect(card).toContain("BETS CLOSE ON THE TIMER · THE WHEEL SPINS ONCE THE BETTORS' SEEDS ARE IN · STAY UNTIL THE SPIN");
    expect(card).toContain("PLAYERS' TABLE · NO OPERATOR · SEEDS FROM THE PLAYERS");
    for (const act of ['spin', 'next', 'fairness']) expect(card).not.toContain(`data-act="${act}"`);
    expect(card).not.toContain('YOU RUN THIS TABLE');
    for (const act of ['spin', 'next', 'fairness']) {
      at(a, T0 + 1_000);
      t.press(act);
      expect(t.flash()).toBe(NO_HAND_SPIN);
    }
    expect(a.casino.readTableState(TABLE)).toBeNull();
    expect(a.doc.getMap('casino').has(`cfg:fairness:${TABLE}`)).toBe(false);
    t.unmount();
    // (An owner-run table's card has them: the control.)
    const legacy = atTable(a, { house: true, t: 'roulette-legacy' });
    expect(legacy.card()).toContain('data-act="spin"');
    expect(legacy.card()).toContain('YOU RUN THIS TABLE');
    legacy.unmount();
    const guest = atTable(a, { house: false, t: 'roulette-legacy' });
    expect(guest.card()).toContain('THE OWNER SETS THIS TABLE · ANYONE CAN LOOK');
    guest.unmount();
  });

  it("shows the house's switch row with the dev flag only, at either game, never to a player", () => {
    const legacy = 'roulette-legacy';
    const row = (opts: { house: boolean; t?: string; game?: 'roulette' | 'craps' }): string => {
      const t = atTable(a, opts);
      const card = t.card();
      t.unmount();
      return card;
    };
    // No flag: no row.
    a.table.setComputedTablesEnabledForTests(false);
    expect(row({ house: true, t: legacy })).not.toContain('computed-');
    expect(row({ house: true, t: 'craps-1', game: 'craps' })).not.toContain('computed-');
    a.table.setComputedTablesEnabledForTests(true);
    const off = row({ house: true, t: legacy });
    expect(off).toContain("PLAYERS' TABLE · OFF");
    expect(off).toContain('data-act="computed-on"');
    expect(off).toContain('RUN WITHOUT THE OWNER (FRIENDLY)');
    expect(row({ house: false, t: legacy })).not.toContain('computed-');
    const craps = row({ house: true, t: 'craps-1', game: 'craps' });
    expect(craps).toContain('data-act="computed-on"');
    expect(craps).toContain('RUN WITHOUT THE OWNER (FRIENDLY)');
    expect(row({ house: false, t: 'craps-1', game: 'craps' })).not.toContain('computed-');
    switchOn(a);
    at(a, T0);
    const on = row({ house: true });
    expect(on).toContain("PLAYERS' TABLE · ON");
    expect(on).toContain('data-act="computed-off"');
    expect(on).toContain('BACK TO THE OWNER');
    expect(row({ house: false })).not.toContain('computed-');
    // A table switched on plays without the flag (it gates who may switch).
    a.table.setComputedTablesEnabledForTests(false);
    const t = atTable(a);
    t.bet('1');
    expect(mySlips(a)).toHaveLength(1);
    t.unmount();
    a.table.setComputedTablesEnabledForTests(null);
  });

  it('asks the house to confirm a switch-on, cancels, then switches; says why when it may not; switches back', () => {
    a.table.setComputedTablesEnabledForTests(true);
    const legacy = 'roulette-legacy';
    a.casino.writeCrapsFairnessPref(legacy, 'rng');
    const t = atTable(a, { house: true, t: legacy });
    t.press('computed-on');
    let card = t.card();
    expect(card).toContain('THIS TABLE WILL RUN FRIENDLY: SEEDS FROM THE PLAYERS ONLY');
    expect(card).toContain('data-act="computed-confirm"');
    expect(card).toContain('data-act="computed-cancel"');
    expect(a.casino.isComputedTable(legacy)).toBe(false);
    t.press('computed-cancel');
    card = t.card();
    expect(card).not.toContain('THIS TABLE WILL RUN FRIENDLY');
    expect(card).toContain('data-act="computed-on"');
    expect(a.casino.isComputedTable(legacy)).toBe(false);
    // Closing the card forgets a confirm left open.
    t.press('computed-on');
    t.key('s');
    expect(t.card()).not.toContain('THIS TABLE WILL RUN FRIENDLY');
    // A round under way: the row says why, and so does a press.
    a.croupier.openBetting(legacy, 1);
    a.casino.writeMyBets(legacy, 'player-Bob', 1, [red(10)]);
    expect(t.card()).toContain('FINISH THIS ROUND FIRST');
    t.press('computed-on');
    t.press('computed-confirm');
    expect(t.flash()).toBe('FINISH THIS ROUND FIRST');
    expect(a.casino.isComputedTable(legacy)).toBe(false);
    a.casino.writeMyBets(legacy, 'player-Bob', 1, []);
    t.press('computed-on');
    t.press('computed-confirm');
    expect(t.flash()).toBe('THE PLAYERS RUN THIS TABLE NOW — NO OPERATOR · FRIENDLY');
    expect(a.casino.isComputedTable(legacy)).toBe(true);
    expect(a.casino.readTableState(legacy)).toBeNull();
    card = t.card();
    expect(card).toContain("PLAYERS' TABLE · ON");
    // And back.
    at(a, T0 + 500);
    t.press('computed-off');
    expect(t.flash()).toBe('THE OWNER RUNS THIS TABLE AGAIN FROM ITS NEXT ROUND');
    expect(a.casino.isComputedTable(legacy)).toBe(false);
    expect(t.card()).toContain("PLAYERS' TABLE · OFF");
    t.unmount();
    a.table.setComputedTablesEnabledForTests(null);
  });

  it('refuses a switch-off while a close is in', () => {
    a.table.setComputedTablesEnabledForTests(true);
    switchOn(a);
    at(a, T0);
    const t = atTable(a, { house: true });
    bobCloses(a, [], t);
    expect(t.card()).toContain('WAIT FOR THE SPIN TO FINISH');
    t.press('computed-off');
    expect(t.flash()).toBe('WAIT FOR THE SPIN TO FINISH');
    expect(a.casino.isComputedTable(TABLE)).toBe(true);
    t.unmount();
    a.table.setComputedTablesEnabledForTests(null);
  });

  /** The bet-time row on a card: the seconds it names, and its presses. */
  const timeRow = (card: string): { secs: string | undefined; less: string; more: string } => {
    const press = (act: string): string => {
      const b = card.match(new RegExp(`<button data-act="${act}"[^>]*>`))?.[0];
      return !b ? 'none' : / disabled /.test(b) ? 'dimmed' : 'live';
    };
    return { secs: card.match(/>([0-9]+) SECONDS</)?.[1], less: press('bet-time-less'), more: press('bet-time-more') };
  };

  it('the owner sets how long its bets stay open, step by step; a player reads it there and sets nothing', () => {
    switchOn(a);
    at(a, T0);
    const owner = atTable(a, { house: true });
    expect(owner.card()).toContain('BETS STAY OPEN');
    expect(timeRow(owner.card())).toEqual({ secs: '18', less: 'live', more: 'live' });
    owner.press('bet-time-more');
    expect(a.casino.readBetTime(TABLE)).toBe(20);
    expect(owner.flash()).toBe('BETS STAY OPEN 20 SECONDS');
    expect(timeRow(owner.card()).secs).toBe('20');
    for (let i = 0; i < 9; i++) owner.press('bet-time-more');
    expect(a.casino.readBetTime(TABLE)).toBe(45);
    expect(timeRow(owner.card())).toEqual({ secs: '45', less: 'live', more: 'dimmed' });
    for (let i = 0; i < 12; i++) owner.press('bet-time-less');
    expect(a.casino.readBetTime(TABLE)).toBe(10);
    expect(timeRow(owner.card())).toEqual({ secs: '10', less: 'dimmed', more: 'live' });
    owner.unmount();
    const player = atTable(a, { house: false });
    expect(player.card()).toContain('BETS STAY OPEN');
    expect(timeRow(player.card())).toEqual({ secs: '10', less: 'none', more: 'none' });
    player.press('bet-time-more');
    expect(a.casino.readBetTime(TABLE)).toBe(10);
    player.unmount();
  });

  it('a time set while bets are open says it is the next round\'s, and the felt\'s count goes on as it was', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a, { house: true });
    t.bet('1');
    expect(t.status()).toContain('PLACE YOUR BETS · 18s');
    at(a, T0 + 3_000);
    t.press('bet-time-less');
    expect(t.flash()).toBe('BETS STAY OPEN 15 SECONDS · FROM THE NEXT ROUND ON');
    // Every page is told what this round keeps, one that comes in later too.
    const { inc, round } = a.table.readComputedRoulette(TABLE)!;
    const times = (): number[] => [a.croupier.betWindowMs(TABLE), a.croupier.betWindowMs(TABLE, { inc, r: round })];
    expect(times()).toEqual([15_000, 18_000]);
    t.press('bet-time-less');
    expect(times()).toEqual([12_000, 18_000]);
    t.press('bet-time-more');
    expect(times()).toEqual([15_000, 18_000]);
    t.update();
    expect(t.status()).toContain('PLACE YOUR BETS · 15s'); // 3 of its 18 gone
    at(a, T0 + 6_000);
    t.update();
    expect(t.status()).toContain('PLACE YOUR BETS · 12s');
    t.unmount();
  });

  it('the seconds on an open card follow a time set on another page', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a, { house: false });
    expect(timeRow(t.card()).secs).toBe('18');
    a.casino.writeBetTime(TABLE, 35);
    expect(timeRow(t.card()).secs).toBe('35');
    t.unmount();
  });

  it('there is no such row at craps, nor at a wheel spun by hand', () => {
    switchOn(a, CRAPS_TABLE, CRAPS_INC);
    at(a, T0);
    const craps = atTable(a, { house: true, t: CRAPS_TABLE, game: 'craps' });
    expect(craps.card()).toContain('BETS CLOSE ON THE TIMER');
    expect(craps.card()).not.toContain('BETS STAY OPEN');
    craps.press('bet-time-more');
    expect(a.casino.readBetTime(CRAPS_TABLE)).toBeNull();
    craps.unmount();
    const byHand = atTable(a, { house: true, t: 'roulette-legacy' });
    expect(byHand.card()).toContain('data-act="spin"');
    expect(byHand.card()).not.toContain('BETS STAY OPEN');
    byHand.unmount();
  });
});

describe('the plaque', () => {
  it("reads the players' table on a computed table, the owner's on an owner-run one, and turns with the switch", () => {
    const t = atTable(a);
    a.casino.writeCrapsFairnessPref(TABLE, 'rng');
    t.update();
    expect(t.plaque()).toBe("🤝 FRIENDLY TABLE · YOU'RE TRUSTING THE OWNER");
    switchOn(a);
    at(a, T0);
    t.update();
    expect(t.plaque()).toBe("PLAYERS' TABLE · NO OPERATOR · SEEDS FROM THE PLAYERS");
    expect(a.session.fairnessBadge(TABLE, 'roulette')).toEqual({
      text: "PLAYERS' TABLE · NO OPERATOR · SEEDS FROM THE PLAYERS", color: FRIENDLY_RED, fair: false,
    });
    // (Never at craps under the same id.)
    expect(a.session.fairnessBadge(TABLE, 'craps').text).not.toContain("PLAYERS' TABLE");
    t.unmount();
  });
});

describe('the status line and notices', () => {
  it('a close in: STAY UNTIL THE SPIN for a frozen bettor, WAITING FOR SEEDS for anyone else', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    expect(t.status()).toMatch(/^🎡 ROUND 1 — PLACE YOUR BETS · 18s/);
    const mine = myNewest(a);
    bobCloses(a, [mine], t);
    expect(t.status()).toBe('✋ NO MORE BETS — STAY UNTIL THE SPIN');
    // Revealed: just waiting now.
    put(a, T0 + 19_200, kit.reveal(1, a.pid, mySeed(a, mine.rec)));
    t.update();
    expect(t.status()).toBe('✋ NO MORE BETS — WAITING FOR SEEDS');
    t.unmount();
  });

  it("TOO LATE when a later felt of mine crossed the close that froze the earlier one", () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    const first = myNewest(a);
    at(a, T0 + 1_000);
    t.key('Enter'); // a second chip, gone at once: version 2
    expect(mySlips(a).map((s) => s.v)).toEqual([1, 2]);
    bobCloses(a, [first], t);
    expect(t.status()).toBe('✋ TOO LATE — THE CLOSE HAD YOUR EARLIER BETS');
    // It holds the frozen felt's chips, not the later one's.
    expect(a.casino.readChips(a.pid)).toBe(999);
    // And the result line says so too.
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid), kit.reveal(1, a.pid, mySeed(a, first.rec)));
    t.update();
    expect(t.status()).toMatch(/^● \d+ (RED|BLACK|GREEN)( — YOU WIN)? · TOO LATE — THE CLOSE HAD YOUR EARLIER BETS$/);
    t.unmount();
  });

  it('TOO LATE when the close came while my felt waited to go (the flush found the round closed)', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    const first = myNewest(a);
    at(a, T0 + 100);
    t.key('Enter'); // held back by the coalescing, and never flushed in time
    expect(myFelt(a)).toHaveLength(2);
    expect(mySlips(a)).toHaveLength(1);
    const { at: closedAt } = bobCloses(a, [first], t);
    // (Only the frozen felt is written: nothing says it yet.)
    expect(t.status()).toBe('✋ NO MORE BETS — STAY UNTIL THE SPIN');
    a.table.tickComputedTables([TABLE], closedAt);
    t.update();
    expect(t.status()).toBe('✋ TOO LATE — THE CLOSE HAD YOUR EARLIER BETS');
    expect(mySlips(a)).toHaveLength(1);
    expect(myFelt(a)).toEqual([{ type: 'straight', pick: 0, amount: 1 }]); // the frozen felt
    t.unmount();
  });

  it("TOO LATE goes with the close it came too late for: the round played again past a checkpoint before it, a close that froze my felt since isn't", () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    // Round 1, Bob's alone, decided.
    const bob1 = kit.slip(BOB, 1, [red(10)]);
    put(a, T0 + 500, bob1);
    wait(a, T0 + 500, T0 + 19_000, t);
    const close1 = kit.close(BOB, 1, SID, [bob1]);
    put(a, T0 + 19_000, close1, kit.reveal(1, BOB.pid));
    const T2 = T0 + 30_000;
    wait(a, T0 + 19_000, T2, t);
    // Round 2: my felt goes, a change to it waits to go, and Bob's close
    // freezes the first; the flush finds the round closed.
    expect(a.table.writeComputedSlip(TABLE, [red(5)], T2)).toBe('ok');
    at(a, T2 + 100);
    expect(a.table.writeComputedSlip(TABLE, [red(5), black(5)], T2 + 100)).toBe('ok');
    expect(mySlips(a, 2)).toHaveLength(1);
    const bob2 = kit.slip(BOB, 2, [red(10)]);
    put(a, T2 + 200, bob2, kit.close(BOB, 2, close1.hash, [bob2, myNewest(a, 2)]));
    a.table.tickComputedTables([TABLE], T2 + 200);
    t.update();
    expect(t.status()).toBe('✋ TOO LATE — THE CLOSE HAD YOUR EARLIER BETS');
    // A checkpoint at round 1 from a page that never heard of that close:
    // round 2 is open again. My felt goes again, and a close freezes it.
    const sid = trimByHand(a, BOB);
    expect(foldOf(a).base.u).toBe(1);
    expect(foldOf(a).tip).toBeNull();
    const T3 = T2 + 2_000;
    at(a, T3);
    expect(a.table.writeComputedSlip(TABLE, [black(20)], T3)).toBe('ok');
    const mine = myNewest(a, 2);
    expect(mine.rec.b).toEqual([black(20)]);
    put(a, T3 + 600, kit.close(BOB, 2, sid, { [BOB.pid]: foldOf(a).felts.get(BOB.pid)!.hash, [a.pid]: mine.hash }));
    t.update();
    expect(t.status()).toBe('✋ NO MORE BETS — STAY UNTIL THE SPIN');
    t.unmount();
  });

  it('MISSED THE CLOSE when the close left my felt out, and the result line says so', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    bobCloses(a, [], t);
    expect(t.status()).toBe('✋ YOUR BET MISSED THE CLOSE — CHIPS BACK');
    expect(a.casino.readChips(a.pid)).toBe(1_000);
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid));
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'reveals' });
    t.update();
    expect(t.status()).toMatch(/^● \d+ (RED|BLACK|GREEN) · YOUR BET MISSED THE CLOSE — CHIPS BACK$/);
    t.unmount();
  });

  it('a forfeit: STAY UNTIL THE SPIN through its hold, then SEED NEVER CAME; a seed after it, CAME IN LATE; the card says who forfeited', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    const mine = myNewest(a);
    const { close } = bobCloses(a, [mine], t);
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid), kit.forfeit(BOB, 1, close.hash, [BOB.pid]));
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'forfeit' });
    t.update();
    expect(t.status()).toBe('✋ NO MORE BETS — STAY UNTIL THE SPIN');
    let T = T0 + 19_200;
    for (; a.table.readComputedRoulette(TABLE, T)?.phase === 'closing'; T += STEP) {
      at(a, T);
      t.update();
      expect(t.status()).toBe('✋ NO MORE BETS — STAY UNTIL THE SPIN');
    }
    at(a, T);
    t.update();
    expect(t.status()).toMatch(/^● \d+ (RED|BLACK|GREEN)( — YOU WIN)? · YOUR SEED NEVER CAME — BETS FORFEITED$/);
    let card = t.card();
    expect(card).toContain('🔓 LAST SPIN · ROUND 1 · 1 OF 2 SEEDS COUNTED · DECIDED BY A FORFEIT BY PLAYER-B');
    expect(card).toContain('✗ YOUR SEED NEVER CAME — BETS FORFEITED');
    // My seed, after the forfeit decided it.
    put(a, T + STEP, kit.reveal(1, a.pid, mySeed(a, mine.rec)));
    t.update();
    expect(t.status()).toMatch(/· YOUR SEED CAME IN LATE — BETS FORFEITED$/);
    card = t.card();
    expect(card).toContain('✗ YOUR SEED CAME IN LATE — BETS FORFEITED');
    t.unmount();
  });

  it('SPIN VOID when nobody could finish it, stakes back', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    const mine = myNewest(a);
    const { close } = bobCloses(a, [mine], t);
    put(a, T0 + 19_200, kit.abandon(BOB, 1, close.hash));
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'void' });
    t.update();
    expect(t.status()).toBe('⚠ SPIN VOID — NOBODY COULD FINISH IT · STAKES RETURNED');
    expect(a.casino.readChips(a.pid)).toBe(1_000);
    expect(t.card()).toContain('🔓 LAST SPIN · ROUND 1 · VOID — NOBODY COULD FINISH IT · STAKES RETURNED');
    t.unmount();
  });

  it('a round decided by every reveal: the result, and the card\'s verdict', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    const mine = myNewest(a);
    bobCloses(a, [mine], t);
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid), kit.reveal(1, a.pid, mySeed(a, mine.rec)));
    const D = foldOf(a).rounds[0];
    expect(D).toMatchObject({ decided: 'reveals' });
    t.update();
    expect(t.status()).toMatch(new RegExp(`^● ${D.pocket} `));
    expect(t.status()).not.toContain('·');
    expect(t.card()).toContain('🔓 LAST SPIN · ROUND 1 · 2 OF 2 SEEDS COUNTED · DECIDED BY ALL REVEALS · ✓ YOUR SLIP WAS FROZEN');
    t.unmount();
  });

  it('ROUND n UNDONE when a round this page showed decided is no longer on the chain', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    const cat = kit.slip(CAT, 1, [black(10)]);
    put(a, T0 + 100, cat);
    bobCloses(a, [cat], t);
    const xb = kit.reveal(1, BOB.pid);
    const xc = kit.reveal(1, CAT.pid);
    put(a, T0 + 19_200, xb, xc);
    t.update();
    expect(t.status()).toMatch(/^● \d+ /);
    // A delete takes a seed back out: round 1 is open again.
    at(a, T0 + 19_400);
    deleteIn(a, [xc.key]);
    expect(foldOf(a).rounds[0].decided).toBeNull();
    t.update();
    expect(t.status()).toBe('⚠ ROUND 1 UNDONE — BETS BACK');
    t.unmount();
  });

  it('ROUND n WAS REWRITTEN once, when a rival close outranks the one shown; the card flags it replaced after its seeds were out', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    // W outranks L for round 1's close: L's close shows first, W's comes after.
    const [W, L] = a.fold.dutyRank('close', CTX, 1, BOB.pub) < a.fold.dutyRank('close', CTX, 1, CAT.pub) ? [BOB, CAT] : [CAT, BOB];
    const sw = kit.slip(W, 1, [red(10)]);
    const sl = kit.slip(L, 1, [black(10)]);
    put(a, T0 + 500, sw, sl);
    wait(a, T0 + 500, T0 + 19_000, t);
    const cl = kit.close(L, 1, SID, [sl]);
    put(a, T0 + 19_000, cl, kit.reveal(1, L.pid));
    t.update();
    const shown = foldOf(a).rounds[0];
    expect(shown).toMatchObject({ close: cl.hash, decided: 'reveals' });
    expect(t.flash()).toBe('');
    // W's close, freezing both, and W's seed: a longer… an equal chain that outranks.
    const cw = kit.close(W, 1, SID, [sw, sl]);
    put(a, T0 + 19_400, cw, kit.reveal(1, W.pid));
    const now = foldOf(a).rounds[0];
    expect(now).toMatchObject({ close: cw.hash, decided: 'reveals' });
    expect(now.pocket).not.toBe(shown.pocket);
    t.update();
    expect(t.flash()).toBe('ROUND 1 WAS REWRITTEN');
    expect(t.card()).toContain('🚩 ROUND 1 REPLACED AFTER ITS SEEDS WERE OUT');
    // Told once: another notice since stays.
    at(a, T0 + 19_600);
    t.key('c');
    expect(t.flash()).toBe('NO BETS OF YOURS ON THE TABLE');
    t.update();
    expect(t.flash()).toBe('NO BETS OF YOURS ON THE TABLE');
    // The flag outlives a trim that takes the round out of the session.
    at(a, T0 + 19_800);
    trimByHand(a, W);
    t.update();
    expect(foldOf(a).rounds).toEqual([]);
    expect(t.card()).toContain('🚩 ROUND 1 REPLACED AFTER ITS SEEDS WERE OUT');
    t.unmount();
  });

  it('an honest rival close (in before any seed) that outranks the one shown: the notice, and no flag', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    const [W, L] = a.fold.dutyRank('close', CTX, 1, BOB.pub) < a.fold.dutyRank('close', CTX, 1, CAT.pub) ? [BOB, CAT] : [CAT, BOB];
    const sw = kit.slip(W, 1, [red(10)]);
    const sl = kit.slip(L, 1, [black(10)]);
    put(a, T0 + 500, sw, sl);
    wait(a, T0 + 500, T0 + 19_000, t);
    const cl = kit.close(L, 1, SID, [sl]);
    const cw = kit.close(W, 1, SID, [sw, sl]);
    put(a, T0 + 19_000, cl, cw);
    put(a, T0 + 19_200, kit.reveal(1, L.pid));
    t.update();
    expect(foldOf(a).rounds[0]).toMatchObject({ close: cl.hash, decided: 'reveals' });
    put(a, T0 + 19_400, kit.reveal(1, W.pid));
    expect(foldOf(a).rounds[0]).toMatchObject({ close: cw.hash, decided: 'reveals' });
    t.update();
    expect(t.flash()).toBe('ROUND 1 WAS REWRITTEN');
    expect(t.card()).not.toContain('REPLACED');
    t.unmount();
  });

  it('TABLE SWITCHED — YOUR BETS ARE BACK when the house switches the table off under my felt', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    expect(a.casino.readChips(a.pid)).toBe(999);
    at(a, T0 + 500);
    expect(a.table.switchComputedOff(TABLE, T0 + 500)).toBe('ok');
    t.update();
    expect(t.flash()).toBe('TABLE SWITCHED — YOUR BETS ARE BACK');
    expect(a.casino.readChips(a.pid)).toBe(1_000);
    t.unmount();
  });

  it('warns on the card while an earlier build drives the table too', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    expect(t.card()).not.toContain('AN OLDER GAME VERSION');
    a.casino.transactCasino(() => a.casino.writeTableState(TABLE, {
      kind: 'roulette', phase: 'betting', round: 1, result: null, resultAt: 0, payouts: null, ...a.casino.tableOpening(TABLE),
    }));
    expect(t.card()).toContain('⚠ AN OLDER GAME VERSION IS ALSO RUNNING THIS TABLE');
    t.unmount();
  });

  it('no MISSED THE CLOSE for a felt taken down before the close (a close freezes felts with chips on): not while closing, nor on the result line or the card', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a, { house: true });
    t.bet('1');
    expect(mySlips(a)).toHaveLength(1);
    // Taken down again, well before the close: an empty felt goes down.
    at(a, T0 + 1_000);
    t.key('c');
    expect(t.flash()).toBe('TAKEN DOWN — 1 BACK TO YOUR RAIL');
    expect(mySlips(a).at(-1)!.b).toEqual([]);
    expect(a.casino.readChips(a.pid)).toBe(1_000);
    // Bob closes with his own felt alone in (mine had nothing on it).
    bobCloses(a, [], t);
    expect(a.table.readComputedRoulette(TABLE)!.phase).toBe('closing');
    expect(a.table.computedMine(TABLE)).toMatchObject({ frozen: false, leftOut: false });
    expect(t.status()).toBe('✋ NO MORE BETS — WAITING FOR SEEDS');
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid));
    t.update();
    expect(a.table.readComputedRoulette(TABLE)!.phase).toBe('settled');
    expect(t.status()).not.toContain('MISSED THE CLOSE');
    expect(a.table.computedRoundCheck(TABLE)!.mine).toBeNull();
    expect(t.card()).not.toContain('LEFT OUT');
    t.unmount();
  });

  it("a switch a peer takes away under my felt: no TABLE SWITCHED (the table's pages put it back, my felt still down)", () => {
    switchOn(a);
    at(a, T0);
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    const t = atTable(a);
    t.bet('1');
    a.table.tickComputedTables([TABLE], T0);
    expect(a.casino.readChips(a.pid)).toBe(999);
    const said = t.flash();
    expect(said).not.toContain('TABLE SWITCHED');
    // A peer deletes the switch alone: no end mark, so no build did it.
    a.doc.transact(() => a.doc.getMap('casino').delete(`cfg:computed:${TABLE}`));
    t.update();
    expect(t.flash()).toBe(said);
    // The page's next frame puts it back, and the felt holds again.
    at(a, T0 + 500);
    a.table.tickComputedTables([TABLE], T0 + 500);
    expect(a.casino.isComputedTable(TABLE)).toBe(true);
    t.update();
    expect(t.flash()).toBe(said);
    expect(a.casino.readChips(a.pid)).toBe(999);
    t.unmount();
  });
});

describe("the robot at a computed table, in World's frame order", () => {
  it("calls the pocket once the wheel stops, on the page whose own seed decides the round", () => {
    switchOn(a);
    at(a, T0);
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    // A wheel that spins 5 s from when the felt starts it.
    let stopsAt = -Infinity;
    const spins: number[] = [];
    const wheel = fakeTable();
    const h = new Proxy(wheel.h as unknown as Record<PropertyKey, unknown>, {
      get: (target, key) => {
        if (key === 'wheelSpinning') return () => Date.now() < stopsAt;
        if (key === 'wheelSpin') return (pocket: number) => { spins.push(pocket); stopsAt = Date.now() + 5_000; };
        return target[key as never];
      },
    }) as unknown as CasinoTableVisualHandle;
    const said: { at: number; text: string; spins: number; spinning: boolean }[] = [];
    // World's frame: the felt, then this page's duties, then the robot.
    const frameAt = (T: number): void => {
      at(a, T);
      a.session.casinoTablesFrame(1 / 60, new Map([[TABLE, h]]));
      a.table.tickComputedTables([TABLE], T);
      const moving = h.wheelSpinning();
      a.robot.computedTableLevel(TABLE, 'roulette', true, T);
      const c = a.robot.computedTableCall(TABLE, 'roulette', T, moving, true);
      if (c) {
        said.push({ at: T, text: c.text, spins: spins.length, spinning: moving });
        a.robot.noteComputedCallSaid(TABLE, c);
      }
    };
    clockOf(a, T0 + 500);
    expect(a.table.writeComputedSlip(TABLE, [red(10)], T0 + 500)).toBe('ok');
    for (let T = T0 + 500; T <= T0 + 32_000; T += 100) frameAt(T);
    const D = foldOf(a).rounds[0];
    expect(D).toMatchObject({ decided: 'reveals', counted: [a.pid] });
    expect(spins).toEqual([D.pocket]);
    const result = said.find((x) => x.text.startsWith('🎡'))!;
    expect(said.map((x) => x.text)).toEqual(['🎲 Place your bets!', '✋ No more bets!', result.text]);
    expect(result).toMatchObject({ spins: 1, spinning: false });
    expect(result.at).toBeGreaterThanOrEqual(stopsAt);
  });
});

describe('a result while the ball still rolls', () => {
  // (On a page of a few frames a second the ball rolls on when the next round is open, and I may have stepped back and up again by then.)
  for (const [on, rollMs] of [['a page that keeps up', 5_000], ['a slow page, past the end of the show', 14_000]] as const) it(`on ${on}, is told by neither the status line nor my rail, from the seed that decides it until the ball lies`, () => {
    switchOn(a);
    at(a, T0);
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    // A wheel that spins that long from when the felt starts it, and my rail at it.
    let stopsAt = -Infinity;
    let rail = 0;
    const h = new Proxy(fakeTable().h as unknown as Record<PropertyKey, unknown>, {
      get: (target, key) => {
        if (key === 'wheelSpinning') return () => Date.now() < stopsAt;
        if (key === 'wheelSpin') return () => { stopsAt = Date.now() + rollMs; };
        if (key === 'setRailStacks') return (st: readonly { denom: number; count: number }[]) => { rail = st.reduce((n, x) => n + x.denom * x.count, 0); };
        return target[key as never];
      },
    }) as unknown as CasinoTableVisualHandle;
    const sit = () => {
      const ui = a.session.createCasinoTableUI({ itemId: TABLE, game: 'roulette', isHouse: () => false, stand: 0, visual: h });
      const host = new FakeEl();
      ui.mount(host as unknown as HTMLElement);
      return { ui, host };
    };
    let { ui, host } = sit();
    const status = (): string => host.children[1].querySelector('[data-status]').textContent;
    const told = (): string => {
      host.children[0].fire('keydown', { key: 'i', preventDefault() {}, stopPropagation() {} });
      return host.children[1].querySelector('[data-live]').textContent;
    };
    // Whatever comes up pays me something; my own seed is the last one in.
    clockOf(a, T0);
    expect(a.table.writeComputedSlip(TABLE, [red(10), black(10), straight(0, 1)], T0)).toBe('ok');
    expect(rail).toBe(1_000 - 21);
    const D = () => foldOf(a).rounds[0]?.decided;
    let rolled = 0;
    let steppedBack = false;
    const lies = (): boolean => stopsAt > 0 && Date.now() >= stopsAt;
    for (let T = T0; T <= T0 + 42_000 && !lies(); T += 100) {
      at(a, T);
      // World's frame: the felt, then this page's duties, then the focused table.
      a.session.casinoTablesFrame(0.1, new Map([[TABLE, h]]));
      if (lies()) break;
      a.table.tickComputedTables([TABLE], T);
      if (a.table.readComputedRoulette(TABLE)?.round === 2 && !steppedBack) {
        steppedBack = true;
        ui.unmount();
        ({ ui, host } = sit());
      }
      if (D() === 'reveals') {
        // (Before the table's own update too: a change of the records draws the bar at once.)
        for (const look of [() => {}, () => ui.update(0.1)]) {
          look();
          rolled += 1;
          expect(status(), `at ${T - T0} ms`).toBe('🎡 NO MORE BETS — THE BALL IS ROLLING…');
          expect(rail, `at ${T - T0} ms`).toBe(1_000 - 21);
          expect(told()).toContain('You have 979 chips');
          expect(a.session.tableInMotion(TABLE, h)).toBe(true);
        }
      } else ui.update(0.1);
    }
    expect(rolled).toBeGreaterThan(rollMs / 50 - 10);
    expect(steppedBack).toBe(rollMs > 9_000);
    ui.update(0.1);
    expect(a.session.tableInMotion(TABLE, h)).toBe(false);
    const won = a.casino.readChips(a.pid);
    expect(won).toBeGreaterThan(979);
    expect(status()).toMatch(rollMs < 9_000 ? /^● \d+ (RED|BLACK|GREEN) — YOU WIN$/ : /ROUND 2 — PLACE YOUR BETS/);
    expect(rail).toBe(won);
    expect(told()).toContain(`You have ${won} chips`);
    ui.unmount();
  });
});

describe('a finger on the felt', () => {
  const RED = { x: 0.1, z: -0.2 };
  /** My seat at the table with a 25 in my hand, and what a pointer there is on (`on`). */
  async function seated() {
    switchOn(a);
    at(a, T0);
    const { PerspectiveCamera } = await import('three');
    vi.spyOn(a.focus.deviceFocus, 'getCamera').mockReturnValue(new PerspectiveCamera());
    const steppedBack = vi.spyOn(a.focus.deviceFocus, 'release').mockImplementation(() => {});
    const { ROULETTE_LAYOUT } = await import('./games/casinoLayout');
    const box = ROULETTE_LAYOUT.regions.find((r) => r.bet.type === 'red')!.rects[0];
    Object.assign(RED, { x: (box.x0 + box.x1) / 2, z: (box.z0 + box.z1) / 2 });
    const it = { on: { kind: 'felt', p: RED } as import('./casinoTable3d').TablePick | null };
    const h = new Proxy(fakeTable().h as unknown as Record<PropertyKey, unknown>, {
      get: (target, key) => (key === 'pick' ? () => it.on : target[key as never]),
    }) as unknown as CasinoTableVisualHandle;
    const ui = a.session.createCasinoTableUI({ itemId: TABLE, game: 'roulette', isHouse: () => false, stand: 0, visual: h });
    const host = new FakeEl();
    ui.mount(host as unknown as HTMLElement);
    host.children[0].fire('keydown', { key: '3', preventDefault() {}, stopPropagation() {} });
    const pointer = (what: 'down' | 'up' | 'cancel', pointerId: number, o: Record<string, unknown> = {}): void =>
      host.children[0].fire(`pointer${what}`, { pointerId, pointerType: 'touch', button: 0, clientX: 500, clientY: 400, stopPropagation() {}, preventDefault() {}, ...o });
    return { it, pointer, steppedBack, cards: () => host.children.length - 2 };
  }
  const bets = () => myFelt(a).map((b) => `${b.type}:${b.amount}`);

  it('bets as it lifts, where the mouse bets as its button goes down', async () => {
    const { pointer } = await seated();
    pointer('down', 1);
    pointer('up', 9, { pointerType: 'mouse' }); // a button let go, not the finger
    expect(bets()).toEqual([]);
    pointer('up', 1, { clientX: 506, clientY: 393 });
    expect(bets()).toEqual(['red:25']);
    pointer('up', 1); // its tap is done
    expect(bets()).toEqual(['red:25']);
    pointer('down', 2, { pointerType: 'mouse' });
    expect(bets()).toEqual(['red:25', 'red:25']);
    pointer('up', 2, { pointerType: 'mouse' });
    expect(bets()).toHaveLength(2);
  });

  it('does nothing as the first of two that zoom the view: no bet, no step back, no card', async () => {
    const { it: over, pointer, steppedBack, cards } = await seated();
    for (const on of [{ kind: 'felt', p: RED }, null, { kind: 'settings' }] as const) {
      over.on = on;
      pointer('down', 1);
      pointer('down', 2, { clientX: 620 });
      pointer('up', 2, { clientX: 620 });
      pointer('up', 1);
      expect(bets()).toEqual([]);
      expect(steppedBack).not.toHaveBeenCalled();
      expect(cards()).toBe(0);
    }
    // The next one alone taps again.
    pointer('down', 3);
    pointer('up', 3);
    expect(cards()).toBe(1);
  });

  it('beside the table steps back from it as it lifts', async () => {
    const { it: over, pointer, steppedBack } = await seated();
    over.on = null;
    pointer('down', 1);
    expect(steppedBack).not.toHaveBeenCalled();
    pointer('up', 1);
    expect(steppedBack).toHaveBeenCalledTimes(1);
  });

  it('does nothing once it has wandered off, been taken by the browser, or lifts over the rail', async () => {
    const { it: over, pointer, steppedBack } = await seated();
    pointer('down', 1);
    pointer('up', 1, { clientX: 540 });
    pointer('down', 2);
    pointer('cancel', 2);
    pointer('up', 2);
    pointer('down', 3);
    over.on = { kind: 'rail', p: { x: 0, z: 0.6 } };
    pointer('up', 3);
    expect(bets()).toEqual([]);
    expect(steppedBack).not.toHaveBeenCalled();
  });
});

describe('the wheel at a computed table', () => {
  it("the I key reads out the wheel's last numbers, as the screen in its table has them (rouletteNumbers)", () => {
    switchOn(a);
    at(a, T0);
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    const wheel = fakeTable();
    const draw = (): void => a.session.casinoTablesFrame(1 / 60, new Map([[TABLE, wheel.h]]));
    const t = atTable(a);
    draw();
    t.key('i');
    expect(t.said()).toMatch(/PLACE YOUR BETS.*You have 1000 chips\. Your hand is empty\.$/);
    a.casino.writeWheelNumbers(TABLE, [{ inc: 'c1', nth: 0, n: [[2, 17], [1, 0]] }, { inc: 'c0', nth: 0, n: [[9, 32]] }]);
    draw();
    t.key('i');
    expect(t.said()).toMatch(/Your hand is empty\. The last numbers, newest first: 17, 0, 32\.$/);
    t.unmount();
  });

  it('spins once per spin key: not for a result showing as the page walks up, again for a rewrite', () => {
    switchOn(a);
    at(a, T0);
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    const wheel = fakeTable();
    const frameAt = (T: number): void => {
      at(a, T);
      a.session.casinoTablesFrame(1 / 60, new Map([[TABLE, wheel.h]]));
    };
    frameAt(T0);
    const [W, L] = a.fold.dutyRank('close', CTX, 1, BOB.pub) < a.fold.dutyRank('close', CTX, 1, CAT.pub) ? [BOB, CAT] : [CAT, BOB];
    const sw = kit.slip(W, 1, [red(10)]);
    const sl = kit.slip(L, 1, [black(10)]);
    put(a, T0 + 500, sw, sl);
    for (let T = T0 + 500; T <= T0 + 19_000; T += STEP) frameAt(T);
    expect(wheel.spins).toEqual([]);
    // The felt laid is the computed one: W's chip and L's.
    expect(wheel.chips()).toHaveLength(2);
    const cl = kit.close(L, 1, SID, [sl]);
    put(a, T0 + 19_000, cl, kit.reveal(1, L.pid));
    for (let T = T0 + 19_000; T <= T0 + 19_400; T += STEP) frameAt(T);
    const p1 = foldOf(a).rounds[0].pocket!;
    expect(wheel.spins).toEqual([[p1, 1 * 7919 + 13]]);
    // Walked up mid-show (a fresh runtime): nothing old spins.
    a.session.forgetCasinoTable(TABLE);
    frameAt(T0 + 19_600);
    expect(wheel.spins).toHaveLength(1);
    // A rewrite spins again, once.
    const cw = kit.close(W, 1, SID, [sw, sl]);
    put(a, T0 + 19_800, cw, kit.reveal(1, W.pid));
    for (let T = T0 + 19_800; T <= T0 + 20_400; T += STEP) frameAt(T);
    const p2 = foldOf(a).rounds[0].pocket!;
    expect(p2).not.toBe(p1);
    expect(wheel.spins).toEqual([[p1, 7919 + 13], [p2, 7919 + 13]]);
  });

  it("spins nothing showing as a page opens whose signature checks finish after its first frame (it primes on the table counted and checked)", async () => {
    switchOn(a);
    at(a, T0);
    // Round 1 on page A: Bob's and Cat's felts, Bob's close, both seeds in.
    const bob = kit.slip(BOB, 1, [red(10)]);
    const cat = kit.slip(CAT, 1, [black(10)]);
    put(a, T0 + 500, bob, cat);
    const close = kit.close(BOB, 1, SID, [bob, cat]);
    put(a, T0 + 19_000, close);
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid), kit.reveal(1, CAT.pid));
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'reveals' });
    // Page B opens on the room mid-show; its checks run in slices (as a
    // browser's 40 ms budget does on a full session): none done yet.
    const b = await loadUIPage('B', 2);
    if (!b.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      b.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    b.casino.setComputedVerifyForTests({ budgetMs: 0 });
    const T = T0 + 20_000;
    clockOf(b, T);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    const wheel = fakeTable();
    const frameAt = (now: number): void => {
      clockOf(b, now);
      b.session.casinoTablesFrame(1 / 60, new Map([[TABLE, wheel.h]]));
    };
    frameAt(T);
    expect(b.table.readComputedRoulette(TABLE, T)).toMatchObject({ phase: 'betting', round: 1, spinKey: '' });
    expect(b.casino.computedSettled(TABLE)).toBe(false);
    // The checks finish a moment later (the slice the page queued).
    b.casino.setComputedVerifyForTests({ now: () => 0 });
    vi.advanceTimersByTime(50);
    for (let now = T + 50; now <= T + 600; now += STEP) frameAt(now);
    const after = b.table.readComputedRoulette(TABLE, T + 600)!;
    expect(after.phase).toBe('settled');
    expect(after.spinKey).toBe(`1:${foldOf(a).rounds[0].pocket}`);
    expect(wheel.spins).toEqual([]);
    // What comes next spins, as it would have.
    const bob2 = kit.slip(BOB, 2, [red(10)]);
    const close2 = kit.close(BOB, 2, close.hash, [bob2]);
    clockOf(b, T + 800);
    putIn(b, [[bob2.key, bob2.rec], [close2.key, close2.rec], [kit.reveal(2, BOB.pid).key, kit.reveal(2, BOB.pid).rec]]);
    frameAt(T + 1_000);
    expect(wheel.spins).toEqual([[foldOf(b).rounds[1].pocket!, 2 * 7919 + 13]]);
  });

  it('spins again for a round rewritten back to the pocket it first showed, with its notice; not for a round showing again when a later one is undone', () => {
    switchOn(a);
    at(a, T0);
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    const wheel = fakeTable();
    const t = atTable(a);
    const frameAt = (T: number): void => {
      at(a, T);
      a.session.casinoTablesFrame(1 / 60, new Map([[TABLE, wheel.h]]));
      t.update();
    };
    frameAt(T0);
    const [W, L] = a.fold.dutyRank('close', CTX, 1, BOB.pub) < a.fold.dutyRank('close', CTX, 1, CAT.pub) ? [BOB, CAT] : [CAT, BOB];
    const sw = kit.slip(W, 1, [red(10)]);
    const sl = kit.slip(L, 1, [black(10)]);
    put(a, T0 + 500, sw, sl);
    for (let T = T0 + 500; T <= T0 + 19_000; T += STEP) frameAt(T);
    // L's close and seed: round 1 shows pocket A.
    const cl = kit.close(L, 1, SID, [sl]);
    put(a, T0 + 19_000, cl, kit.reveal(1, L.pid));
    for (let T = T0 + 19_000; T <= T0 + 19_400; T += STEP) frameAt(T);
    const A = foldOf(a).rounds[0].pocket!;
    // W's close (it outranks) and seed: rewritten to pocket B, spun again.
    const cw = kit.close(W, 1, SID, [sw, sl]);
    put(a, T0 + 19_600, cw, kit.reveal(1, W.pid));
    for (let T = T0 + 19_600; T <= T0 + 20_000; T += STEP) frameAt(T);
    const B = foldOf(a).rounds[0].pocket!;
    expect(B).not.toBe(A);
    expect(t.flash()).toBe('ROUND 1 WAS REWRITTEN');
    expect(wheel.spins).toEqual([[A, 7919 + 13], [B, 7919 + 13]]);
    // W's close is deleted (a peer's delete): round 1 is L's again, pocket A.
    at(a, T0 + 20_200);
    t.key('c'); // (another notice, so the next one is told afresh)
    expect(t.flash()).toBe('NO BETS OF YOURS ON THE TABLE');
    deleteIn(a, [cw.key]);
    for (let T = T0 + 20_200; T <= T0 + 20_600; T += STEP) frameAt(T);
    expect(foldOf(a).rounds[0]).toMatchObject({ close: cl.hash, pocket: A });
    expect(t.flash()).toBe('ROUND 1 WAS REWRITTEN');
    expect(wheel.spins).toEqual([[A, 7919 + 13], [B, 7919 + 13], [A, 7919 + 13]]);
    // Round 2 decided on it, then undone (its close deleted): round 1's
    // result shows again, its pocket the one last spun, and nothing spins.
    const s2 = kit.slip(L, 2, [red(10)]);
    const c2 = kit.close(L, 2, cl.hash, [s2]);
    put(a, T0 + 40_000, s2, c2, kit.reveal(2, L.pid));
    for (let T = T0 + 40_000; T <= T0 + 40_400; T += STEP) frameAt(T);
    expect(foldOf(a).rounds[1]).toMatchObject({ decided: 'reveals' });
    expect(wheel.spins).toHaveLength(4);
    deleteIn(a, [c2.key]);
    for (let T = T0 + 40_600; T <= T0 + 41_000; T += STEP) frameAt(T);
    expect(a.table.readComputedRoulette(TABLE)!.spinKey).toBe(`1:${A}`);
    expect(wheel.spins).toHaveLength(4);
    t.unmount();
  });
});

describe("the felt's print and the number screen", () => {
  for (const game of ['roulette', 'craps'] as const) {
    it(`${game}: turn to the side their player stands at, for as long as they are at the table`, () => {
      const stands = a.furniture.FURNITURE_DEFS[game === 'craps' ? 'craps-table' : 'roulette-table'].stands!;
      const { h } = fakeTable();
      let toward: { x: number; z: number } | null = { x: 9, z: 9 };
      const table = new Proxy(h, {
        get: (at, key) => (key === 'turnTo' ? (to: typeof toward) => { toward = to; } : Reflect.get(at, key)),
      });
      const sides = new Set<string>();
      for (const stand of [...stands.keys(), null]) {
        const ui = a.session.createCasinoTableUI({ itemId: TABLE, game, isHouse: () => false, stand, visual: table });
        ui.mount(new FakeEl() as unknown as HTMLElement);
        if (stand === null) {
          expect(toward).toBeNull();
        } else {
          const { x, z } = stands[stand].stand;
          const side = Math.abs(z) <= table.halfZ ? { x: Math.sign(x), z: 0 } : { x: 0, z: Math.sign(z) };
          expect(toward, `stand ${stand}`).toEqual(side);
          sides.add(JSON.stringify(side));
        }
        ui.unmount();
        expect(toward).toBeNull();
      }
      expect(sides.size).toBeGreaterThan(2); // both long sides and an end
    });
  }
});

describe('a felt at a computed table, refused', () => {
  it('NOT ENOUGH CHIPS when the felt held back to go is more than the chips left', () => {
    switchOn(a);
    at(a, T0);
    a.casino.cashOutChips(a.pid, 990); // 10 left
    const t = atTable(a);
    t.bet('2'); // a 5
    expect(mySlips(a).map((s) => s.b.length)).toEqual([1]);
    expect(a.casino.readChips(a.pid)).toBe(5);
    at(a, T0 + 100);
    t.key('Enter'); // another 5: held back to go
    expect(myFelt(a)).toHaveLength(2);
    at(a, T0 + 200);
    t.key('Enter'); // a third: 15 on a felt of 10 chips
    expect(t.flash()).toBe('NOT ENOUGH CHIPS — VISIT THE CASHIER');
    expect(myFelt(a)).toHaveLength(2);
    t.unmount();
  });

  it('THE TABLE IS FULL when 31 others came while my felt waited to go', () => {
    switchOn(a);
    at(a, T0);
    const others = Array.from({ length: 31 }, (_, i) => testIdentity(`p${i}`, `player-P${i}`));
    pinOn(a, ...others);
    const slips = others.map((id) => kit.slip(id, 1, [red(1)]));
    put(a, T0, ...slips.slice(0, 30));
    const t = atTable(a);
    t.bet('1');
    at(a, T0 + 400);
    t.key('c'); // down again: my written felt is empty
    at(a, T0 + 500);
    t.key('Enter'); // held back to go
    expect(myFelt(a)).toHaveLength(1);
    put(a, T0 + 550, slips[30]);
    at(a, T0 + 600);
    t.key('Enter');
    expect(t.flash()).toBe('THE TABLE IS FULL — WAIT FOR A PLACE');
    // And a newcomer with nothing down is told before anything is tried.
    at(a, T0 + 1_000);
    a.table.tickComputedTables([TABLE], T0 + 1_000);
    t.key('c');
    at(a, T0 + 1_400);
    a.table.tickComputedTables([TABLE], T0 + 1_400);
    expect(myFelt(a)).toEqual([]);
    t.key('Enter');
    expect(t.flash()).toBe('THE TABLE IS FULL — WAIT FOR A PLACE');
    expect(mySlips(a).at(-1)!.b).toEqual([]);
    t.unmount();
  });

  it('RECONNECTING on a table switched on whose session this page has yet to get', () => {
    a.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: CTX.inc });
    at(a, T0);
    expect(a.casino.isComputedTable(TABLE)).toBe(true);
    expect(a.table.readComputedRoulette(TABLE)).toBeNull();
    const t = atTable(a);
    t.bet('1');
    expect(t.flash()).toBe(RECONNECTING);
    t.unmount();
  });

  it("warns once per table of the computed table's Friendly terms, even after the owner-run table's warning", () => {
    a.casino.writeCrapsFairnessPref(TABLE, 'rng');
    a.croupier.openBetting(TABLE, 1);
    const t = atTable(a);
    t.bet('1');
    expect(t.flash()).toBe("🤝 FRIENDLY TABLE — THE OWNER COULD STEER RESULTS · BET WITH PEOPLE YOU TRUST");
    a.casino.writeMyBets(TABLE, a.pid, 1, []);
    a.casino.transactCasino(() => a.casino.clearTableKeys(TABLE, 'local'));
    switchOn(a);
    at(a, T0 + 500);
    t.key('Enter');
    expect(t.flash()).toBe('🤝 FRIENDLY TABLE — SEEDS COME FROM THE PLAYERS ONLY · A MODIFIED GAME CAN STEER OR REWRITE A ROUND');
    at(a, T0 + 1_000);
    t.key('c');
    expect(t.flash()).toMatch(/^TAKEN DOWN/);
    t.key('Enter');
    expect(myFelt(a)).toHaveLength(1);
    expect(t.flash()).toMatch(/^TAKEN DOWN/); // not warned again
    t.unmount();
  });
});

describe("the house's switch row, pressed the wrong way round (a stale card)", () => {
  it('says nothing: a confirm on a computed table, a switch-off on an owner-run one', () => {
    a.table.setComputedTablesEnabledForTests(true);
    const t = atTable(a, { house: true, t: 'roulette-legacy' });
    t.key('0'); // (a notice to stay)
    const before = t.flash();
    t.press('computed-off');
    expect(t.flash()).toBe(before);
    expect(a.casino.isComputedTable('roulette-legacy')).toBe(false);
    switchOn(a);
    at(a, T0);
    const c = atTable(a, { house: true });
    c.key('c');
    expect(c.flash()).toBe('NO BETS OF YOURS ON THE TABLE');
    c.press('computed-confirm');
    expect(c.flash()).toBe('NO BETS OF YOURS ON THE TABLE');
    expect(a.casino.isComputedTable(TABLE)).toBe(true);
    t.unmount();
    c.unmount();
    a.table.setComputedTablesEnabledForTests(null);
  });
});

describe("the house's switch row, without the dev flag", () => {
  it('switches nothing on: no row, and a press does nothing; a computed table shows the way back, and it goes', () => {
    a.table.setComputedTablesEnabledForTests(false);
    const t = atTable(a, { house: true, t: 'roulette-legacy' });
    expect(t.card()).not.toContain('computed-');
    t.press('computed-on');
    t.press('computed-confirm');
    expect(a.casino.isComputedTable('roulette-legacy')).toBe(false);
    // A table computed already (a flagged page's switch, or a peer's
    // forgery): the house has the way back, flag or not.
    switchOn(a);
    at(a, T0);
    const c = atTable(a, { house: true });
    const card = c.card();
    expect(card).toContain("PLAYERS' TABLE · ON");
    expect(card).toContain('data-act="computed-off"');
    expect(card).not.toContain('data-act="computed-on"');
    c.press('computed-off');
    expect(c.flash()).toBe('THE OWNER RUNS THIS TABLE AGAIN FROM ITS NEXT ROUND');
    expect(a.casino.isComputedTable(TABLE)).toBe(false);
    expect(c.card()).not.toContain('computed-');
    t.unmount();
    c.unmount();
    a.table.setComputedTablesEnabledForTests(null);
  });
});

describe("the ⚙ card's flags", () => {
  it('a frozen slip that never came, counted as no stake', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    const bob = kit.slip(BOB, 1, [red(10)]);
    put(a, T0 + 500, bob);
    wait(a, T0 + 500, T0 + 19_000, t);
    const close = kit.close(BOB, 1, SID, { [BOB.pid]: bob.hash, [CAT.pid]: 'ab'.repeat(16) });
    put(a, T0 + 19_000, close, kit.reveal(1, BOB.pid));
    put(a, T0 + 19_200, kit.forfeit(BOB, 1, close.hash, [BOB.pid]));
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'forfeit', missing: [CAT.pid] });
    expect(t.card()).toContain('1 OF 2 SEEDS COUNTED · DECIDED BY A FORFEIT BY PLAYER-B · 1 FROZEN SLIP NEVER CAME (NOT STAKED)');
    t.unmount();
  });

  it('a forfeit that dropped a seed this page saw in time', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    const cat = kit.slip(CAT, 1, [black(10)]);
    put(a, T0 + 100, cat);
    const { close } = bobCloses(a, [cat], t);
    put(a, T0 + 19_200, kit.reveal(1, CAT.pid));
    put(a, T0 + 19_400, kit.reveal(1, BOB.pid), kit.forfeit(BOB, 1, close.hash, [BOB.pid]));
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'forfeit', counted: [BOB.pid] });
    expect(t.card()).toContain('🚩 A FORFEIT DROPPED A SEED THIS PAGE SAW IN TIME');
    t.unmount();
  });

  it("a frozen slip under a key that isn't its player's", () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    const forged = kit.slip(BOB, 1, [black(10)], { p: CAT.pid });
    put(a, T0 + 100, forged);
    bobCloses(a, [forged], t);
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid), kit.reveal(1, CAT.pid));
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'reveals' });
    expect(t.card()).toContain("🚩 A FROZEN SLIP'S KEY ISN'T ITS PLAYER'S");
    t.unmount();
  });

  it('a checkpoint that differs from what this page folded', () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    const cat = kit.slip(CAT, 1, [black(10)]);
    put(a, T0 + 100, cat);
    bobCloses(a, [cat], t);
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid), kit.reveal(1, CAT.pid));
    t.update();
    expect(t.card()).not.toContain('CHECKPOINT');
    const nets = Object.fromEntries(foldOf(a).nets);
    at(a, T0 + 19_400);
    trimByHand(a, BOB, { ...nets, [BOB.pid]: (nets[BOB.pid] ?? 0n) + 7n });
    t.update();
    expect(t.card()).toContain('🚩 THE CHECKPOINT DIFFERS FROM THIS PAGE BY 7 CHIPS');
    t.unmount();
  });

  it("names a forfeit's writer as text: a name with markup in it goes into the card escaped (any peer can rewrite players[pid])", async () => {
    // The room's players map is the games doc's (main.ts binds both to the room doc).
    const games = await import('./games/gamesDoc');
    games.bindGamesDoc(a.doc);
    const EVIL = '<img src=x onerror=&#97;&#108;&#101;&#114;&#116;(1)>';
    a.doc.transact(() => a.doc.getMap('players').set(BOB.pid, { keyB64: BOB.pub, name: EVIL }));
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    const mine = myNewest(a);
    const { close } = bobCloses(a, [mine], t);
    put(a, T0 + 19_200, kit.reveal(1, BOB.pid), kit.forfeit(BOB, 1, close.hash, [BOB.pid]));
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'forfeit' });
    let T = T0 + 19_200;
    for (; a.table.readComputedRoulette(TABLE, T)?.phase === 'closing'; T += STEP) at(a, T);
    at(a, T);
    t.update();
    const card = t.card();
    expect(card).toContain('DECIDED BY A FORFEIT BY &lt;IMG SRC=X ONERROR=&amp;#97;');
    expect(card).not.toMatch(/<IMG /i);
    t.unmount();
  });
});

describe("the ⚙ card's replaced flag", () => {
  /** Round 1 of W and L: L's close and seed in, the round decided, its
   *  check read; W's close of both comes later. */
  function lShown(): { W: TestIdentity; L: TestIdentity; sw: Built<SlipRec>; sl: Built<SlipRec> } {
    switchOn(a);
    at(a, T0);
    const [W, L] = a.fold.dutyRank('close', CTX, 1, BOB.pub) < a.fold.dutyRank('close', CTX, 1, CAT.pub) ? [BOB, CAT] : [CAT, BOB];
    const sw = kit.slip(W, 1, [red(10)]);
    const sl = kit.slip(L, 1, [black(10)]);
    put(a, T0 + 500, sw, sl);
    wait(a, T0 + 500, T0 + 19_000);
    put(a, T0 + 19_000, kit.close(L, 1, SID, [sl]), kit.reveal(1, L.pid));
    expect(a.table.computedRoundCheck(TABLE, T0 + 19_000)).toMatchObject({ round: 1, decided: 'reveals' });
    return { W, L, sw, sl };
  }

  it('is not raised for a close this page slept through (it cannot tell when the seeds came)', () => {
    const { W, sw, sl } = lShown();
    // No frames for over a lapse; W's close and seed come meanwhile.
    const T = T0 + 19_000 + LAPSE + 1_000;
    const cw = kit.close(W, 1, SID, [sw, sl]);
    put(a, T, cw, kit.reveal(1, W.pid));
    const check = a.table.computedRoundCheck(TABLE, T)!;
    expect(foldOf(a).rounds[0].close).toBe(cw.hash);
    expect(check.round).toBe(1);
    expect(check.replaced).toBeUndefined();
  });

  it('outlives a trim that came before the card was read again', () => {
    const { W, sw, sl } = lShown();
    put(a, T0 + 19_400, kit.close(W, 1, SID, [sw, sl]), kit.reveal(1, W.pid));
    // Read (noted), but no check asked for, before the trim lands.
    expect(a.table.computedDecidedTo(TABLE)).toBe(1);
    at(a, T0 + 19_600);
    const sid = trimByHand(a, W);
    expect(foldOf(a).rounds).toEqual([]);
    // The only verdict this page has is on L's close (1 seed of 1), not the
    // one the checkpoint kept (W's, 2 of 2): no card for round 1…
    expect(a.table.computedRoundCheck(TABLE, T0 + 19_600)).toBeNull();
    // …and the flag on the next round's.
    const s2 = kit.slip(W, 2, [red(10)]);
    put(a, T0 + 20_000, s2);
    wait(a, T0 + 20_000, T0 + 39_000);
    put(a, T0 + 39_000, kit.close(W, 2, sid, [s2]), kit.reveal(2, W.pid));
    expect(a.table.computedRoundCheck(TABLE, T0 + 39_000)).toMatchObject({ round: 2, replaced: 1 });
  });
});

describe('a page holding part of an update', () => {
  it("says nothing of a switch it reads as gone there", () => {
    switchOn(a);
    at(a, T0);
    const t = atTable(a);
    t.bet('1');
    // Another page rewrites the switch just after a write this page has yet
    // to get: the old value deleted at once, the new one parked.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(a.doc));
    const updates: Uint8Array[] = [];
    other.on('update', (u: Uint8Array) => updates.push(u));
    other.getMap('elsewhere').set('note', 1);
    other.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: CTX.inc });
    at(a, T0 + 500);
    t.key('0');
    Y.applyUpdate(a.doc, updates[1]);
    expect(a.casino.isComputedTable(TABLE)).toBe(false);
    expect(a.casino.casinoWhole(TABLE)).toBe(false);
    t.update();
    expect(t.flash()).not.toContain('TABLE SWITCHED');
    Y.applyUpdate(a.doc, updates[0]);
    expect(a.casino.isComputedTable(TABLE)).toBe(true);
    t.update();
    expect(t.flash()).not.toContain('TABLE SWITCHED');
    t.unmount();
  });
});

describe('the felt as the frame lays it', () => {
  it('shows a felt held back to go at once', () => {
    switchOn(a);
    at(a, T0);
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    const wheel = fakeTable();
    const frame = (): void => a.session.casinoTablesFrame(1 / 60, new Map([[TABLE, wheel.h]]));
    const chipsDown = (): number => (wheel.chips() as { chips: number[] }[]).reduce((n, s) => n + s.chips.length, 0);
    frame();
    const t = atTable(a);
    t.bet('1');
    frame();
    expect(chipsDown()).toBe(1);
    at(a, T0 + 100);
    t.key('Enter'); // held back to go: no write, no doc event
    expect(mySlips(a)).toHaveLength(1);
    frame();
    expect(chipsDown()).toBe(2);
    t.unmount();
  });
});

describe('the wheel when the table is switched back', () => {
  it('spins for the owner-run round 1 that follows, though a round 1 spun before the switch', () => {
    a.casino.writeCrapsFairnessPref(TABLE, 'rng');
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    const wheel = fakeTable();
    const frame = (): void => a.session.casinoTablesFrame(1 / 60, new Map([[TABLE, wheel.h]]));
    const settle = (result: number): void => {
      const s = a.casino.readTableState(TABLE)!;
      a.casino.writeTableState(TABLE, { ...s, phase: 'settled', result, resultAt: Date.now(), payouts: {} });
    };
    a.croupier.openBetting(TABLE, 1);
    frame();
    settle(7);
    frame();
    expect(wheel.spins).toEqual([[7, 7919 + 13]]);
    // To computed and back.
    expect(a.table.switchComputedOn(TABLE, 'roulette', T0)).toBe('ok');
    frame();
    at(a, T0 + 200);
    expect(a.table.switchComputedOff(TABLE, T0 + 200)).toBe('ok');
    a.croupier.openBetting(TABLE, 1);
    frame();
    settle(9);
    frame();
    expect(wheel.spins).toEqual([[7, 7919 + 13], [9, 7919 + 13]]);
    // Switched on and back while the page wasn't drawing the table: the
    // owner-run round showing as it looks again is not spun (as walking up).
    at(a, T0 + 400);
    expect(a.table.switchComputedOn(TABLE, 'roulette', T0 + 400)).toBe('ok');
    frame();
    at(a, T0 + 600);
    expect(a.table.switchComputedOff(TABLE, T0 + 600)).toBe('ok');
    a.croupier.openBetting(TABLE, 1);
    settle(11);
    frame();
    expect(wheel.spins).toHaveLength(2);
  });
});

// ── 🏠 A house table ─────────────────────────────────────────────────────────

describe('a house table (PR 5): the plaque, the ⚙ card, the status line', () => {
  /** A roulette name this build opens once the room has a house (`r`). */
  const RINC = 'r' + '5a'.repeat(12);
  const RCTX: FoldCtx = { ...CTX, inc: RINC };
  const rkit = new ComputedKit(RCTX);
  const RSID = rkit.sidAfter(null);
  const H = testHouse('owner-node');
  const FAIR = "✔ FAIR · PLAYERS' TABLE · THE HOUSE AND EVERY BETTOR ADD A SEED";
  const top = (p: Page) => p.doc.getMap('casinoComputed');
  let beats = 0;

  /** The room's deed with `owner` (page a's player unless given), its house
   *  table switched on; with `house`, the owner's node's key delegated. */
  function houseTable(opts: { house?: boolean; owner?: TestIdentity } = {}): void {
    const owner = opts.owner;
    a.doc.transact(() => a.doc.getMap('roomInfo').set('owner', owner?.pid ?? a.pid));
    switchOn(a, TABLE, RINC);
    at(a, T0);
    if (opts.house === false) return;
    const body = { v: 1 as const, h: H.pub, k: owner?.pub ?? a.pub };
    const g = owner ? owner.sign(roomSignBytes('hkey', CTX.room, '', body)) : a.keypair.signIdentity(roomSignBytes('hkey', CTX.room, '', body));
    a.doc.transact(() => top(a).set(delegationKey(H.pub), { ...body, g }));
  }
  /** A heartbeat of the house, seen at T. */
  function beat(T: number): void {
    at(a, T);
    const body = { v: 1 as const, n: ++beats, k: H.pub };
    a.doc.transact(() => top(a).set(beatKey(H.pub), { ...body, g: houseSign(H.secret, roomSignBytes('hbeat', CTX.room, '', body)) }));
  }
  /** Bob's felt and Cat's down, the house in round 1, and Bob's close at
   *  T0 + 19 s naming its commitment; the house heard just before, unless
   *  `heard` is false. */
  function fairClose(t: AtTable, heard = true) {
    const join = rkit.houseJoin(H, 1);
    const bob = rkit.slip(BOB, 1, [red(10)]);
    const cat = rkit.slip(CAT, 1, [black(10)]);
    put(a, T0 + 500, join, bob, cat);
    wait(a, T0 + 500, T0 + 18_800, t);
    if (heard) beat(T0 + 18_800);
    const close = rkit.close(BOB, 1, RSID, [bob, cat], join.rec.c);
    put(a, T0 + 19_000, close);
    t.update();
    return { join, bob, cat, close };
  }

  it("the plaque and the card: no house, the house offline, heard and not in yet, in; the owner's FAIRNESS, Friendly once the house steps down", () => {
    houseTable({ house: false });
    const t = atTable(a, { house: true });
    t.update();
    expect(t.plaque()).toBe("PLAYERS' TABLE · NO OPERATOR · SEEDS FROM THE PLAYERS");
    expect(t.card()).toContain('THE HOUSE · NOT SET UP · YOUR NODE ADDS IT WHEN IT RUNS THIS ROOM');
    expect(t.card()).not.toContain('FAIRNESS');
    houseTable();
    t.update();
    expect(t.plaque()).toBe("PLAYERS' TABLE · FRIENDLY · THE HOUSE IS OFFLINE");
    expect(t.card()).toContain('THE HOUSE · OFFLINE · ROUNDS RUN FRIENDLY');
    beat(T0 + 100);
    t.update();
    expect(t.plaque()).toBe("PLAYERS' TABLE · FRIENDLY THIS ROUND · THE HOUSE JOINS THE NEXT");
    expect(t.card()).toContain('THE HOUSE · ONLINE');
    expect(t.card()).toContain("THE WHEEL SPINS ONCE THE BETTORS' SEEDS ARE IN ·");
    put(a, T0 + 200, rkit.houseJoin(H, 1));
    t.update();
    expect(a.session.fairnessBadge(TABLE, 'roulette')).toEqual({ text: FAIR, color: '#7CF5B0', fair: true });
    expect(t.plaque()).toBe(FAIR);
    expect(t.card()).toContain("THE WHEEL SPINS ONCE THE BETTORS' SEEDS AND THE HOUSE'S ARE IN");
    // A bet at a Fair round: no Friendly warning.
    t.bet('1');
    expect(mySlips(a)).toHaveLength(1);
    expect(t.said()).not.toContain('FRIENDLY');
    // The owner sets the table Friendly: from the next round on.
    expect(t.card()).toContain('>FAIR WHILE THE HOUSE IS ONLINE</button>');
    expect(t.card()).not.toContain('THE NEW SETTING STARTS');
    t.press('house-fair');
    expect(a.casino.readFairSetting(TABLE)).toBe('friendly');
    expect(t.card()).toContain('>FRIENDLY</button>');
    expect(t.card()).toContain('THE NEW SETTING STARTS WITH THE NEXT ROUND');
    expect(t.plaque()).toBe(FAIR);
    // The house steps down from round 1 (its seed out: nothing may name it).
    put(a, T0 + 400, rkit.houseReveal(H, 1, [], [], { c: null }));
    t.update();
    expect(t.plaque()).toBe("PLAYERS' TABLE · FRIENDLY · THE OWNER CHOSE NO HOUSE SEED");
    expect(t.card()).not.toContain('THE NEW SETTING STARTS');
    // And back to Fair.
    t.press('house-fair');
    expect(a.casino.readFairSetting(TABLE)).toBe('fair');
    t.unmount();
  });

  it("the table's own plaque reads as the line does: Friendly before the house is in the round, Fair once it is, Friendly once it steps down", () => {
    houseTable();
    if (!a.furniture.FURNITURE.some((i) => i.id === TABLE)) {
      a.furniture.FURNITURE.push({ id: TABLE, kind: 'roulette-table', pos: { x: 0, z: 0 }, rot: 0, movable: true });
    }
    const wheel = fakeTable();
    const frame = (T: number): void => {
      at(a, T);
      a.session.casinoTablesFrame(1 / 60, new Map([[TABLE, wheel.h]]));
    };
    beat(T0 + 100);
    frame(T0 + 100);
    expect(a.session.fairnessBadge(TABLE, 'roulette').fair).toBe(false);
    expect(wheel.fair()).toBe(false);
    put(a, T0 + 200, rkit.houseJoin(H, 1));
    frame(T0 + 200);
    expect(a.session.fairnessBadge(TABLE, 'roulette').fair).toBe(true);
    expect(wheel.fair()).toBe(true);
    put(a, T0 + 400, rkit.houseReveal(H, 1, [], [], { c: null }));
    frame(T0 + 400);
    expect(a.session.fairnessBadge(TABLE, 'roulette').fair).toBe(false);
    expect(wheel.fair()).toBe(false);
  });

  it("the setting is a line on anyone else's card, and a press there sets nothing", () => {
    pinOn(a, BOB);
    houseTable({ owner: BOB });
    beat(T0 + 100);
    const t = atTable(a, { house: true });
    t.update();
    expect(a.casino.houseSetUp()).toBe(true);
    expect(t.card()).toContain('THE HOUSE · ONLINE');
    expect(t.card()).toContain('>FAIR WHILE THE HOUSE IS ONLINE</span>');
    expect(t.card()).not.toContain('data-act="house-fair"');
    t.press('house-fair');
    expect(a.casino.readFairSetting(TABLE)).toBe('fair');
    expect(t.said()).toBe("ONLY THE ROOM'S OWNER SETS THE HOUSE");
    t.unmount();
  });

  it("a Fair round closed: the bettors' seeds, then WAITING FOR THE HOUSE'S SEED; its reveal decides it, counting its seed", () => {
    houseTable();
    const t = atTable(a);
    const { bob, cat, close } = fairClose(t);
    expect(t.plaque()).toBe(FAIR);
    expect(t.status()).toBe('✋ NO MORE BETS — WAITING FOR SEEDS');
    put(a, T0 + 19_200, rkit.reveal(1, BOB.pid));
    t.update();
    expect(t.status()).toBe('✋ NO MORE BETS — WAITING FOR SEEDS');
    put(a, T0 + 19_400, rkit.reveal(1, CAT.pid));
    t.update();
    expect(foldOf(a).tip).toMatchObject({ decided: null });
    expect(t.status()).toBe("✋ NO MORE BETS — WAITING FOR THE HOUSE'S SEED");
    put(a, T0 + 20_000, rkit.houseReveal(H, 1, [close.hash], [bob.hash, cat.hash]));
    t.update();
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'house', counted: [BOB.pid, CAT.pid].sort() });
    const card = t.card();
    expect(card).toContain("🔓 LAST SPIN · ROUND 1 · 2 OF 2 SEEDS + THE HOUSE'S · DECIDED BY THE HOUSE'S REVEAL");
    expect(card).not.toContain('🚩');
    expect(a.table.computedRoundCheck(TABLE)).toMatchObject({ decided: 'house', fair: true, houseDropped: [], houseVoid: false });
    // The next round names the commitment the reveal carried: Fair from its start.
    expect(t.plaque()).toBe(FAIR);
    t.unmount();
  });

  it('the house unheard at a Fair close: the offline line, then the void the card names', () => {
    houseTable();
    beat(T0 + 100);
    const t = atTable(a);
    const { close } = fairClose(t, false);
    expect(a.casino.houseOnline()).toBe(false);
    expect(t.status()).toBe('⚠ THE HOUSE WENT OFFLINE · THIS ROUND GOES VOID UNLESS IT COMES BACK · THEN THE TABLE RUNS FRIENDLY');
    put(a, T0 + 34_000, rkit.abandon(BOB, 1, close.hash));
    t.update();
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'void' });
    expect(t.card()).toContain('THE HOUSE NEVER REVEALED ITS SEED · VOID');
    expect(a.table.computedRoundCheck(TABLE)).toMatchObject({ fair: true, houseVoid: true, houseWaited: [] });
    expect(t.plaque()).toBe("PLAYERS' TABLE · FRIENDLY · THE HOUSE IS OFFLINE");
    t.unmount();
  });

  it("an abandon voids a round whose house reveal waits on a seed this page never had: the card says the house revealed, and whose seed it counted", () => {
    houseTable();
    const t = atTable(a);
    const { bob, cat, close } = fairClose(t);
    put(a, T0 + 19_200, rkit.reveal(1, BOB.pid));
    put(a, T0 + 19_400, rkit.houseReveal(H, 1, [close.hash], [bob.hash, cat.hash]));
    t.update();
    expect(foldOf(a).tip).toMatchObject({ decided: null, houseWaits: [CAT.pid] });
    put(a, T0 + 50_000, rkit.abandon(BOB, 1, close.hash));
    t.update();
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'void', houseWaits: [CAT.pid] });
    expect(a.table.computedRoundCheck(TABLE)).toMatchObject({ fair: true, houseVoid: false, houseWaited: [CAT.pid] });
    const card = t.card();
    expect(card).not.toContain('THE HOUSE NEVER REVEALED ITS SEED');
    expect(card).toContain('THE HOUSE REVEALED ITS SEED · IT COUNTED A SEED FROM ');
    expect(card).toContain(' THAT NEVER CAME HERE · VOID');
    t.unmount();
  });

  it('flags a house reveal that left out a seed this page saw in time, before the reveal', () => {
    houseTable();
    const t = atTable(a);
    const { bob, close } = fairClose(t);
    put(a, T0 + 19_200, rkit.reveal(1, BOB.pid), rkit.reveal(1, CAT.pid));
    put(a, T0 + 19_400, rkit.houseReveal(H, 1, [close.hash], [bob.hash]));
    t.update();
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'house', counted: [BOB.pid] });
    expect(t.card()).toContain("1 OF 2 SEEDS + THE HOUSE'S");
    expect(t.card()).toContain('🚩 THE HOUSE LEFT OUT A SEED THIS PAGE SAW IN TIME');
    expect(a.table.computedRoundCheck(TABLE)?.houseDropped).toEqual([CAT.pid]);
    t.unmount();
  });

  it("but not a seed this page saw only after the house's reveal", () => {
    houseTable();
    const t = atTable(a);
    const { bob, close } = fairClose(t);
    put(a, T0 + 19_200, rkit.reveal(1, BOB.pid), rkit.houseReveal(H, 1, [close.hash], [bob.hash]));
    put(a, T0 + 19_400, rkit.reveal(1, CAT.pid));
    t.update();
    expect(foldOf(a).rounds[0]).toMatchObject({ decided: 'house', counted: [BOB.pid] });
    expect(t.card()).not.toContain('🚩');
    expect(a.table.computedRoundCheck(TABLE)?.houseDropped).toEqual([]);
    t.unmount();
  });

  // ── 🔒 The owner's FAIR ONLY press and the way back (PR 6c-4c, second half) ──

  /** Page a's node is the room's house and says it runs FAIR ONLY games; the house heard. */
  function offered(): void {
    houseTable();
    a.table.setLocalHouse(H.pub);
    a.table.setLocalHouseFold({ letters: 'rdpq', rv: [FAIR_ONLY_RV] });
    beat(T0 + 100);
    at(a, T0 + 200);
  }

  it('FAIR ONLY is offered under FAIRNESS only on the page it is offered to: the deed holder whose node is the house and runs such games', () => {
    houseTable();
    beat(T0 + 100);
    const t = atTable(a, { house: true });
    t.update();
    expect(t.card()).toContain('data-act="house-fair"');
    expect(t.card()).not.toContain('data-act="fair-only-on"');
    // (a press with no row does nothing)
    t.press('fair-only-on');
    t.press('fair-only-confirm');
    expect(a.casino.computedIncOf(TABLE)).toBe(RINC);
    expect(t.said()).not.toContain('NODE');
    // The node is the house, but does not say it runs FAIR ONLY games.
    a.table.setLocalHouse(H.pub);
    at(a, T0 + 200);
    t.update();
    expect(a.table.fairOnlyOfferRefusal()).toBe('no-engine');
    expect(t.card()).not.toContain('data-act="fair-only-on"');
    // It says so: the open card gains the row at the next frame.
    a.table.setLocalHouseFold({ letters: 'rdpq', rv: [FAIR_ONLY_RV] });
    at(a, T0 + 400);
    t.update();
    expect(t.card()).toContain('>SET FAIR ONLY</button>');
    expect(t.card()).toContain('FAIR ONLY · THE TABLE WAITS FOR THE HOUSE');
    t.unmount();
    // A guest's card never has it.
    const g = atTable(a, { house: false });
    g.update();
    expect(g.card()).not.toContain('data-act="fair-only-on"');
    g.press('fair-only-on');
    expect(g.card()).not.toContain('data-act="fair-only-confirm"');
    g.unmount();
  });

  it('the press asks first; CANCEL leaves the house table, CONFIRM opens the game, and the card is the FAIR ONLY one with the way back and no players\' switch', () => {
    offered();
    const t = atTable(a, { house: true });
    t.update();
    t.press('fair-only-on');
    expect(a.casino.computedIncOf(TABLE)).toBe(RINC);
    expect(t.card()).toContain("FAIR ONLY: EVERY ROUND TAKES THE HOUSE'S SEED · WHILE THE HOUSE IS AWAY THE TABLE WAITS");
    expect(t.card()).toContain('BETS ON THE FELT GO BACK TO THEIR PLAYERS');
    expect(t.card()).toContain("PLAYERS ON OLDER BUILDS DON'T SEE THIS TABLE");
    expect(t.card()).not.toContain('data-act="fair-only-on"');
    t.press('fair-only-cancel');
    expect(t.card()).toContain('data-act="fair-only-on"');
    expect(t.card()).not.toContain('data-act="fair-only-confirm"');
    // (a confirm with no question up does nothing)
    t.press('fair-only-confirm');
    expect(a.casino.computedIncOf(TABLE)).toBe(RINC);
    // Another press of the card drops the question.
    t.press('fair-only-on');
    t.press('house-fair');
    expect(t.card()).not.toContain('data-act="fair-only-confirm"');
    t.press('house-fair');
    t.press('fair-only-on');
    t.press('fair-only-confirm');
    const inc = a.casino.computedIncOf(TABLE)!;
    expect(inc[0]).toBe('p');
    expect(t.said()).toBe('THIS TABLE IS FAIR ONLY NOW · IT WAITS FOR THE HOUSE');
    at(a, T0 + 400);
    t.update();
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ inc, mine: true, ended: false });
    expect(t.card()).toContain('FAIRNESS · FAIR ONLY · THE TABLE WAITS FOR THE HOUSE');
    expect(t.card()).toContain('>END FAIR ONLY · BACK TO THE OWNER</button>');
    expect(t.card()).not.toContain('data-act="computed-off"');
    expect(t.card()).not.toContain('data-act="house-fair"');
    expect(t.card()).not.toContain('data-act="fair-only-on"');
    // (the players' switch has no row there: its press does nothing)
    t.press('computed-off');
    expect(a.casino.computedIncOf(TABLE)).toBe(inc);
    expect(t.said()).toBe('THIS TABLE IS FAIR ONLY NOW · IT WAITS FOR THE HOUSE');
    expect(a.doc.getMap('casino').get(`cfg:computed:${TABLE}`)).toMatchObject({ inc });
    t.unmount();
  });

  it('the way back ends the game at once when no round is in flight: the table is the owner\'s again', () => {
    offered();
    const t = atTable(a, { house: true });
    t.update();
    t.press('fair-only-on');
    t.press('fair-only-confirm');
    const inc = a.casino.computedIncOf(TABLE)!;
    at(a, T0 + 400);
    t.update();
    t.press('fair-only-off');
    expect(t.said()).toBe('THIS FAIR ONLY GAME HAS ENDED · THE OWNER RUNS THIS TABLE AGAIN');
    expect(a.casino.computedResolutionOf(TABLE, inc)).toMatchObject({ live: false });
    expect(a.casino.isComputedTable(TABLE)).toBe(false);
    at(a, T0 + 600);
    t.update();
    expect(t.card()).not.toContain('data-act="fair-only-off"');
    expect(t.card()).not.toContain('FAIR ONLY · THIS GAME HAS ENDED');
    t.unmount();
  });

  it('a game another key holds has no way back on this page\'s card', () => {
    pinOn(a, FO_OWNER);
    a.doc.transact(() => a.doc.getMap('roomInfo').set('owner', FO_OWNER.pid));
    const G = { room: PAGE_ROOM, t: TABLE, inc: faironlyInc('p', PAGE_ROOM, TABLE, FO_NAME) };
    const root = rootOf(G, 'p', { dl: delegation(FO_OWNER, FO_HOUSE.pub, PAGE_ROOM) });
    a.doc.transact(() => {
      top(a).set(root.key, root.value);
      top(a).set(`ses:${TABLE}:${G.inc}:${nextSid3(G, root.value)}`, new Y.Map());
    });
    at(a, T0);
    const t = atTable(a, { house: true });
    t.update();
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ mine: false });
    expect(t.card()).toContain('FAIRNESS · FAIR ONLY');
    expect(t.card()).not.toContain('data-act="fair-only-off"');
    t.press('fair-only-off');
    expect(a.casino.computedResolutionOf(TABLE, G.inc)).toMatchObject({ live: true, fin: null });
    // (with no row there, the press says nothing either)
    expect(t.said()).not.toContain('HOLDER');
    t.unmount();
    // (nor on the card of a page that does not run the room)
    const g = atTable(a, { house: false });
    g.update();
    expect(g.card()).toContain('FAIRNESS · FAIR ONLY');
    expect(g.card()).not.toContain('data-act="fair-only-off"');
    g.press('fair-only-off');
    expect(a.casino.computedResolutionOf(TABLE, G.inc)).toMatchObject({ live: true, fin: null });
    g.unmount();
  });

  it('the holder of a game whose room went to another (a deed that moved without the game) still has the way back, and nothing else of the owner\'s', () => {
    offered();
    const t = atTable(a, { house: true });
    t.update();
    t.press('fair-only-on');
    t.press('fair-only-confirm');
    const inc = a.casino.computedIncOf(TABLE)!;
    t.unmount();
    // The deed goes to Bob with no transfer of the game: this page runs the room no more.
    pinOn(a, BOB);
    a.doc.transact(() => a.doc.getMap('roomInfo').set('owner', BOB.pid));
    at(a, T0 + 400);
    expect(a.casino.computedResolutionOf(TABLE, inc)).toMatchObject({ live: true, holder: a.pub });
    const s = atTable(a, { house: false });
    s.update();
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ inc, mine: true });
    expect(s.card()).toContain('data-act="fair-only-off"');
    expect(s.card()).not.toContain('data-act="fair-only-on"');
    // (the owner's other presses stay the owner's)
    s.press('house-fair');
    expect(s.said()).not.toContain('ONLY THE ROOM');
    s.press('fair-only-on');
    expect(s.card()).not.toContain('data-act="fair-only-confirm"');
    s.press('fair-only-off');
    expect(s.said()).toBe('THIS FAIR ONLY GAME HAS ENDED · THE OWNER RUNS THIS TABLE AGAIN');
    expect(a.casino.computedResolutionOf(TABLE, inc)).toMatchObject({ live: false });
    s.unmount();
  });

  it('closing the card takes the question back, and at craps the warning: reopened, SET FAIR ONLY asks again and END warns again', () => {
    offered();
    const t = atTable(a, { house: true });
    t.update();
    t.press('fair-only-on');
    expect(t.card()).toContain('data-act="fair-only-confirm"');
    t.press('close');
    expect(t.card()).toContain('data-act="fair-only-on"');
    expect(t.card()).not.toContain('data-act="fair-only-confirm"');
    t.press('fair-only-confirm');
    expect(a.casino.computedIncOf(TABLE)).toBe(RINC);
    t.unmount();
  });

  it('at craps with a contract bet riding the way back warns first; the next press of it hands the bet back and ends the game, and any other press between takes the warning back', () => {
    // A craps game this page's key holds, counted from a house's checkpoint: the point is 6 and this player's pass rides.
    const name = { ...FO_NAME, ok: a.pub };
    const Q = { room: PAGE_ROOM, t: TABLE, inc: faironlyInc('q', PAGE_ROOM, TABLE, name) };
    const body = { v: 1 as const, h: FO_HOUSE.pub, k: a.pub };
    const dl = { ...body, g: a.keypair.signIdentity(roomSignBytes('hkey', PAGE_ROOM, '', body)) };
    const qroot = sealCk(Q, { v: 1, ...name, b: 'g', u: 0, l: NO_CLOSE, n: {}, s: { p: 0, w: {} }, dl, k: a.pub } as never, a.keypair.signIdentity);
    const trim = trimOf(Q, 'q', { ok: a.pub, b: nextSid3(Q, qroot.value), n: {}, s: { p: 6, w: { [a.pid]: [{ type: 'pass', amount: 10 }] } }, dl });
    a.doc.transact(() => a.doc.getMap('roomInfo').set('owner', a.pid));
    a.doc.transact(() => {
      top(a).set(qroot.key, qroot.value);
      top(a).set(trim.key, trim.value);
      top(a).set(`ses:${TABLE}:${Q.inc}:${nextSid3(Q, trim.value)}`, new Y.Map());
    });
    at(a, T0);
    const t = atTable(a, { game: 'craps', house: true });
    t.update();
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ inc: Q.inc, mine: true, ended: false });
    expect(t.card()).toContain('data-act="fair-only-off"');
    t.press('fair-only-off');
    expect(t.said()).toBe('PASS LINE AND COME BETS STILL RIDE — PRESS AGAIN TO HAND THEM BACK AND SWITCH');
    expect(a.casino.computedResolutionOf(TABLE, Q.inc)).toMatchObject({ live: true, fin: null });
    // Another press between: the warning is given again.
    t.press('fair-only-cancel');
    t.press('fair-only-off');
    expect(a.casino.computedResolutionOf(TABLE, Q.inc)).toMatchObject({ live: true, fin: null });
    // The card closed and opened again between: warned again too.
    t.press('close');
    t.press('fair-only-off');
    expect(t.said()).toBe('PASS LINE AND COME BETS STILL RIDE — PRESS AGAIN TO HAND THEM BACK AND SWITCH');
    expect(a.casino.computedResolutionOf(TABLE, Q.inc)).toMatchObject({ live: true, fin: null });
    t.press('fair-only-off');
    expect(t.said()).toBe('THIS FAIR ONLY GAME HAS ENDED · THE OWNER RUNS THIS TABLE AGAIN');
    expect(a.casino.computedResolutionOf(TABLE, Q.inc)).toMatchObject({ live: false });
  });

  it('SET FAIR ONLY at a craps house table with a contract bet riding: CONFIRM warns and keeps the question, CANCEL or closing the card takes the warning back, and the next CONFIRM after a warning hands the bet back and opens the game', () => {
    const DINC = 'd' + '5a'.repeat(12);
    const DCTX: FoldCtx = { room: PAGE_ROOM, t: TABLE, inc: DINC };
    const REF = { id: TABLE, game: 'craps' as const };
    a.doc.transact(() => a.doc.getMap('roomInfo').set('owner', a.pid));
    switchOn(a, TABLE, DINC);
    at(a, T0);
    const body = { v: 1 as const, h: H.pub, k: a.pub };
    a.doc.transact(() => top(a).set(delegationKey(H.pub), { ...body, g: a.keypair.signIdentity(roomSignBytes('hkey', PAGE_ROOM, '', body)) }));
    a.table.setLocalHouse(H.pub);
    a.table.setLocalHouseFold({ letters: 'rdpq', rv: [FAIR_ONLY_RV] });
    beat(T0 + 100);
    // Set Friendly, the player's seed alone decides the roll: a 6 on the come-out, and the pass rides on the point.
    expect(a.table.setComputedFairness(TABLE, 'friendly', at(a, T0 + 100))).toBe('ok');
    standAt(a, 1, TABLE);
    rigRoll([a], 1, 6, [], DCTX);
    expect(crapsBet(a, [{ type: 'pass', amount: 10 }], T0 + 200, TABLE)).toBe('ok');
    const heard = (T: number): void => { if ((T - T0) % 5_000 === 0) beat(T); };
    const decided = (): boolean => a.casino.computedFoldOf(TABLE)?.rounds[0]?.decided === 'reveals';
    const decidedAt = run([a], T0 + 300, T0 + 60_000, { tables: [REF], each: heard, until: decided });
    expect((a.casino.computedFoldOf(TABLE)!.carry as { p: number }).p).toBe(6);
    const shown = a.table.readComputedCraps(TABLE, clockOf(a, decidedAt))!.resultAt + a.croupier.CRAPS_SHOW_MS + STEP;
    const T = run([a], decidedAt + 100, shown, { tables: [REF], each: heard });
    beat(T);
    expect(a.casino.readChips(a.pid)).toBe(990);
    const t = atTable(a, { game: 'craps', house: true });
    t.update();
    const WARN = 'PASS LINE AND COME BETS STILL RIDE — PRESS AGAIN TO HAND THEM BACK AND SWITCH';
    t.press('fair-only-on');
    t.press('fair-only-confirm');
    expect(t.said()).toBe(WARN);
    expect(a.casino.computedIncOf(TABLE)).toBe(DINC);
    expect(t.card()).toContain('data-act="fair-only-confirm"');
    // CANCEL takes the warning back with the question.
    t.press('fair-only-cancel');
    t.press('fair-only-on');
    t.press('fair-only-confirm');
    expect(a.casino.computedIncOf(TABLE)).toBe(DINC);
    // So does closing the card.
    t.press('close');
    t.press('fair-only-on');
    t.press('fair-only-confirm');
    expect(t.said()).toBe(WARN);
    expect(a.casino.computedIncOf(TABLE)).toBe(DINC);
    // The warning is for the table as it stood: switched off and on past the card (the bet back), with a pass
    // riding on a new point there, CONFIRM warns again.
    expect(a.table.switchComputedOff(TABLE, at(a, T + 200), true)).toBe('ok');
    expect(a.casino.readChips(a.pid)).toBe(1_000);
    expect(a.table.switchComputedOn(TABLE, 'craps', at(a, T + 400))).toBe('ok');
    const again = a.casino.computedIncOf(TABLE)!;
    expect(again[0]).toBe('d');
    expect(again).not.toBe(DINC);
    rigRoll([a], 1, 6, [], { ...DCTX, inc: again });
    expect(crapsBet(a, [{ type: 'pass', amount: 10 }], T + 600, TABLE)).toBe('ok');
    const T2 = run([a], T + 700, T + 60_000, { tables: [REF], each: heard, until: decided });
    expect((a.casino.computedFoldOf(TABLE)!.carry as { p: number }).p).toBe(6);
    const shown2 = a.table.readComputedCraps(TABLE, clockOf(a, T2))!.resultAt + a.croupier.CRAPS_SHOW_MS + STEP;
    beat(run([a], T2 + 100, shown2, { tables: [REF], each: heard }));
    t.update();
    expect(t.card()).toContain('data-act="fair-only-confirm"');
    t.press('fair-only-confirm');
    expect(t.said()).toBe(WARN);
    expect(a.casino.computedIncOf(TABLE)).toBe(again);
    // Warned, the next CONFIRM goes: the bet is back and the game open.
    t.press('fair-only-confirm');
    expect(t.said()).toBe('THIS TABLE IS FAIR ONLY NOW · IT WAITS FOR THE HOUSE');
    expect(a.casino.computedIncOf(TABLE)![0]).toBe('q');
    expect(a.casino.readChips(a.pid)).toBe(1_000);
  });

  it('the way back\'s warning holds for the game it was given at: ended elsewhere and another opened with a bet riding, END warns again', () => {
    const body = { v: 1 as const, h: FO_HOUSE.pub, k: a.pub };
    const dl = { ...body, g: a.keypair.signIdentity(roomSignBytes('hkey', PAGE_ROOM, '', body)) };
    const riding = { p: 6, w: { [a.pid]: [{ type: 'pass', amount: 10 }] } };
    /** A craps game this page's key holds, counted from a house's checkpoint with this player's pass riding. */
    const gameOf = (j: string) => {
      const name = { ...FO_NAME, ok: a.pub, j };
      const Q = { room: PAGE_ROOM, t: TABLE, inc: faironlyInc('q', PAGE_ROOM, TABLE, name) };
      const qroot = sealCk(Q, { v: 1, ...name, b: 'g', u: 0, l: NO_CLOSE, n: {}, s: { p: 0, w: {} }, dl, k: a.pub } as never, a.keypair.signIdentity);
      const trim = trimOf(Q, 'q', { ok: a.pub, j, b: nextSid3(Q, qroot.value), n: {}, s: riding, dl });
      return { Q, qroot, trim };
    };
    const open = (g: ReturnType<typeof gameOf>): void => a.doc.transact(() => {
      top(a).set(g.qroot.key, g.qroot.value);
      top(a).set(g.trim.key, g.trim.value);
      top(a).set(`ses:${TABLE}:${g.Q.inc}:${nextSid3(g.Q, g.trim.value)}`, new Y.Map());
    });
    a.doc.transact(() => a.doc.getMap('roomInfo').set('owner', a.pid));
    const first = gameOf('0123456789abcdef');
    open(first);
    at(a, T0);
    const t = atTable(a, { game: 'craps', house: true });
    t.update();
    const WARN = 'PASS LINE AND COME BETS STILL RIDE — PRESS AGAIN TO HAND THEM BACK AND SWITCH';
    t.press('fair-only-off');
    expect(t.said()).toBe(WARN);
    // Another page of this key ends that game, its riders handed back (the same write, made past the card), and
    // opens another, a pass riding there too.
    expect(a.table.switchFairOnlyOff(TABLE, 'craps', at(a, T0 + 100), true)).toBe('ok');
    const second = gameOf('fedcba9876543210');
    open(second);
    at(a, T0 + 200);
    t.update();
    expect(a.casino.computedResolutionOf(TABLE, first.Q.inc)).toMatchObject({ live: false });
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ inc: second.Q.inc, mine: true, ended: false });
    t.press('fair-only-off');
    expect(t.said()).toBe(WARN);
    expect(a.casino.computedResolutionOf(TABLE, second.Q.inc)).toMatchObject({ live: true, fin: null });
    t.press('fair-only-off');
    expect(a.casino.computedResolutionOf(TABLE, second.Q.inc)).toMatchObject({ live: false });
  });

  it('a refusal is said in words and leaves the house table as it was: the house away at the confirm', () => {
    offered();
    const t = atTable(a, { house: true });
    t.update();
    t.press('fair-only-on');
    // The house falls silent before the confirm.
    wait(a, T0 + 400, T0 + 200 + HOUSE_HEARD_MS + 2 * STEP, t);
    expect(a.casino.houseOnline()).toBe(false);
    t.press('fair-only-confirm');
    expect(t.said()).toBe('THE HOUSE IS OFFLINE · FAIR ONLY STARTS WHEN IT IS BACK');
    expect(a.casino.computedIncOf(TABLE)).toBe(RINC);
    expect(t.card()).toContain('data-act="fair-only-on"');
    t.unmount();
  });

});

describe('a FAIR ONLY table (PR 6c-4c): the plaque, the status line, the ⚙ card', () => {
  const G = { room: PAGE_ROOM, t: TABLE, inc: faironlyInc('p', PAGE_ROOM, TABLE, FO_NAME) };
  const root = rootOf(G, 'p', { dl: delegation(FO_OWNER, FO_HOUSE.pub, PAGE_ROOM) });

  /** The owner's game open at the table on page a, the owner a player of the room that holds its deed. */
  function openGame(): void {
    pinOn(a, FO_OWNER);
    a.doc.transact(() => a.doc.getMap('roomInfo').set('owner', FO_OWNER.pid));
    a.doc.transact(() => {
      const top = a.doc.getMap<unknown>('casinoComputed');
      top.set(root.key, root.value);
      top.set(`ses:${TABLE}:${G.inc}:${nextSid3(G, root.value)}`, new Y.Map());
    });
    at(a, T0);
  }

  it('while no house has joined: the plaque and the felt say the table waits, and the card names whose game it is with nothing to press and no Friendly anywhere', () => {
    openGame();
    const t = atTable(a);
    t.update();
    expect(t.plaque()).toBe('FAIR ONLY · THE TABLE WAITS FOR THE HOUSE');
    expect(a.session.fairnessBadge(TABLE, 'roulette')).toEqual({ text: 'FAIR ONLY · THE TABLE WAITS FOR THE HOUSE', color: '#F5C26B', fair: true });
    expect(t.status()).toBe('THE TABLE WAITS FOR THE HOUSE · BETS STAY ON THE FELT');
    const card = t.card();
    expect(card).toContain(`THE HOUSE OF ${FO_OWNER.pid.toUpperCase()}`);
    expect(card).toContain('THE TABLE WAITS FOR THE HOUSE · BETS STAY ON THE FELT');
    expect(card).toContain('FAIRNESS · FAIR ONLY · THE TABLE WAITS FOR THE HOUSE');
    expect(card).not.toContain('FRIENDLY');
    expect(card).not.toContain('data-act="house-fair"');
    expect(card).not.toContain('OFFLINE');
    t.unmount();
  });

  it('once a house that is heard has joined: the plaque reads Fair, the felt takes bets, and the open card is drawn again by the frame', () => {
    openGame();
    const t = atTable(a);
    t.update();
    expect(t.card()).toContain('THE TABLE WAITS FOR THE HOUSE · BETS STAY ON THE FELT');
    const gk = new ComputedKit(G);
    const join = gk.houseJoin(FO_HOUSE, 1);
    a.doc.transact(() => {
      a.casino.computedSessionForWrite(TABLE)!.set(join.key, join.rec);
    });
    // (its beat comes in after the join: a beat is counted from a key the game hears)
    const [beat, rec] = beatOf(PAGE_ROOM, FO_HOUSE, 1);
    at(a, T0 + 200);
    a.doc.transact(() => a.doc.getMap<unknown>('casinoComputed').set(beat, rec));
    at(a, T0 + 400);
    t.update();
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ waits: null });
    expect(t.plaque()).toBe('✔ FAIR ONLY · THE HOUSE AND EVERY BETTOR ADD A SEED');
    expect(t.status()).toContain('PLACE YOUR BETS');
    // (the card that was open: no press, no reopening)
    expect(t.card()).toContain('THE HOUSE IS ONLINE');
    expect(t.card()).not.toContain('BETS STAY ON THE FELT');
    t.unmount();
  });

  it("a round closed: the bettors' seeds, then the house's; with the house silent the round goes void and the table waits for it, with no Friendly round promised", () => {
    openGame();
    const t = atTable(a);
    const gk = new ComputedKit(G);
    const join = gk.houseJoin(FO_HOUSE, 1);
    const bob = gk.slip(BOB, 1, [red(10)]);
    const cat = gk.slip(CAT, 1, [black(10)]);
    put(a, T0 + 500, join, bob, cat);
    wait(a, T0 + 500, T0 + 18_800, t);
    const [beat, rec] = beatOf(PAGE_ROOM, FO_HOUSE, 1);
    at(a, T0 + 18_800);
    a.doc.transact(() => a.doc.getMap<unknown>('casinoComputed').set(beat, rec));
    put(a, T0 + 19_000, gk.close(BOB, 1, nextSid3(G, root.value), [bob, cat], join.rec.c));
    t.update();
    expect(t.plaque()).toBe('✔ FAIR ONLY · THE HOUSE AND EVERY BETTOR ADD A SEED');
    expect(t.status()).toBe('✋ NO MORE BETS — WAITING FOR SEEDS');
    put(a, T0 + 19_200, gk.reveal(1, BOB.pid), gk.reveal(1, CAT.pid));
    t.update();
    expect(foldOf(a).tip).toMatchObject({ decided: null });
    expect(t.status()).toBe("✋ NO MORE BETS — WAITING FOR THE HOUSE'S SEED");
    at(a, T0 + 18_800 + HOUSE_HEARD_MS + 400);
    t.update();
    expect(t.status()).toBe('⚠ THE HOUSE WENT OFFLINE · THIS ROUND GOES VOID UNLESS IT COMES BACK · THEN THE TABLE WAITS FOR IT');
    expect(t.card()).toContain('THE HOUSE IS NOT HEARD · THIS ROUND GOES VOID UNLESS IT COMES BACK');
    t.unmount();
  });

  it('the bets\' timer run out with no close in: the felt still says the table waits, not that seeds are awaited', () => {
    openGame();
    const t = atTable(a);
    t.bet();
    t.update();
    expect(t.status()).toBe('THE TABLE WAITS FOR THE HOUSE · BETS STAY ON THE FELT');
    wait(a, T0 + STEP, T0 + 60_000, t);
    expect(keysIn(a, 'c', 1)).toEqual([]);
    expect(t.status()).toBe('THE TABLE WAITS FOR THE HOUSE · BETS STAY ON THE FELT');
    t.unmount();
  });

  it('at craps too, with a bet down and the timer run out', () => {
    const Q = { room: PAGE_ROOM, t: 'craps-1', inc: faironlyInc('q', PAGE_ROOM, 'craps-1', FO_NAME) };
    const qroot = rootOf(Q, 'q', { dl: delegation(FO_OWNER, FO_HOUSE.pub, PAGE_ROOM) });
    a.doc.transact(() => {
      const top = a.doc.getMap<unknown>('casinoComputed');
      top.set(qroot.key, qroot.value);
      top.set(`ses:craps-1:${Q.inc}:${nextSid3(Q, qroot.value)}`, new Y.Map());
    });
    at(a, T0);
    const t = atTable(a, { game: 'craps', t: 'craps-1' });
    t.update();
    expect(a.table.computedFairOnlyView('craps-1')).toMatchObject({ game: 'craps', waits: 'house' });
    expect(t.plaque()).toBe('FAIR ONLY · THE TABLE WAITS FOR THE HOUSE');
    expect(crapsBet(a, [{ type: 'pass', amount: 10 }], T0, 'craps-1')).toBe('ok');
    for (let T = T0 + STEP; T <= T0 + 60_000; T += STEP) {
      at(a, T);
      t.update();
      expect(t.status(), `${T - T0}`).toBe('THE TABLE WAITS FOR THE HOUSE · BETS STAY ON THE FELT');
    }
    // (not unmounted: walking off with a bet down shows the leave notice on the page's own body, which this spec has none of)
  });

  // ── The house's checkpoint against what this page counted (§8.3 "A page that disagrees") ──

  /** Round 1 of the game decided by the house on page a (Bob's and Cat's bets), the card open; `trim` puts the house's
   *  checkpoint of it in the doc with the session it opens (`patch` over the true one) and draws the frame. */
  function decidedRound() {
    openGame();
    const t = atTable(a);
    const gk = new ComputedKit(G);
    const sid = nextSid3(G, root.value);
    const join = gk.houseJoin(FO_HOUSE, 1);
    const bob = gk.slip(BOB, 1, [red(10)]);
    const cat = gk.slip(CAT, 1, [black(10)]);
    put(a, T0 + 500, join, bob, cat);
    wait(a, T0 + 500, T0 + 18_800, t);
    const [beat, rec] = beatOf(PAGE_ROOM, FO_HOUSE, 1);
    at(a, T0 + 18_800);
    a.doc.transact(() => a.doc.getMap<unknown>('casinoComputed').set(beat, rec));
    const close = gk.close(BOB, 1, sid, [bob, cat], join.rec.c);
    const hashOf = (key: string): string => key.slice(key.lastIndexOf(':') + 1);
    put(a, T0 + 19_000, close);
    put(a, T0 + 19_200, gk.reveal(1, BOB.pid), gk.reveal(1, CAT.pid));
    const hr = gk.houseReveal(FO_HOUSE, 1, [hashOf(close.key)], Object.values((close.rec as { f: Record<string, string> }).f).sort());
    put(a, T0 + 19_400, hr);
    t.update();
    const round = foldOf(a).rounds[0];
    expect(round).toMatchObject({ r: 1, decided: 'house' });
    const pocket = round.pocket!;
    const nets = Object.fromEntries([...foldOf(a).nets].filter(([, v]) => v !== 0n).map(([pid, v]) => [pid, v.toString()]));
    const trim = (patch: Record<string, unknown> = {}) => {
      const cp = trimOf(G, 'p', {
        b: sid, u: 1, l: hashOf(close.key), d: `h:${hashOf(hr.key)}`, o: pocket, n: nets, h: gk.houseCommit(FO_HOUSE, 2),
        dl: delegation(FO_OWNER, FO_HOUSE.pub, PAGE_ROOM), ...patch,
      });
      at(a, T0 + 19_600);
      a.doc.transact(() => {
        const top = a.doc.getMap<unknown>('casinoComputed');
        top.set(cp.key, cp.value);
        for (const key of [...top.keys()]) if (key.startsWith(`ses:${TABLE}:${G.inc}:`)) top.delete(key);
        top.set(`ses:${TABLE}:${G.inc}:${nextSid3(G, cp.value)}`, new Y.Map());
      });
      at(a, T0 + 19_800);
      t.update();
      expect(a.casino.computedResolutionOf(TABLE, G.inc)).toMatchObject({ base: { key: cp.key } });
      return cp;
    };
    return { t, trim, pocket, nets, other: (pocket + 1) % 37 };
  }

  it("the house's checkpoint as this page counted the round: its outcome signed by the house, and no flag", () => {
    const { t, trim, pocket } = decidedRound();
    expect(t.card()).not.toContain('CHECKPOINT');
    trim();
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ round: 1, o: pocket, checkpoint: { covered: 'same', chips: 0, carry: false, counted: null } });
    expect(t.card()).toContain(`ROUND 1 · POCKET ${pocket} · SIGNED BY THE HOUSE`);
    expect(t.card()).not.toContain('CHECKPOINT');
    expect(t.card()).not.toContain('🚩');
    t.unmount();
  });

  it("the house's checkpoint whose nets differ from what this page counted: the open card gains the flag with the chips, in the game's own words and once", () => {
    const { t, trim, nets } = decidedRound();
    trim({ n: { ...nets, [BOB.pid]: (BigInt(nets[BOB.pid] ?? '0') + 7n).toString() } });
    expect(t.card()).toContain("🚩 THE HOUSE'S CHECKPOINT DIFFERS FROM THIS PAGE BY 7 CHIPS");
    expect(t.card()).not.toContain('🚩 THE CHECKPOINT DIFFERS');
    expect(t.card()).not.toContain('ANOTHER OUTCOME');
    t.unmount();
  });

  it('the house signs another outcome than the round had by the same reveal: flagged with the pocket this page counted, whatever the nets', () => {
    const { t, trim, pocket, other } = decidedRound();
    trim({ o: other });
    expect(t.card()).toContain(`ROUND 1 · POCKET ${other} · SIGNED BY THE HOUSE`);
    expect(t.card()).toContain(`🚩 THE HOUSE'S CHECKPOINT SIGNS ANOTHER OUTCOME FOR ROUND 1 · THIS PAGE COUNTED POCKET ${pocket}`);
    expect(t.card()).not.toContain('DIFFERS FROM THIS PAGE BY');
    t.unmount();
  });

  it('a round the house decided by a record this page did not count by is shown as the house signs it, with no flag for its outcome', () => {
    const { t, trim, other } = decidedRound();
    trim({ o: other, d: `h:${hex('c', 32)}` });
    expect(t.card()).toContain(`ROUND 1 · POCKET ${other} · SIGNED BY THE HOUSE`);
    expect(t.card()).not.toContain('ANOTHER OUTCOME');
    t.unmount();
  });

  it("a checkpoint that names another close for the round: flagged as that, with no chips counted between two different rounds", () => {
    const { t, trim, nets } = decidedRound();
    trim({ l: hex('9', 32), n: { ...nets, [BOB.pid]: '500' } });
    expect(t.card()).toContain("🚩 THE HOUSE'S CHECKPOINT NAMES ANOTHER CLOSE FOR ROUND 1 THAN THIS PAGE COUNTED");
    expect(t.card()).not.toContain('DIFFERS FROM THIS PAGE BY');
    expect(t.card()).not.toContain('ANOTHER OUTCOME');
    t.unmount();
  });

  it("the checkpoint that ends the game with nets this page did not count: the flag stays on the ended game's card once the page has let the game's state go", () => {
    const { t, trim, nets } = decidedRound();
    a.doc.transact(() => a.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: G.inc }));
    trim({ e: 1, f: sealFin(G, FO_OWNER.pub, FO_OWNER.sign).value, h: undefined, k: FO_OWNER.pub, dl: undefined, n: { ...nets, [BOB.pid]: (BigInt(nets[BOB.pid] ?? '0') + 7n).toString() } });
    expect(t.plaque()).toBe('FAIR ONLY · THIS GAME HAS ENDED');
    // (the page's pass over its tables lets the ended game's state go)
    a.table.tickComputedTables([TABLE], T0 + 20_000);
    at(a, T0 + 20_200);
    t.update();
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ ended: true, checkpoint: { covered: 'same', chips: 7 } });
    expect(t.card()).toContain('THIS GAME HAS ENDED');
    expect(t.card()).toContain("🚩 THE GAME'S LAST CHECKPOINT DIFFERS FROM THIS PAGE BY 7 CHIPS");
    // (and through the compaction of the ended game, which leaves that checkpoint)
    for (let T = T0 + 21_000; T <= T0 + 40_000; T += 1_000) a.table.tickComputedTables([TABLE], T);
    at(a, T0 + 40_200);
    t.update();
    expect(t.card()).toContain("🚩 THE GAME'S LAST CHECKPOINT DIFFERS FROM THIS PAGE BY 7 CHIPS");
    t.unmount();
  });

  it.each([false, true])("the house's sweep, its next checkpoint at the same round, stands against what this page counted of that round: no row that it can't check it, and nets it did not count stay flagged (nets not counted: %s)", (lie) => {
    const { t, trim, nets } = decidedRound();
    const n = lie ? { ...nets, [BOB.pid]: (BigInt(nets[BOB.pid] ?? '0') + 7n).toString() } : nets;
    const first = trim({ n });
    trim({ n, b: nextSid3(G, first.value), w: 1 });
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ round: 1, checkpoint: { covered: 'same', chips: lie ? 7 : 0, counted: null } });
    expect(t.card().includes('CHECKPOINT'), `${lie}`).toBe(lie);
    if (lie) expect(t.card()).toContain("🚩 THE HOUSE'S CHECKPOINT DIFFERS FROM THIS PAGE BY 7 CHIPS");
    t.unmount();
  });

  it.each([false, true])('a game ended at a round a checkpoint already covered is still held against what this page counted of that round: nets it did not count stay flagged on the ended card, and the true ones clear the flag (true nets: %s)', (honestEnd) => {
    {
      const { t, trim, nets } = decidedRound();
      const wrong = { ...nets, [BOB.pid]: (BigInt(nets[BOB.pid] ?? '0') + 7n).toString() };
      const first = trim({ n: wrong });
      expect(t.card()).toContain("🚩 THE HOUSE'S CHECKPOINT DIFFERS FROM THIS PAGE BY 7 CHIPS");
      a.doc.transact(() => a.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: G.inc }));
      trim({ b: nextSid3(G, first.value), e: 1, f: sealFin(G, FO_OWNER.pub, FO_OWNER.sign).value, h: undefined, k: FO_OWNER.pub, dl: undefined, n: honestEnd ? nets : wrong });
      a.table.tickComputedTables([TABLE], T0 + 20_000);
      at(a, T0 + 20_200);
      t.update();
      expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ ended: true, checkpoint: { covered: 'same', chips: honestEnd ? 0 : 7 } });
      expect(t.card().includes("🚩 THE GAME'S LAST CHECKPOINT DIFFERS FROM THIS PAGE BY 7 CHIPS"), `${honestEnd}`).toBe(!honestEnd);
      expect(t.card()).not.toContain("CAN'T CHECK");
      t.unmount();
    }
  });

  it('a game ended at a round a checkpoint already covered, by a checkpoint that names another close for it: flagged as that on the ended card', () => {
    const { t, trim, nets } = decidedRound();
    const first = trim();
    a.doc.transact(() => a.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: G.inc }));
    trim({ b: nextSid3(G, first.value), l: hex('9', 32), e: 1, f: sealFin(G, FO_OWNER.pub, FO_OWNER.sign).value, h: undefined, k: FO_OWNER.pub, dl: undefined, n: nets });
    a.table.tickComputedTables([TABLE], T0 + 20_000);
    at(a, T0 + 20_200);
    t.update();
    expect(t.card()).toContain("🚩 THE GAME'S LAST CHECKPOINT NAMES ANOTHER CLOSE FOR ROUND 1 THAN THIS PAGE COUNTED");
    t.unmount();
  });

  it("a game ended at a round this page had not seen decided, which a checkpoint already covered: the ended card still says it can't check it", () => {
    const { t, trim } = decidedRound();
    const first = trim({ u: 2, l: hex('9', 32), n: { [BOB.pid]: '500' } });
    a.doc.transact(() => a.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: G.inc }));
    trim({ b: nextSid3(G, first.value), u: 2, l: hex('9', 32), n: { [BOB.pid]: '500' }, e: 1, f: sealFin(G, FO_OWNER.pub, FO_OWNER.sign).value, h: undefined, k: FO_OWNER.pub, dl: undefined });
    a.table.tickComputedTables([TABLE], T0 + 20_000);
    at(a, T0 + 20_200);
    t.update();
    expect(t.card()).toContain("THIS PAGE DIDN'T SEE ROUND 2 DECIDED · IT CAN'T CHECK THE GAME'S LAST CHECKPOINT");
    expect(t.card()).not.toContain('🚩');
    t.unmount();
  });

  it("a checkpoint of a round this page had not seen decided: the card says it can't check it, with no flag", () => {
    const { t, trim } = decidedRound();
    trim({ u: 2, l: hex('9', 32), n: { [BOB.pid]: '500' } });
    expect(t.card()).toContain("THIS PAGE DIDN'T SEE ROUND 2 DECIDED · IT CAN'T CHECK THE HOUSE'S CHECKPOINT");
    expect(t.card()).not.toContain('🚩');
    t.unmount();
  });

  it('a game the switch names that has ended, or whose rules this build does not know, says so on the plaque and the card, with none of the owner\'s presses', () => {
    openGame();
    const end = trimOf(G, 'p', { u: 5, l: hex('e', 32), n: {}, e: 1, f: sealFin(G, FO_OWNER.pub, FO_OWNER.sign).value, s: undefined, h: undefined, k: FO_OWNER.pub, dl: undefined });
    a.doc.transact(() => {
      a.doc.getMap<unknown>('casinoComputed').set(end.key, end.value);
      a.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: G.inc });
    });
    at(a, T0 + STEP);
    const t = atTable(a, { house: true });
    t.update();
    expect(a.casino.isComputedTable(TABLE)).toBe(false);
    expect(t.plaque()).toBe('FAIR ONLY · THIS GAME HAS ENDED');
    expect(t.card()).toContain('THIS GAME HAS ENDED');
    expect(t.card()).toContain(`THE HOUSE OF ${FO_OWNER.pid.toUpperCase()}`);
    expect(t.card()).not.toContain('data-act="fairness"');
    // (the open card is not built again by a frame that changes nothing)
    const card = t.host.children.find((c) => c.innerHTML.includes('THIS GAME HAS ENDED'))!;
    let built = 0;
    let html = card.innerHTML;
    Object.defineProperty(card, 'innerHTML', { get: () => html, set: (v: string) => { html = v; built += 1; }, configurable: true });
    wait(a, T0 + 2 * STEP, T0 + 6 * STEP, t);
    expect(built).toBe(0);
    t.unmount();
  });

  it('unknown rules: UPDATE TO PLAY THIS TABLE on the plaque and the card', () => {
    const name = { ...FO_NAME, rv: 'zz' };
    const Z = { room: PAGE_ROOM, t: TABLE, inc: faironlyInc('p', PAGE_ROOM, TABLE, name) };
    const zroot = rootOf(Z, 'p', { rv: 'zz', dl: delegation(FO_OWNER, FO_HOUSE.pub, PAGE_ROOM) });
    a.doc.transact(() => {
      a.doc.getMap<unknown>('casinoComputed').set(zroot.key, zroot.value);
      a.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: Z.inc });
    });
    at(a, T0 + STEP);
    const t = atTable(a, { house: true });
    t.update();
    expect(t.plaque()).toBe('UPDATE TO PLAY THIS TABLE');
    expect(t.card()).toContain('UPDATE TO PLAY THIS TABLE · ITS GAME USES RULES THIS VERSION DOES NOT KNOW');
    expect(t.card()).not.toContain('data-act="fairness"');
    t.unmount();
  });

  it('a name with no game behind it leaves the table the owner\'s: the plaque and the card are the owner-run ones', () => {
    a.doc.transact(() => a.doc.getMap('casino').set(`cfg:computed:${TABLE}`, { v: 1, inc: G.inc }));
    at(a, T0 + STEP);
    const t = atTable(a, { house: true });
    t.update();
    expect(a.table.computedFairOnlyView(TABLE)).toBeNull();
    expect(t.plaque()).toContain('FAIR TABLE');
    expect(t.card()).toContain('data-act=');
    expect(t.plaque()).not.toContain('FAIR ONLY');
    expect(t.card()).not.toContain('FAIR ONLY');
    t.unmount();
  });

  it('a craps game under a roulette table is a peer\'s doing: none of its lines show there', () => {
    const Q = { room: PAGE_ROOM, t: TABLE, inc: faironlyInc('q', PAGE_ROOM, TABLE, FO_NAME) };
    const qroot = rootOf(Q, 'q', { dl: delegation(FO_OWNER, FO_HOUSE.pub, PAGE_ROOM) });
    a.doc.transact(() => {
      const top = a.doc.getMap<unknown>('casinoComputed');
      top.set(qroot.key, qroot.value);
      top.set(`ses:${TABLE}:${Q.inc}:${nextSid3(Q, qroot.value)}`, new Y.Map());
    });
    at(a, T0);
    const t = atTable(a);
    t.update();
    expect(a.table.computedFairOnlyView(TABLE)).toMatchObject({ game: 'craps' });
    expect(t.plaque()).not.toContain('FAIR ONLY');
    expect(t.status()).not.toContain('WAITS FOR THE HOUSE');
    expect(t.card()).not.toContain('FAIR ONLY');
    t.unmount();
  });
});
