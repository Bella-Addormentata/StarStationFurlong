/**
 * 💧 The ice that was brought to a module, and which of its pools stood empty
 * (waterDoc.ts), as the layout changes (furnitureDoc.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { tryCloneRules } from './cloneCost';
import { putOnHull, takeOffHull, type MountedTank } from './exteriorDoc';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { addFurniture, bindFurnitureDoc, deleteFurnitureItem, deleteFurnitureItems, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { noMaterials } from './moduleBuild';
import { allCanned, allCannedIn, bindWaterDoc, cannedIn, fuelledOf, meltedOf, noteCannedIn, noteFuelled, noteMelted, noteShelves, noteSown, noteTook, ownWater, sownOn, tookOf } from './waterDoc';

let doc: Y.Doc;
const enter = (next: Y.Doc, free = false): void => {
  doc = next;
  bindWaterDoc(doc, free);
  bindFurnitureDoc(doc);
};
const item = (id: string, kind: FurnitureKind, x = 0): FurnitureItem => ({ id, kind, pos: { x, z: 0 }, rot: 0, movable: true });
/** A game from before there was ice puts it in. */
const asBefore = (id: string, kind: FurnitureKind) => doc.getMap('furniture').set(id, { kind, x: 0, z: 0, rot: 0, movable: true });
const copyOf = (of: Y.Doc): Y.Doc => {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(of));
  return copy;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  enter(new Y.Doc());
});
afterEach(() => tryCloneRules(false));

describe('a pool', () => {
  it('stands empty when it is put in, and says when that was; so does each of a set', () => {
    writeFurnitureItem(item('p', 'lazy-pool'));
    vi.setSystemTime(2000);
    addFurniture([item('t', 'hot-tub'), item('s', 'sofa-front'), item('p', 'classic-pool')]);
    expect(ownWater()).toEqual({ brought: 0, ids: ['p', 'p-2', 't'], pools: [{ needs: 30, at: 1000 }, { needs: 30, at: 2000 }, { needs: 4, at: 2000 }] });
  });

  it('keeps its place in the line when it is moved', () => {
    writeFurnitureItem(item('p', 'lazy-pool'));
    vi.setSystemTime(2000);
    writeFurnitureItem(item('p', 'lazy-pool', 3));
    expect(ownWater().pools).toEqual([{ needs: 30, at: 1000 }]);
  });

  it('that stood there before there was ice is full, also once it is moved', () => {
    asBefore('p', 'lazy-pool');
    writeFurnitureItem(item('p', 'lazy-pool', 3));
    expect(ownWater()).toEqual({ brought: 0, ids: [], pools: [] });
  });

  it('that is taken out leaves its water, once, and one that was empty leaves none', () => {
    asBefore('p', 'lazy-pool');
    asBefore('t', 'hot-tub');
    deleteFurnitureItems(['p', 't']);
    expect(ownWater()).toEqual({ brought: 34, ids: [], pools: [] });
    // It is put back: that is a new one, for the same water.
    writeFurnitureItem(item('p', 'lazy-pool'));
    expect(ownWater()).toMatchObject({ brought: 34, ids: ['p'] });
    deleteFurnitureItem('p');
    expect(ownWater()).toMatchObject({ brought: 34, ids: [] });
  });

  it('leaves its water once, though two take it out at the same time', () => {
    asBefore('p', 'lazy-pool');
    const other = copyOf(doc);
    const mine = doc;
    deleteFurnitureItem('p');
    enter(other);
    deleteFurnitureItem('p');
    Y.applyUpdate(other, Y.encodeStateAsUpdate(mine));
    expect(ownWater().brought).toBe(30);
  });

  it('is as empty, or as full, as it was where one moves it while another takes it out', () => {
    asBefore('full', 'lazy-pool');
    writeFurnitureItem(item('p', 'lazy-pool'));
    const other = copyOf(doc);
    const mine = doc;
    deleteFurnitureItems(['p', 'full']);
    enter(other);
    vi.setSystemTime(2000);
    writeFurnitureItem(item('p', 'lazy-pool', 3));
    writeFurnitureItem(item('full', 'lazy-pool', 3));
    Y.applyUpdate(other, Y.encodeStateAsUpdate(mine));
    // Both stay, and none of it is water for nothing.
    expect([...doc.getMap('furniture').keys()].sort()).toEqual(['full', 'p']);
    expect(ownWater()).toMatchObject({ brought: 0, ids: ['p'], pools: [{ needs: 30, at: 1000 }] });
    deleteFurnitureItems(['p', 'full']);
    expect(ownWater()).toMatchObject({ brought: 30, ids: [], pools: [] });
  });

  it('stays as it is where the same set is laid out again, and another set takes over its water', () => {
    asBefore('p', 'lazy-pool');
    replaceAllFurniture([item('p', 'lazy-pool'), item('s', 'sofa-front')]);
    expect(ownWater()).toEqual({ brought: 0, ids: [], pools: [] });
    replaceAllFurniture([item('p', 'classic-pool')]);
    expect(ownWater()).toMatchObject({ brought: 30, ids: ['p'] });
  });

  it('that a game from before takes out needs nothing any more', () => {
    writeFurnitureItem(item('p', 'lazy-pool'));
    expect(ownWater().ids).toEqual(['p']);
    doc.getMap('furniture').delete('p');
    expect(ownWater().ids).toEqual([]);
  });
});

