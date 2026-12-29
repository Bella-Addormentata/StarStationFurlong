// loaderHere.ts tests: what is seen of the loader robots in the room where they work. The crates
// themselves are moved by loaderDoc.ts here, as the keeper of the gate has it do.

import { describe, expect, it } from 'vitest';
import { HAUL_MS, loaderLook } from './loaderDoc';
import { bindLoaderHere, errands, goesToGate, loadAboard, loadOfFerry, loadersHere, nextWalks } from './loaderHere';
import type { Errand, Walk } from './loaderHere';
import { T0, addCrate, iron, label, rooms, stop, view } from './loaderTestKit';

/** The robots work on these two rooms until there is nothing to do, or it is so late. */
function work(of: ReturnType<typeof rooms>, from: number, until: number): void {
  for (let now = from; now <= until; now += 1000) {
    for (let step = loaderLook(view(of, { now, stay: { name: '1:0', stop: stop('port', { unload: 'here' }) } })).step; step; step = loaderLook(view(of, { now, stay: { name: '1:0', stop: stop('port') } })).step) step.write();
  }
}

describe('in the room of a gate', () => {
  it('a crate goes out from where it stood, and one is brought in to the rack that it ends up in', () => {
    const of = rooms();
    addCrate(of.here, 'crate-out', label('mine'), iron(10), 'rack-1:2');
    addCrate(of.ship, 'crate-in', label('port'), iron(20));
    bindLoaderHere(of.here.doc, 'port');
    expect(errands(['ferry'], T0)).toEqual([]);
    // Out of the ferry first.
    work(of, T0, T0 + 1000);
    expect(errands(['ferry'], T0 + 1000)).toEqual([{ at: T0, ship: 'ferry', way: 'in' }]);
    expect(loadOfFerry('ferry')).toMatchObject({ units: 0, limit: 100, brings: T0 });
    work(of, T0 + 2000, T0 + 2 * HAUL_MS + 2000);
    const [first, second] = errands(['ferry'], T0 + 2 * HAUL_MS + 2000);
    expect([first, second]).toEqual([
      { at: T0, ship: 'ferry', way: 'in', rack: 'rack-1' },
      { at: expect.any(Number), ship: 'ferry', way: 'out', rack: 'rack-1', spot: { x: 2, z: 2 } },
    ]);
    // Aboard they read the same of it, and long after there is nothing to be seen any more.
    bindLoaderHere(of.ship.doc, 'ferry');
    expect(loadAboard()).toMatchObject({ units: 10, limit: 100 });
    bindLoaderHere(of.here.doc, 'port');
    expect(errands(['ferry'], T0 + 60_000)).toEqual([]);
    expect(loadersHere()).toBe(0);
  });
});

describe('the walks of the robots', () => {
  const errand = (at: number, way: Errand['way'] = 'out'): Errand => ({ at, ship: 'ferry', way });
  const legs = (walks: ReadonlyMap<string, Walk>) => Object.fromEntries([...walks].map(([robot, { errand: { at }, leg }]) => [robot, `${(at - T0) / 1000} ${leg}`]));

  it('one fetches the crate, brings it, and goes back for the next', () => {
    const all = [errand(T0)];
    let walks = nextWalks(new Map(), ['a'], all, new Set(), T0);
    expect([legs(walks), goesToGate(walks.get('a')!)]).toEqual([{ a: '0 to' }, false]);
    walks = nextWalks(walks, ['a'], all, new Set(), T0 + 1000);
    expect(legs(walks)).toEqual({ a: '0 to' });
    walks = nextWalks(walks, ['a'], all, new Set(['a']), T0 + 2000);
    expect([legs(walks), goesToGate(walks.get('a')!)]).toEqual([{ a: '0 with' }, true]);
    walks = nextWalks(walks, ['a'], all, new Set(['a']), T0 + 6000);
    // Back to the rack, where it waits for a while.
    expect([legs(walks), goesToGate(walks.get('a')!)]).toEqual([{ a: '0 done' }, false]);
    expect(legs(nextWalks(walks, ['a'], all, new Set(['a']), T0 + 9000))).toEqual({ a: '0 done' });
    expect(legs(nextWalks(walks, ['a'], [...all, errand(T0 + 9000)], new Set(['a']), T0 + 9000))).toEqual({ a: '9 to' });
    // Nothing more came: it goes to its dock.
    expect(legs(nextWalks(walks, ['a'], all, new Set(['a']), T0 + 60_000))).toEqual({});
  });

  it('brings one out of the ferry from the gate to the rack', () => {
    const walks = nextWalks(new Map(), ['a'], [errand(T0, 'in')], new Set(), T0);
    expect(goesToGate(walks.get('a')!)).toBe(true);
    expect(goesToGate({ errand: errand(T0, 'in'), leg: 'with' })).toBe(false);
  });

  it('two share the work, none does what the other did, and none walks for what is long over', () => {
    const all = [errand(T0), errand(T0 + 1000)];
    const walks = nextWalks(new Map(), ['a', 'b'], all, new Set(), T0 + 1000);
    expect(legs(walks)).toEqual({ a: '0 to', b: '1 to' });
    // (With one robot the second crate waits until it is back, or is left out.)
    const alone = nextWalks(new Map(), ['a'], all, new Set(), T0 + 1000);
    expect(legs(alone)).toEqual({ a: '0 to' });
    expect(legs(nextWalks(new Map(), ['a'], all, new Set(), T0 + 60_000))).toEqual({});
    // Whoever takes a robot off the job has nothing walk for it.
    expect(legs(nextWalks(walks, ['b'], all, new Set(), T0 + 2000))).toEqual({ b: '1 to' });
  });
});
