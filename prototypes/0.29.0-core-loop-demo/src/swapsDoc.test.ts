// swapsDoc.ts tests: what two players said, and what came of it, is in their room as it was
// written, and what others wrote there that makes no sense is nothing.

import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { noOre, oreOf } from './ore';
import type { Said, Sides } from './swaps';
import { bindSwapsDoc, dealAt, noteMade, noteOff, noteSaid, saidAt, subscribeSwaps, swapsChanged } from './swapsDoc';

const sides: Sides = { a: oreOf({ iron: 10 }), b: oreOf({ ice: 5 }) };
const said: Said = { n: 2, to: sides, pack: 'p' };
let doc: Y.Doc;

beforeEach(() => { bindSwapsDoc(doc = new Y.Doc()); });

describe('what two players said', () => {
  it('is kept for each side of each mat, and gone once it is taken out', () => {
    noteSaid('mat-x', 'a', said);
    noteSaid('mat-x', 'b', { ...said, to: null });
    expect([saidAt('mat-x', 'a'), saidAt('mat-x', 'b'), saidAt('mat-y', 'a')]).toEqual([said, { ...said, to: null }, undefined]);
    noteSaid('mat-x', 'a', null);
    expect([saidAt('mat-x', 'a'), saidAt('mat-x', 'b')?.n]).toEqual([undefined, 2]);
  });
});

describe('what came of it', () => {
  it('is all that changed hands at that mat, and which round is on', () => {
    expect(dealAt('mat-x')).toEqual({ n: 0, made: new Map(), gave: { a: noOre(), b: noOre() } });
    noteMade('mat-x', { n: 0, ...sides });
    noteMade('mat-x', { n: 4, a: oreOf({ copper: 1 }), b: oreOf({ ice: 1 }) });
    noteMade('mat-y', { n: 9, ...sides });
    const { n, made, gave } = dealAt('mat-x');
    expect([n, [...made.keys()], gave]).toEqual([5, [0, 4], { a: oreOf({ iron: 10, copper: 1 }), b: oreOf({ ice: 6 }) }]);
    noteOff('mat-x', 7);
    expect([dealAt('mat-x').n, dealAt('mat-y').n, dealAt('mat-z').n]).toEqual([8, 10, 0]);
  });

  it('goes on from the last round that anybody knows of, though two games ended one without each other', () => {
    const other = new Y.Doc();
    noteOff('mat-x', 2);
    noteOff('mat-y', 1);
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    noteOff('mat-x', 3);
    noteOff('mat-x', 4);
    bindSwapsDoc(other);
    noteOff('mat-x', 3);
    for (const [to, from] of [[doc, other], [other, doc]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
    for (const one of [doc, other]) {
      bindSwapsDoc(one);
      expect([dealAt('mat-x').n, dealAt('mat-y').n]).toEqual([5, 2]);
    }
    // (The ones before that are of no use to anybody.)
    noteOff('mat-x', 5);
    expect([...other.getMap('swaps').keys()].sort()).toEqual(['off:mat-x:5', 'off:mat-y:1']);
  });

  it('is written down once', () => {
    noteMade('mat-x', { n: 3, ...sides });
    const before = Y.encodeStateVector(doc);
    noteMade('mat-x', { n: 3, ...sides });
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });

  it('is what the room has by now, for whoever hears of a change first', () => {
    const heard: number[] = [];
    // (Some hear of it before this map does.)
    doc.getMap('furniture').observe(() => { heard.push(dealAt('mat-x').n); });
    expect(dealAt('mat-x').n).toBe(0);
    doc.transact(() => {
      doc.getMap('furniture').set('x', 1);
      noteMade('mat-x', { n: 0, ...sides });
    });
    expect(heard).toEqual([1]);
    // …and another room has nothing of it.
    bindSwapsDoc(new Y.Doc());
    expect(dealAt('mat-x').n).toBe(0);
  });

  it('is nothing where it makes no sense', () => {
    const map = doc.getMap('swaps');
    for (const what of ['made', 'off']) for (const key of ['mat-x:', 'mat-x:-1', 'mat-x:1.5', 'mat-x:1:2', 'sack-x:1', ':1', `mat-${'x'.repeat(17)}:1`]) map.set(`${what}:${key}`, sides);
    map.set('xmade:mat-x:1', sides);
    map.set('made:mat-x:1', { a: 5 });
    map.set('said:mat-x:a', 'x');
    expect([dealAt('mat-x').n, dealAt('mat-x').made.size, saidAt('mat-x', 'a')]).toEqual([0, 0, undefined]);
  });
});

describe('whoever listens', () => {
  it('is told of all of it, until they want to hear no more', () => {
    let heard = 0;
    const stop = subscribeSwaps(() => { heard++; });
    noteSaid('mat-x', 'a', said);
    noteMade('mat-x', { n: 0, ...sides });
    noteOff('mat-x', 3);
    expect(heard).toBe(3);
    stop();
    noteOff('mat-x', 4);
    expect(heard).toBe(3);
  });

  it('can see at a glance if there is anything new', () => {
    const before = swapsChanged();
    expect(swapsChanged()).toBe(before);
    noteSaid('mat-x', 'a', said);
    const then = swapsChanged();
    bindSwapsDoc(new Y.Doc());
    expect(new Set([before, then, swapsChanged()]).size).toBe(3);
  });

  it('hears nothing of a room that is gone', () => {
    doc.destroy();
    noteMade('mat-x', { n: 0, ...sides });
    noteSaid('mat-x', 'a', said);
    noteOff('mat-x', 2);
    expect([dealAt('mat-x').n, saidAt('mat-x', 'a')]).toEqual([0, undefined]);
  });
});
