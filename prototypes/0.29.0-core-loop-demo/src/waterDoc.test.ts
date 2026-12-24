/**
 * 💧 The ice that was brought to a module, and which of its pools stood empty
 * (waterDoc.ts), as the layout changes (furnitureDoc.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { addFurniture, bindFurnitureDoc, deleteFurnitureItem, deleteFurnitureItems, replaceAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindWaterDoc, meltedOf, noteMelted, noteSown, ownWater } from './waterDoc';

let doc: Y.Doc;
const enter = (next: Y.Doc): void => {
  doc = next;
  bindWaterDoc(doc);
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

describe('a pool', () => {
  it('stands empty when it is put in, and says when that was; so does each of a set', () => {
    writeFurnitureItem(item('p', 'lazy-pool'));
    vi.setSystemTime(2000);
    addFurniture([item('t', 'hot-tub'), item('s', 'sofa-front'), item('p', 'classic-pool')]);
    expect(ownWater()).toEqual({ brought: 0, ids: ['p', 'p-2', 't'], pools: [{ needs: 30, at: 1000 }, { needs: 30, at: 2000 }, { needs: 4, at: 2000 }], sown: new Map() });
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
    expect(ownWater()).toEqual({ brought: 0, ids: [], pools: [], sown: new Map() });
  });

  it('that is taken out leaves its water, once, and one that was empty leaves none', () => {
    asBefore('p', 'lazy-pool');
    asBefore('t', 'hot-tub');
    deleteFurnitureItems(['p', 't']);
    expect(ownWater()).toEqual({ brought: 34, ids: [], pools: [], sown: new Map() });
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
    expect(ownWater()).toEqual({ brought: 0, ids: [], pools: [], sown: new Map() });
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
  it('has its plants sown once, and says so until it is taken out', () => {
    addFurniture([item('r', 'plant-rack'), item('p', 'lazy-pool')]);
    expect(ownWater()).toEqual({ brought: 0, ids: ['p', 'r'], pools: [{ needs: 30, at: 1000 }, { needs: 1, at: 1000, first: true }], sown: new Map() });
    noteSown(['r'], 3000);
    noteSown(['r'], 4000);
    expect(ownWater().sown).toEqual(new Map([['r', 3000]]));
    writeFurnitureItem(item('r', 'plant-rack', 3));
    expect(ownWater().sown.get('r')).toBe(3000);
    // (What was in it was its share of the station's water, which stays.)
    deleteFurnitureItem('r');
    expect(ownWater()).toMatchObject({ brought: 0, ids: ['p'], sown: new Map() });
    writeFurnitureItem(item('r', 'plant-rack'));
    expect(ownWater().sown.size).toBe(0);
  });
});

describe('the ice', () => {
  it("is counted by each pack's own word, which never goes down", () => {
    noteMelted('a', 5);
    noteMelted('b', 7);
    noteMelted('a', 3);
    expect([ownWater().brought, meltedOf('a'), meltedOf('b'), meltedOf('c')]).toEqual([12, 5, 7, 0]);
  });

  it('is left out where the record makes no sense', () => {
    for (const [key, value] of [['pack:x', -3], ['pack:y', 'lots'], ['pool:q', 5], ['pool:s', 5], ['pool:p', 'then'], ['', 9]] as const) doc.getMap('water').set(key, value);
    asBefore('s', 'sofa-front');
    asBefore('p', 'lazy-pool');
    expect(ownWater()).toEqual({ brought: 0, ids: [], pools: [], sown: new Map() });
  });

  it('is told of as the same thing until something changes', () => {
    const before = ownWater();
    expect(ownWater()).toBe(before);
    noteMelted('a', 1);
    expect(ownWater()).not.toBe(before);
  });
});
