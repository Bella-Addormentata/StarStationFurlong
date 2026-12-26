// swapsDoc.ts tests: what two players said, and what came of it, is in their room as it was
// written, and what others wrote there that makes no sense is nothing.

import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { noOre, oreOf } from './ore';
import type { Round, Said, Sides } from './swaps';
import { KEPT, bindSwapsDoc, dealAt, dealsIn, noteMade, noteOff, noteSaid, saidAt, subscribeSwaps, swapsChanged } from './swapsDoc';

const sides: Sides = { a: oreOf({ iron: 10 }), b: oreOf({ ice: 5 }) };
const none: Sides = { a: noOre(), b: noOre() };
const said: Said = { n: 2, to: sides, put: 15, pack: 'p' };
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
    expect(dealAt('mat-x')).toEqual({ n: 0, made: [], gave: none });
    const more = round(4, sides, { a: oreOf({ copper: 1 }), b: oreOf({ ice: 1 }) });
    noteMade('mat-x', round(0));
    noteMade('mat-x', more);
    noteMade('mat-y', round(9));
    const deal = { n: 5, made: [round(0), more], gave: { a: oreOf({ iron: 10, copper: 1 }), b: oreOf({ ice: 6 }) } };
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

  it('is written down once', () => {
    noteMade('mat-x', round(3));
    const before = Y.encodeStateVector(doc);
    noteMade('mat-x', round(3));
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });

  it('is kept for the last few rounds, and with them all that was swapped before those', () => {
    const made = (mat = 'mat-x'): number[] => dealAt(mat).made.map(({ n }) => n);
    const one: Sides = { a: oreOf({ iron: 1 }), b: oreOf({ ice: 2 }) };
    noteMade('mat-y', round(0));
    // (One of the rounds was off.)
    for (let n = 1; n <= KEPT + 4; n++) if (n !== 2) noteMade('mat-x', round(n, dealAt('mat-x').gave, one));
    const [last, left] = [KEPT + 4, Array.from({ length: KEPT }, (_, i) => i + 5)];
    expect([made(), dealAt('mat-x').gave, made('mat-y')]).toEqual([left, { a: oreOf({ iron: last - 1 }), b: oreOf({ ice: 2 * (last - 1) }) }, [0]]);
    // A pack says so again that was there last when one of the others was made: that is no news.
    noteMade('mat-x', round(3, none, one));
    expect([made(), doc.getMap('swaps').has('made:mat-x:3')]).toEqual([left, false]);
    // But it is, wherever a room has lost all but the first few.
    bindSwapsDoc(doc = new Y.Doc());
    noteMade('mat-x', round(1, none, one));
    noteMade('mat-x', round(last, { a: oreOf({ iron: last - 2 }), b: oreOf({ ice: 2 * (last - 2) }) }, one));
    expect([made(), dealAt('mat-x').gave.a.iron]).toEqual([[last], last - 1]);
  });

  it('is what the room has by now, for whoever hears of a change first', () => {
    const heard: number[] = [];
    // (Some hear of it before this map does.)
    doc.getMap('furniture').observe(() => { heard.push(dealAt('mat-x').n); });
    expect(dealAt('mat-x').n).toBe(0);
    doc.transact(() => {
      doc.getMap('furniture').set('x', 1);
      noteMade('mat-x', round(0));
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
    map.set('xmade:mat-x:1', round(1));
    for (const [i, wrong] of [{ ...round(1), a: 5 }, sides, 5, 'x', null].entries()) map.set(`made:mat-x:${i}`, wrong);
    map.set('said:mat-x:a', 'x');
    expect([dealAt('mat-x'), saidAt('mat-x', 'a')]).toEqual([{ n: 0, made: [], gave: none }, undefined]);
    // (Its number is in its name, whatever else it says.)
    map.set('made:mat-x:1', round(7));
    expect(dealAt('mat-x').n).toBe(2);
  });
});

describe('whoever listens', () => {
  it('is told of all of it, until they want to hear no more', () => {
    let heard = 0;
    const stop = subscribeSwaps(() => { heard++; });
    noteSaid('mat-x', 'a', said);
    noteMade('mat-x', round(0));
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
    noteMade('mat-y', round(0));
    expect(dealAt('mat-y').n).toBe(1);
    doc.destroy();
    noteMade('mat-x', round(0));
    noteSaid('mat-x', 'a', said);
    noteOff('mat-x', 2);
    expect([dealAt('mat-x').n, dealAt('mat-y').n, saidAt('mat-x', 'a')]).toEqual([0, 0, undefined]);
  });
});