describe('a plant rack', () => {
  const since = (at: number) => ({ tomatoes: at, basil: at, lettuce: at });

  it('has its plants sown once, and says so until it is taken out', () => {
    addFurniture([item('r', 'plant-rack'), item('p', 'lazy-pool')]);
    expect(ownWater()).toEqual({ brought: 0, ids: ['p', 'r'], pools: [{ needs: 30, at: 1000 }, { needs: 1, at: 1000, first: true }] });
    expect(sownOn('r')).toEqual({});
    noteSown(['r'], 3000);
    noteSown(['r'], 4000);
    expect(sownOn('r')).toEqual(since(3000));
    writeFurnitureItem(item('r', 'plant-rack', 3));
    expect(sownOn('r')).toEqual(since(3000));
    // (What was in it was its share of the station's water, which stays.)
    deleteFurnitureItem('r');
    expect(ownWater()).toMatchObject({ brought: 0, ids: ['p'] });
    expect(sownOn('r')).toEqual({});
    vi.setSystemTime(20000);
    writeFurnitureItem(item('r', 'plant-rack'));
    expect(sownOn('r')).toEqual({});
    noteSown(['r'], 30000);
    expect(sownOn('r')).toEqual(since(30000));
  });

  it('has each shelf sown with it, until that one is noted as sown at another time', () => {
    addFurniture([item('r', 'plant-rack'), item('r2', 'plant-rack')]);
    noteShelves('r', { basil: 5000 });
    expect(sownOn('r')).toEqual({});
    noteSown(['r', 'r2'], 3000);
    expect([sownOn('r'), sownOn('r2')]).toEqual([{ ...since(3000), basil: 5000 }, since(3000)]);
    const told = vi.fn();
    doc.getMap('water').observe(told);
    noteShelves('r', { tomatoes: 1000, lettuce: 2000 });
    expect(told).toHaveBeenCalledTimes(1);
    expect(sownOn('r')).toEqual({ tomatoes: 1000, basil: 5000, lettuce: 2000 });
  });

  it('does not go by a time that makes no sense', () => {
    writeFurnitureItem(item('r', 'plant-rack'));
    doc.getMap('water').set('sown:r:1000', 'then');
    expect(sownOn('r')).toEqual({});
    noteSown(['r'], 3000);
    doc.getMap('water').set('sown:r:1000:basil', -5);
    expect(sownOn('r')).toEqual(since(3000));
  });

  it('keeps that where it is moved while somebody else takes it out, also twice in a row', () => {
    writeFurnitureItem(item('r', 'plant-rack'));
    noteSown(['r'], 3000);
    noteShelves('r', { basil: 5000 });
    for (const x of [3, 4]) {
      const [mine, other] = [doc, copyOf(doc)];
      deleteFurnitureItem('r');
      expect(sownOn('r')).toEqual({});
      enter(other);
      writeFurnitureItem(item('r', 'plant-rack', x));
      Y.applyUpdate(other, Y.encodeStateAsUpdate(mine));
      expect(sownOn('r')).toEqual({ ...since(3000), basil: 5000 });
    }
  });

  it.each([
    ['picks there', 1, 2, false], ['picks there', 2, 1, false], ['picks there and then takes it out', 1, 2, true], ['picks there and then takes it out', 2, 1, true],
  ])('that is moved while somebody else %s says so (client %i moves it, %i does that)', (_, moves, picks, goes) => {
    writeFurnitureItem(item('r', 'plant-rack'));
    noteSown(['r'], 3000);
    noteShelves('r', { basil: 5000 });
    const [mine, other] = [doc, copyOf(doc)];
    [mine.clientID, other.clientID] = [moves, picks];
    writeFurnitureItem(item('r', 'plant-rack', 3));
    enter(other);
    // (It picks the basil, and CO₂ puts the lettuce ahead.)
    noteShelves('r', { basil: 9000, lettuce: 1000 });
    if (goes) deleteFurnitureItem('r');
    Y.applyUpdate(other, Y.encodeStateAsUpdate(mine));
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(other));
    for (const each of [mine, other]) {
      enter(each);
      expect(doc.getMap('furniture').get('r')).toMatchObject({ x: 3 });
      expect(sownOn('r')).toEqual({ tomatoes: 3000, basil: 9000, lettuce: 1000 });
    }
  });

  it.each([
    ['notes', 1, 2, false], ['notes', 2, 1, false], ['notes, as it moves the old one,', 1, 2, true], ['notes, as it moves the old one,', 2, 1, true],
  ])('starts anew under the name of one just taken out, whatever another game still %s of that (client %i puts it in, %i does this)', (_, puts, notes, moves) => {
    writeFurnitureItem(item('r', 'plant-rack'));
    const [mine, other] = [doc, copyOf(doc)];
    [mine.clientID, other.clientID] = [puts, notes];
    deleteFurnitureItem('r');
    vi.setSystemTime(20000);
    writeFurnitureItem(item('r', 'plant-rack'));
    noteSown(['r'], 30000);
    enter(other);
    noteSown(['r'], 3000);
    noteShelves('r', { basil: 9000, lettuce: 1000 });
    if (moves) writeFurnitureItem(item('r', 'plant-rack', 3));
    Y.applyUpdate(other, Y.encodeStateAsUpdate(mine));
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(other));
    // (Of a new one and one that was moved, one stays, with plants of its own.)
    const isOld = moves && notes > puts;
    for (const each of [mine, other]) {
      enter(each);
      expect(doc.getMap('furniture').get('r')).toMatchObject({ x: isOld ? 3 : 0 });
      expect(sownOn('r')).toEqual(isOld ? { tomatoes: 3000, basil: 9000, lettuce: 1000 } : since(30000));
    }
  });
});

