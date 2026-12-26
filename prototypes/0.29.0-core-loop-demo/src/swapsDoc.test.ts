// swapsDoc.ts tests: what two players said, and what came of it, is in their room as it was
// written, and what others wrote there that makes no sense is nothing.

import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { noOre, oreOf } from './ore';
import type { Round, Said, Sides } from './swaps';
import { bindSwapsDoc, dealAt, dealsIn, noteMade, noteOff, noteSaid, saidAt, subscribeSwaps, swapsChanged } from './swapsDoc';

const sides: Sides = { a: oreOf({ iron: 10 }), b: oreOf({ ice: 5 }) };
const none: Sides = { a: noOre(), b: noOre() };
const said: Said = { n: 2, to: sides, put: 15, pack: 'p', at: 'q' };
const round = (n: number, before = none, of = sides): Round => ({ n, ...of, before });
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
    expect(dealAt('mat-x')).toEqual({ n: 0, made: new Map(), gave: none });
    const more = round(4, none, { a: oreOf({ copper: 1 }), b: oreOf({ ice: 1 }) });
    noteMade('mat-x', 'p', round(0));
    noteMade('mat-x', 'q', more);
    noteMade('mat-y', 'p', round(9));
    const deal = { n: 5, made: new Map([['p', round(0)], ['q', more]]), gave: { a: oreOf({ iron: 10, copper: 1 }), b: oreOf({ ice: 6 }) } };
    expect([dealAt('mat-x'), dealsIn(doc).get('mat-x')]).toEqual([deal, deal]);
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

  it('is one record for each computer that any was made at, which is only ever written anew with more', () => {
    noteMade('mat-x', 'p', round(3));
    noteMade('mat-x', 'q', round(1));
    const before = Y.encodeStateVector(doc);
    // A pack says so again that was there last when that was made: that is no news…
    for (const n of [3, 1]) noteMade('mat-x', 'p', round(n));
    expect(Y.encodeStateVector(doc)).toEqual(before);
    // …but it is if more was made with it since.
    noteMade('mat-x', 'p', round(7, sides));
    expect([doc.getMap('swaps').size, dealAt('mat-x').n, dealAt('mat-x').gave]).toEqual([2, 8, { a: oreOf({ iron: 30 }), b: oreOf({ ice: 15 }) }]);
  });

  it('forgets none of what was made at two computers without each other, nor counts any twice, whoever hears of what first', () => {
    const other = new Y.Doc();
    noteMade('mat-x', 'p', round(0));
    bindSwapsDoc(other);
    // (Many more at the one than at the other.)
    for (let n = 0; n < 20; n++) noteMade('mat-x', 'q', round(n, { a: oreOf({ iron: 10 * n }), b: oreOf({ ice: 5 * n }) }));
    for (const [to, from] of [[doc, other], [other, doc]]) Y.applyUpdate(to, Y.encodeStateAsUpdate(from));
    for (const one of [doc, other]) {
      bindSwapsDoc(one);
      noteMade('mat-x', 'q', round(4, { a: oreOf({ iron: 40 }), b: oreOf({ ice: 20 }) }));
      expect([dealAt('mat-x').n, dealAt('mat-x').gave, one.getMap('swaps').size]).toEqual([20, { a: oreOf({ iron: 210 }), b: oreOf({ ice: 105 }) }, 2]);
    }
  });

  it('is what the room has by now, for whoever hears of a change first', () => {
    const heard: number[] = [];
    // (Some hear of it before this map does.)
    doc.getMap('furniture').observe(() => { heard.push(dealAt('mat-x').n); });
    expect(dealAt('mat-x').n).toBe(0);
    doc.transact(() => {
      doc.getMap('furniture').set('x', 1);
      noteMade('mat-x', 'p', round(0));
    });
    expect(heard).toEqual([1]);
    // (It is read once, for as long as nothing changes.)
    expect(dealAt('mat-x')).toBe(dealAt('mat-x'));
    // …and another room has nothing of it.
    bindSwapsDoc(new Y.Doc());
    expect(dealAt('mat-x').n).toBe(0);
  });

  it('is nothing where it makes no sense', () => {
    const map = doc.getMap('swaps');
    for (const what of ['made', 'off']) for (const key of ['mat-x:', 'mat-x:-1', 'mat-x:1.5', 'mat-x:1:2', 'sack-x:1', ':1', `mat-${'x'.repeat(17)}:1`]) map.set(`${what}:${key}`, round(1));
    for (const key of ['xmade:mat-x:1', `made:mat-x:${'p'.repeat(17)}`, 'off:mat-x:p', 'off:mat-x:1p']) map.set(key, round(1));
    for (const [i, wrong] of [{ ...round(1), a: 5 }, { ...round(1), n: -1 }, sides, 5, 'x', null].entries()) map.set(`made:mat-x:${i}`, wrong);
    map.set('said:mat-x:a', 'x');
    expect([dealAt('mat-x'), saidAt('mat-x', 'a')]).toEqual([{ n: 0, made: new Map(), gave: none }, undefined]);
    map.set('made:mat-x:1', round(7));
    expect(dealAt('mat-x').n).toBe(8);
  });
});

describe('whoever listens', () => {
  it('is told of all of it, until they want to hear no more', () => {
    let heard = 0;
    const stop = subscribeSwaps(() => { heard++; });
    noteSaid('mat-x', 'a', said);
    noteMade('mat-x', 'p', round(0));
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
    noteMade('mat-y', 'p', round(0));
    expect(dealAt('mat-y').n).toBe(1);
    doc.destroy();
    noteMade('mat-x', 'p', round(0));
    noteSaid('mat-x', 'a', said);
    noteOff('mat-x', 2);
    expect([dealAt('mat-x').n, dealAt('mat-y').n, saidAt('mat-x', 'a')]).toEqual([0, 0, undefined]);
  });
});
