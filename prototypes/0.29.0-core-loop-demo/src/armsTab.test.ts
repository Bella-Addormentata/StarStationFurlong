/**
 * ✋ Which of a player's tabs has their arms: a few tabs of one browser, each with the module of
 * its own and all with the same locks, that are looked at, left and closed.
 */
import { beforeEach, expect, it, vi } from 'vitest';

type Tab = typeof import('./armsTab') & {
  name: string;
  /** The player comes to it, or goes. */
  look(at: boolean, settled?: boolean): Promise<void>;
  /** It looks after its arms, as it does once a second. */
  tend(settled?: boolean): Promise<void>;
  told: boolean[];
};

/** The browser's locks: who has it, and who waits. */
let queue: Array<{ holds: boolean; run(): Promise<unknown>; done(): void }> = [];
/** Which tab's code runs, and is that one looked at? */
let page = { at: 'visible' };
let refuses = false;
/** How often a tab asked for them. */
let asks = 0;
const tick = async (): Promise<void> => { for (let i = 0; i < 9; i++) await Promise.resolve(); };

/** As the Web Locks do it: one after the other, each for as long as its promise takes. */
function next(): void {
  const first = queue[0];
  if (!first || first.holds) return;
  first.holds = true;
  void first.run().then(() => { queue = queue.filter((one) => one !== first); first.done(); next(); });
}
const locks = {
  request: (name: string, run: () => Promise<unknown>): Promise<void> => {
    expect(name).toBe('ssf-arms');
    asks++;
    if (refuses) return Promise.reject(new Error('not here'));
    const mine = page;
    return new Promise((done) => {
      queue.push({ holds: false, run: () => { page = mine; return run(); }, done });
      void Promise.resolve().then(next);
    });
  },
};

async function open(name: string): Promise<Tab> {
  vi.resetModules();
  const its = await import('./armsTab');
  const mine = { at: 'visible' };
  const told: boolean[] = [];
  its.subscribeArms(() => { told.push(its.hasArms()); });
  const tend = async (settled = true): Promise<void> => {
    page = mine;
    its.tendArms(settled);
    await tick();
  };
  return { ...its, name, told, tend, look: async (here, settled) => { mine.at = here ? 'visible' : 'hidden'; await tend(settled); } };
}
/** Whoever has them, by name. */
const has = (...tabs: Tab[]): string => tabs.filter((tab) => tab.hasArms()).map(({ name }) => name).join();

beforeEach(() => {
  [queue, refuses, asks] = [[], false, 0];
  vi.stubGlobal('navigator', { locks });
  vi.stubGlobal('document', { get visibilityState() { return page.at; } });
});

it('is the one that the player looks at, and not before the one that they left is done', async () => {
  const [a, b] = [await open('a'), await open('b')];
  expect(has(a, b)).toBe('');
  await a.tend();
  expect([has(a, b), a.told]).toEqual(['a', [true]]);
  // The player goes to the other one: what they did in the first may not be in its room yet.
  await a.look(false, false);
  await b.look(true);
  for (let i = 0; i < 3; i++) for (const tab of [a, b]) await tab.tend(false);
  expect([has(a, b), queue.length]).toEqual(['a', 2]);
  await a.tend();
  expect([has(a, b), a.told, b.told]).toEqual(['b', [true, false], [true]]);
  // And back, and there again.
  await b.look(false);
  await a.look(true);
  expect(has(a, b)).toBe('a');
  await a.look(false);
  await b.look(true);
  expect([has(a, b), queue.length]).toEqual(['b', 1]);
});

it('stays the same with two windows side by side, until one is out of sight or closed', async () => {
  const [a, b] = [await open('a'), await open('b')];
  for (let i = 0; i < 3; i++) for (const tab of [a, b]) await tab.tend();
  expect(has(a, b)).toBe('a');
  // (Closed: the browser gives away what it had.)
  queue = queue.slice(1);
  next();
  await tick();
  expect([b.hasArms(), b.told]).toEqual([true, [true]]);
});

it('is the next one in line, if the player is no longer there by the time that it gets them', async () => {
  const [a, b, c] = [await open('a'), await open('b'), await open('c')];
  await a.tend();
  await a.look(false, false);
  for (const tab of [b, c]) await tab.look(true);
  await b.look(false);
  await a.tend();
  expect([has(a, b, c), b.told]).toEqual(['c', [false]]);
  // It asks anew when the player is back.
  await c.look(false);
  await b.look(true);
  expect(has(a, b, c)).toBe('b');
});

it('is none for as long as the player looks at none, and does not ask', async () => {
  const a = await open('a');
  await a.look(false);
  expect([has(a), asks]).toEqual(['', 0]);
  await a.look(true);
  await a.look(false);
  await a.tend();
  expect([has(a), asks, queue.length]).toEqual(['', 1, 0]);
});

it('is every tab where the browser has no locks, or this page may not ask for one', async () => {
  refuses = true;
  const [a, b] = [await open('a'), await open('b')];
  for (const tab of [a, b]) {
    expect(tab.hasArms()).toBe(false);
    await tab.tend();
  }
  expect([has(a, b), a.told]).toEqual(['a,b', [true]]);
  for (const without of [{}, undefined]) {
    vi.stubGlobal('navigator', without);
    const [c, d] = [await open('c'), await open('d')];
    await c.tend();
    expect(has(c, d)).toBe('c,d');
  }
});

it('is told no more once it does not want to hear', async () => {
  const a = await open('a');
  const heard = vi.fn();
  a.subscribeArms(heard)();
  await a.tend();
  expect([a.told.length, heard.mock.calls.length]).toEqual([1, 0]);
});