describe('🧬 a clone vat', () => {
  const NONE = { brought: 0, ids: [], pools: [] };
  const records = () => [...doc.getMap('water').keys()];

  it('has no part in the water until a clone takes anything, put in, moved or taken out', () => {
    writeFurnitureItem(item('v', 'clone-vat'));
    writeFurnitureItem(item('w', 'clone-vat', 3));
    deleteFurnitureItem('w');
    expect([ownWater(), records()]).toEqual([NONE, []]);
  });

  it('that stood there before is full from that day on, also once it is moved; one put in later stands empty', () => {
    writeFurnitureItem(item('old', 'clone-vat'));
    expect(ownWater()).toEqual(NONE);
    tryCloneRules(true);
    writeFurnitureItem(item('old', 'clone-vat', 3));
    expect(ownWater()).toEqual(NONE);
    writeFurnitureItem(item('new', 'clone-vat', 6));
    expect(ownWater()).toEqual({ brought: 0, ids: ['new'], pools: [{ needs: 5, at: 1000, vat: true }] });
    // The water of the one that was full stays, as a pool's does.
    deleteFurnitureItems(['old', 'new']);
    expect(ownWater()).toEqual({ ...NONE, brought: 5 });
    // The day is called off again: a vat has as little part in it as before.
    writeFurnitureItem(item('v', 'clone-vat'));
    tryCloneRules(false);
    expect(ownWater().ids).toEqual([]);
  });

  it('has no part in it on the official station, whatever the day', () => {
    tryCloneRules(true);
    enter(new Y.Doc(), true);
    writeFurnitureItem(item('v', 'clone-vat'));
    writeFurnitureItem(item('t', 'hot-tub'));
    doc.getMap('water').set('pool:v', 5);
    expect(ownWater()).toEqual({ brought: 0, ids: ['t'], pools: [{ needs: 4, at: 1000 }] });
    asBefore('w', 'clone-vat');
    deleteFurnitureItem('w');
    expect(ownWater().brought).toBe(0);
    // (The next room is one like any other.)
    enter(new Y.Doc());
    writeFurnitureItem(item('v', 'clone-vat'));
    expect(ownWater().ids).toEqual(['v']);
  });
});

