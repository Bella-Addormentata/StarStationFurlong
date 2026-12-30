import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { bindCratesDoc, cratesIn, subscribeCrates, writeCrate } from './cratesDoc';
import { bindFurnitureDoc } from './furnitureDoc';
import { cratesToFill, emptyHoppers, packOfRobot } from './hoppers';
import { loaderLook } from './loaderDoc';
import type { LoaderView } from './loaderDoc';
import { BO, CAPTAIN, T0, addCrate, addRack, iron, label, rooms, standing, stop, view } from './loaderTestKit';
import { noOre, oreTotal } from './ore';
import { ROCK_DAY_MS } from './oreRocks';
import type { ShipStay } from './robotDig';
import { hoppersIn, loadIn, noteTook, tendRobotDigIn, tookIn } from './robotDigDoc';

const MIN = 60_000;
/** The first minute of a day's rocks, so that none of them run into the next. */
const DAY = (Math.floor(T0 / ROCK_DAY_MS) + 1) * ROCK_DAY_MS;
const RING: ShipStay = { site: 'ring', from: DAY };

/** A module with a rack and a mining robot. */
function digger(docks = ['dock-1']): Y.Doc {
  const { ship: { doc } } = rooms();
  for (const dock of docks) {
    doc.getMap('furniture').set(dock, { kind: 'charging-dock', x: 1, z: 1, rot: 0, movable: true });
    doc.getMap('robot').set(`cfg:${dock}`, { routine: 'dig' });
  }
  return doc;
}
const side = (doc: Y.Doc) => ({ room: 'ferry', doc });
const units = (doc: Y.Doc): number[] => cratesIn(doc).map(({ ore }) => oreTotal(ore));
const inHoppers = (doc: Y.Doc, now: number): number[] => hoppersIn(doc, now).map(({ ore }) => oreTotal(ore));
/** One look, as a game or a gate's keeper has it. */
function look(doc: Y.Doc, stay: ShipStay, now: number): void {
  tendRobotDigIn(doc, stay, now);
  if (emptyHoppers(doc, now)) tendRobotDigIn(doc, stay, now);
}
const both = (a: Y.Doc, b: Y.Doc): void => {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
};

