// oreDoc.ts tests: digging together, days, and whatever else is in the map.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

let player = 'ann';
vi.mock('./identity', () => ({ getPlayerId: () => player }));

import { bindOreDoc, cuttingAt, digUnit, othersCutting, readDug, subscribeDig } from './oreDoc';
import { rocksOfDay } from './ringRocks';

const DAY = 20_810;
const NOW = DAY * 86_400_000 + 1000;
const rocks = rocksOfDay(DAY);
const [seam, other] = rocks[0].seams;

let doc: Y.Doc;
beforeEach(() => {
  player = 'ann';
  doc = new Y.Doc();
  bindOreDoc(doc);
});

/** Two games that have not heard of each other meet. */
function meet(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

describe('what is dug', () => {
  it('is what everyone took together, even two who dug at the same moment', () => {
    const theirs = new Y.Doc();
    digUnit(DAY, seam.id, NOW);
    digUnit(DAY, seam.id, NOW);
    player = 'ben';
    bindOreDoc(theirs);
    digUnit(DAY, seam.id, NOW);
    digUnit(DAY, other.id, NOW);
    meet(doc, theirs);
    for (const d of [doc, theirs]) {
      bindOreDoc(d);
      expect(readDug(DAY, rocks)).toEqual(new Map([[seam.id, 3], [other.id, 1]]));
    }
  });

  it('keeps what a player dug when they dig on with an older copy of the room', () => {
    digUnit(DAY, seam.id, NOW);
    const older = new Y.Doc();
    Y.applyUpdate(older, Y.encodeStateAsUpdate(doc));
    digUnit(DAY, seam.id, NOW);
    digUnit(DAY, seam.id, NOW);
    // This computer after a reload, or another one of theirs.
    bindOreDoc(older);
    digUnit(DAY, seam.id, NOW);
    meet(doc, older);
    expect(readDug(DAY, rocks).get(seam.id)).toBe(4);
  });

  it('is never more than a seam held', () => {
    for (let i = 0; i < seam.units; i++) digUnit(DAY, seam.id, NOW);
    player = 'ben';
    digUnit(DAY, seam.id, NOW);
    expect(readDug(DAY, rocks).get(seam.id)).toBe(seam.units);
  });

  it('starts over each day, and clears away the days before the last', () => {
    digUnit(DAY, seam.id, NOW);
    expect(readDug(DAY + 1, rocksOfDay(DAY + 1)).size).toBe(0);
    const keys = () => [...doc.getMap('oreDig').keys()].map((key) => key.slice(0, key.lastIndexOf(':')));
    digUnit(DAY + 1, '0:0', NOW);
    expect(keys()).toEqual([`d${DAY}:ann`, `d${DAY + 1}:ann`]);
    digUnit(DAY + 2, '0:0', NOW);
    expect(keys()).toEqual([`d${DAY + 1}:ann`, `d${DAY + 2}:ann`]);
  });

  it('reads nothing into what is no dig record', () => {
    const map = doc.getMap('oreDig');
    map.set(`d${DAY}:a:1`, { v: 1, at: NOW, n: { [seam.id]: 2, [other.id]: -1, '9:9': 4, x: 3, __proto__: 5 } });
    map.set(`d${DAY}:b:1`, { v: 2, at: NOW, n: { [seam.id]: 2 } });
    map.set(`d${DAY}:c:1`, { v: 1, n: { [seam.id]: 2 } });
    map.set(`d${DAY}:d:1`, 'junk');
    map.set(`d${DAY}:e:1`, { v: 1, at: NOW, n: { [seam.id]: 1.5 } });
    map.set(`d${DAY}:${'x'.repeat(200)}:1`, { v: 1, at: NOW, n: { [seam.id]: 2 } });
    map.set('soon', { v: 1, at: NOW, n: { [seam.id]: 2 } });
    map.set(`d${DAY}:f`, { v: 1, at: NOW, n: { [seam.id]: 2 } });
    expect(readDug(DAY, rocks)).toEqual(new Map([[seam.id, 2]]));
  });

  it('keeps digging without a room, and tells its listeners', () => {
    const heard = vi.fn();
    const stop = subscribeDig(heard);
    doc.destroy();
    digUnit(DAY, seam.id, NOW);
    expect(readDug(DAY, rocks).get(seam.id)).toBe(1);
    expect(heard).toHaveBeenCalled();
    stop();
  });
});

describe('where the others cut', () => {
  it('is known while they are at it, and never says where I am', () => {
    cuttingAt(DAY, seam.id, NOW);
    expect(othersCutting(DAY, NOW).size).toBe(0);
    player = 'ben';
    expect(othersCutting(DAY, NOW + 5000)).toEqual(new Map([['ann', seam.id]]));
    expect(othersCutting(DAY, NOW + 60_000).size).toBe(0);
    player = 'ann';
    cuttingAt(DAY, null, NOW + 6000);
    player = 'ben';
    expect(othersCutting(DAY, NOW + 6000).size).toBe(0);
  });

  it('is what they said last, whichever visit it was in', () => {
    cuttingAt(DAY, seam.id, NOW);
    bindOreDoc(doc); // back aboard, the first visit cut off in the middle
    cuttingAt(DAY, other.id, NOW + 1000);
    player = 'ben';
    expect(othersCutting(DAY, NOW + 2000)).toEqual(new Map([['ann', other.id]]));
    player = 'ann';
    cuttingAt(DAY, null, NOW + 3000);
    player = 'ben';
    expect(othersCutting(DAY, NOW + 3000).size).toBe(0);
  });

  it('writes nothing for a cutter that was at no seam', () => {
    cuttingAt(DAY, null, NOW);
    expect(doc.getMap('oreDig').size).toBe(0);
    digUnit(DAY, seam.id, NOW);
    cuttingAt(DAY, null, NOW);
    const before = Y.encodeStateVector(doc);
    cuttingAt(DAY, null, NOW + 1);
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(readDug(DAY, rocks).get(seam.id)).toBe(1);
  });
});