describe('the ice', () => {
  it('is counted whole, however many entries there are: what was taken out is nowhere left over', () => {
    doc.transact(() => {
      for (let i = 0; i < 5000; i++) noteMelted(`p${i}`, 1);
    });
    noteTook('me', 4000);
    noteFuelled('me', 900, () => {});
    expect(ownWater().brought).toBe(100);
  });

  it('is counted on past any number: the same fifty may go in and come out as often as anybody likes', () => {
    noteMelted('a', 3_000_050);
    noteTook('a', 2_000_020);
    noteFuelled('a', 1_000_010, () => {});
    expect([ownWater().brought, meltedOf('a'), tookOf('a'), fuelledOf('a')]).toEqual([20, 3_000_050, 2_000_020, 1_000_010]);
    noteMelted('a', 50);
    expect(ownWater().brought).toBe(20);
  });

  it("is counted by each pack's own word, which never goes down", () => {
    noteMelted('a', 5);
    noteMelted('b', 7);
    noteMelted('a', 3);
    expect([ownWater().brought, meltedOf('a'), meltedOf('b'), meltedOf('c')]).toEqual([12, 5, 7, 0]);
  });

  it('💧 that was taken out again is gone, and counted by each pack\'s own word likewise', () => {
    noteMelted('a', 12);
    noteTook('a', 5);
    noteTook('b', 3);
    noteTook('a', 4);
    noteTook('c', 0);
    expect([ownWater().brought, tookOf('a'), tookOf('b'), tookOf('c')]).toEqual([4, 5, 3, 0]);
    expect([...doc.getMap('water').keys()].sort()).toEqual(['pack:a', 'took:a', 'took:b']);
    expect(ownWater()).not.toHaveProperty('owes');
    // It had come to another module: this one has given out more than it got.
    noteTook('b', 9);
    expect(ownWater()).toMatchObject({ brought: 0, owes: 2 });
    noteMelted('b', 1);
    expect(ownWater()).toMatchObject({ brought: 0, owes: 1 });
  });

  it('💧⛽ that fuel was made of is gone too, in one go with what else is noted of it', () => {
    noteMelted('a', 12);
    let updates = 0;
    doc.on('update', () => { updates++; });
    noteFuelled('a', 5, () => doc.getMap('iceFuel').set('x', 1));
    noteFuelled('a', 7, () => doc.getMap('iceFuel').set('x', 2));
    noteFuelled('a', 6, () => {});
    noteFuelled('b', 1, () => {});
    expect([updates, ownWater().brought, doc.getMap('water').get('fuel:a'), doc.getMap('water').get('fuel:b')]).toEqual([3, 4, 7, 1]);
  });

  it('is left out where the record makes no sense', () => {
    for (const [key, value] of [['pack:x', -3], ['pack:y', 'lots'], ['took:x', -7], ['took:y', 'lots'], ['fuel:z', 0.5], ['pack:v', Infinity], ['took:w', 1e300], ['pool:q', 5], ['pool:s', 5], ['pool:p', 'then'], ['', 9]] as const) doc.getMap('water').set(key, value);
    asBefore('s', 'sofa-front');
    asBefore('p', 'lazy-pool');
    expect(ownWater()).toEqual({ brought: 0, ids: [], pools: [] });
  });

  it('is told of as the same thing until something changes', () => {
    const before = ownWater();
    expect(ownWater()).toBe(before);
    noteMelted('a', 1);
    expect(ownWater()).not.toBe(before);
  });
});

it('💧 the water tanks outside are told of with the water, those for fuel are not', () => {
  const tank = (side: MountedTank['side'], kind?: MountedTank['kind']): MountedTank => (
    { side, across: 3, long: 12, along: 0, ...(kind && { kind }), took: noMaterials(), job: 'hub@1' });
  putOnHull(doc, tank('ridge'));
  putOnHull(doc, tank('wall-neg', 'oxygen'));
  expect(ownWater()).not.toHaveProperty('tanks');
  putOnHull(doc, tank('floor', 'water'));
  putOnHull(doc, { ...tank('roof-pos', 'water'), across: 1.5, long: 6 });
  expect(ownWater().tanks).toBe(90);
  takeOffHull(doc, tank('floor'));
  expect(ownWater().tanks).toBe(10);
});

describe('🛢️ what was carried in cans, or went over a hose', () => {
  it('is counted by the pack, beside what came out of that, and never goes down', () => {
    noteCannedIn(doc, 'Ann', { in: 5, out: 9 });
    noteCannedIn(doc, 'Ann', { in: 4, out: 8 });
    noteCannedIn(doc, 'Bo', { in: 0, out: 20 });
    noteMelted('Ann', 100);
    noteTook('Ann', 30);
    expect([cannedIn(doc, 'Ann'), cannedIn(doc, 'Bo'), cannedIn(doc, 'Cy')]).toEqual([{ in: 5, out: 9 }, { in: 0, out: 20 }, { in: 0, out: 0 }]);
    expect([allCanned(), ownWater().brought, doc.getMap('water').has('took:Bo.can')]).toEqual([{ in: 5, out: 29 }, 94, false]);
  });

  it('is read of another module, too, whatever else there is', () => {
    const other = copyOf(doc);
    noteCannedIn(other, 'Ann', { in: 1, out: 2 });
    for (const [key, junk] of [['pack:x.can', 'much'], ['took:x.can', -3], ['pool:a.can', 1000], ['was:b.can', 4]] as const) other.getMap('water').set(key, junk);
    expect([allCannedIn(other), allCanned(), cannedIn(other, 'x')]).toEqual([{ in: 1, out: 2 }, { in: 0, out: 0 }, { in: 0, out: 0 }]);
  });
});