describe('a mining robot and the crates of its module', () => {
  it('keeps what it has until its hopper is full, and digs on then', () => {
    const doc = digger();
    addCrate(side(doc), 'crate-a', label(undefined, { opens: 'all' }), iron(0), 'rack-s:0');
    look(doc, RING, DAY);
    look(doc, RING, DAY + 49 * MIN);
    expect([units(doc), inHoppers(doc, DAY + 49 * MIN)]).toEqual([[0], [49]]);
    look(doc, RING, DAY + 50 * MIN);
    expect([units(doc), inHoppers(doc, DAY + 50 * MIN)]).toEqual([[50], [0]]);
    look(doc, RING, DAY + 60 * MIN);
    expect(inHoppers(doc, DAY + 60 * MIN)).toEqual([10]);
    // What it has aboard is the same whoever carries it.
    expect(loadIn(doc)).toMatchObject({ crates: 50, limit: 100 });
  });

  it('digs what it is set to, and keeps its hopper, at a dock that it shares', () => {
    const doc = digger();
    doc.getMap('robot').set('bot:robot-2', { routine: 'dig', ore: 'silica', dock: 'dock-1', since: DAY });
    look(doc, RING, DAY);
    look(doc, RING, DAY + 10 * MIN);
    const [first, second] = hoppersIn(doc, DAY + 10 * MIN);
    expect([first.dock, oreTotal(first.ore), second.dock, second.ore]).toEqual(['dock-1', 10, 'robot-2', { ...noOre(), silica: 10 }]);
    // It moves to a dock of its own, with what it has.
    doc.getMap('furniture').set('dock-2', { kind: 'charging-dock', x: 2, z: 1, rot: 0, movable: true });
    doc.getMap('robot').set('bot:robot-2', { routine: 'dig', ore: 'silica', dock: 'dock-2', since: DAY + 10 * MIN });
    look(doc, RING, DAY + 12 * MIN);
    expect(inHoppers(doc, DAY + 12 * MIN)).toEqual([12, 12]);
  });

  it('goes on until the ship has all it can carry', () => {
    const doc = digger();
    for (const [i, id] of ['crate-a', 'crate-b'].entries()) addCrate(side(doc), id, label(undefined, { opens: 'all' }), iron(0), `rack-s:${i}`);
    for (let m = 0; m <= 200; m++) look(doc, RING, DAY + m * MIN);
    expect(units(doc)).toEqual([50, 50]);
    expect(hoppersIn(doc, DAY + 200 * MIN)[0]).toMatchObject({ doing: 'laden', ore: noOre() });
  });

  it('empties it on the way back, too', () => {
    const doc = digger();
    addCrate(side(doc), 'crate-a', label(undefined, { opens: 'all' }), iron(0), 'rack-s:0');
    look(doc, RING, DAY);
    look(doc, { site: 'ring', until: DAY + 20 * MIN }, DAY + 21 * MIN);
    expect([units(doc), inHoppers(doc, DAY + 21 * MIN)]).toEqual([[20], [0]]);
  });

  it('fills crates in a rack, that go nowhere, and that are open to all or the owner', () => {
    const doc = digger();
    addRack(side(doc), 'rack-out', true, 4);
    addCrate(side(doc), 'crate-floor', label(undefined, { opens: 'all' }), iron(0));
    addCrate(side(doc), 'crate-sent', label('hub', { opens: 'all' }), iron(0), 'rack-s:0');
    addCrate(side(doc), 'crate-bo', label(undefined, { by: BO }), iron(0), 'rack-s:1');
    addCrate(side(doc), 'crate-full', label(undefined, { by: CAPTAIN }), iron(50), 'rack-s:2');
    addCrate(side(doc), 'crate-mine', label(undefined, { by: CAPTAIN }), iron(10), 'rack-s:3');
    addCrate(side(doc), 'crate-out', label(undefined, { opens: 'all' }), iron(0), 'rack-out:0');
    addCrate(side(doc), 'crate-out2', label(undefined, { opens: 'all' }), iron(5), 'rack-out:1');
    // Those that are to go first, the fullest in front.
    expect(cratesToFill(doc).map(({ id }) => id)).toEqual(['crate-out2', 'crate-out', 'crate-mine']);
  });

  it('is one and the same thing, whichever of several computers does it', () => {
    const doc = digger(['dock-1', 'dock-2']);
    addCrate(side(doc), 'crate-a', label(undefined, { opens: 'all' }), iron(0), 'rack-s:0');
    addCrate(side(doc), 'crate-b', label(undefined, { opens: 'all' }), iron(0), 'rack-s:1');
    look(doc, RING, DAY);
    const other = new Y.Doc();
    both(doc, other);
    const now = DAY + 50 * MIN;
    look(doc, RING, now);
    look(other, RING, now + 1000);
    both(doc, other);
    for (const one of [doc, other]) {
      look(one, RING, now + 2000);
      expect([units(one), inHoppers(one, now + 2000)]).toEqual([[50, 50], [0, 0]]);
    }
  });

  it('pays with what it digs next for what two that had lost touch put in two crates', () => {
    const doc = digger();
    addCrate(side(doc), 'crate-a', label(undefined, { opens: 'all' }), iron(0), 'rack-s:0');
    look(doc, RING, DAY);
    const other = new Y.Doc();
    both(doc, other);
    // Somebody there put one more down that the first has yet to hear of.
    addRack(side(other), 'rack-out', true, 4);
    addCrate(side(other), 'crate-b', label(undefined, { opens: 'all' }), iron(0), 'rack-out:0');
    const now = DAY + 50 * MIN;
    look(doc, RING, now);
    look(other, RING, now);
    both(doc, other);
    look(doc, RING, now + 1000);
    expect(units(doc)).toEqual([50, 50]);
    const [{ hopper }] = hoppersIn(doc, now + 1000);
    expect(oreTotal(tookIn(doc, hopper, packOfRobot(hopper)))).toBe(100);
    expect(inHoppers(doc, now + 1000)).toEqual([0]);
  });

  it('has one hopper to give, however long it waited for a crate', () => {
    const doc = digger();
    look(doc, RING, DAY);
    const now = DAY + 5 * 60 * MIN;
    look(doc, RING, now);
    for (const [i, id] of ['crate-a', 'crate-b'].entries()) addCrate(side(doc), id, label(undefined, { opens: 'all' }), iron(0), `rack-s:${i}`);
    for (const secs of [0, 1, 2]) look(doc, RING, now + secs * 1000);
    expect([units(doc), inHoppers(doc, now + 2000)]).toEqual([[50, 0], [0]]);
    look(doc, RING, now + 50 * MIN);
    expect(units(doc)).toEqual([50, 50]);
  });

  it('puts no more in a crate than fits, in the very moment that a player sets it down', () => {
    const doc = digger(['dock-1', 'dock-2']);
    look(doc, RING, DAY);
    const now = DAY + 5 * 60 * MIN;
    bindFurnitureDoc(doc);
    bindCratesDoc(doc);
    // (devices.ts watchMiners: as this game changes something.)
    const off = subscribeCrates((mine) => { if (mine) look(doc, RING, now); });
    const { by, at, opens } = label(undefined, { opens: 'all' });
    writeCrate('crate-a', { by, at, opens }, { id: 'crate-a', kind: 'cargo-crate', pos: { x: 0, z: 0 }, rot: 0, movable: true, bay: 'rack-s:0' });
    expect(units(doc)).toEqual([50]);
    off();
  });

  it('goes by what a player took out of the hopper', () => {
    const doc = digger();
    addCrate(side(doc), 'crate-a', label(undefined, { opens: 'all' }), iron(0), 'rack-s:0');
    look(doc, RING, DAY);
    look(doc, RING, DAY + 10 * MIN);
    const [{ hopper, ore }] = hoppersIn(doc, DAY + 10 * MIN);
    noteTook(doc, hopper, 'annpack', ore, DAY + 10 * MIN);
    tendRobotDigIn(doc, { site: 'ring', until: DAY + 10 * MIN }, DAY + 10 * MIN);
    look(doc, { site: 'ring', until: DAY + 10 * MIN }, DAY + 11 * MIN);
    expect(units(doc)).toEqual([0]);
  });
});

/** Have the loader robots at it for so long. */
function work(of: ReturnType<typeof rooms>, more: Partial<LoaderView> = {}, secs = 120): void {
  for (let s = 0; s < secs; s++) loaderLook(view(of, { ...more, now: T0 + s * 1000 })).step?.write();
}
const dock = (doc: Y.Doc): void => {
  doc.getMap('furniture').set('dock-1', { kind: 'charging-dock', x: 1, z: 1, rot: 0, movable: true });
  doc.getMap('robot').set('cfg:dock-1', { routine: 'dig' });
};
const where = (of: ReturnType<typeof rooms>['here']) => standing(of).map(([n, , bay]) => [n, bay]);

describe('the crates that robots fill', () => {
  const hub = stop('hub', { unload: 'all' });

  it('leave an outpost once they are full', () => {
    const of = rooms();
    dock(of.here.doc);
    addRack(of.here, 'rack-out', true, 4);
    addCrate(of.here, 'crate-a', label(), iron(49), 'rack-out:0');
    addCrate(of.here, 'crate-b', label(), iron(50), 'rack-out:1');
    addCrate(of.here, 'crate-c', label(), iron(0), 'rack-out:2');
    addCrate(of.here, 'crate-d', label('hub'), iron(3), 'rack-out:3');
    work(of, { next: [hub], stay: { name: '1:0', stop: stop('port', { load: 'full' }) } }, 200);
    // The one with an address goes as it is.
    expect(where(of.ship).map(([n]) => n).sort()).toEqual([3, 50]);
    expect(where(of.here)).toEqual([[49, 'rack-out:0'], [0, 'rack-out:2']]);
  });

  it('come back to it empty, into a rack marked OUT', () => {
    const of = rooms();
    dock(of.here.doc);
    addRack(of.here, 'rack-out', true, 4);
    addCrate(of.ship, 'crate-a', label(), iron(0), 'rack-s:0');
    addCrate(of.ship, 'crate-b', label(), iron(7), 'rack-s:1');
    work(of, { next: [hub], stay: { name: '1:0', stop: stop('port', { unload: 'all' }) } });
    expect(where(of.here).sort()).toEqual([[0, 'rack-out:0'], [7, 'rack-1:0']]);
  });

  it('stay aboard a ferry that digs itself, which takes as many as it can fill', () => {
    const of = rooms();
    addRack(of.here, 'rack-out', true, 4);
    for (const [i, id] of ['crate-a', 'crate-b', 'crate-c'].entries()) addCrate(of.here, id, label(), iron(0), `rack-out:${i}`);
    addCrate(of.here, 'crate-in', label(), iron(0), 'rack-1:3');
    addCrate(of.ship, 'crate-full', label(), iron(50), 'rack-s:0');
    addCrate(of.ship, 'crate-empty', label(), iron(0), 'rack-s:1');
    const rocks = { load: 'dig' as const };
    work(of, { next: [rocks], stay: { name: '1:0', stop: stop('port', { unload: 'all' }) } }, 300);
    expect(where(of.ship)).toHaveLength(2);
    expect(where(of.ship).every(([n]) => n === 0)).toBe(true);
    expect(where(of.here).filter(([n]) => n === 50)).toHaveLength(1);
  });
});
