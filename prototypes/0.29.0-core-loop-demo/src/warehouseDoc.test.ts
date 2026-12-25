// warehouseDoc.ts tests: how little is written down about the racks of a room, and how often it
// is read. (What it says and does: warehouseHere.test.ts.)

import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import { noOre, oreOf } from './ore';
import type { Line } from './warehouse';
import { bindWarehouseDoc, forgetLogs, logsOf, noteLog, notePaid, noteRest, paidFor, restOf } from './warehouseDoc';

const ann = { key: `ann-${'k'.repeat(80)}`, name: 'Ann' };
const bo = { key: 'bo-key', name: 'Bo' };
const line = (over: Partial<Line> = {}): Line => ({ did: 'in', at: 1, crate: 'crate-a', no: 0, what: oreOf({ ice: 3 }), share: 0, ...over });
let doc: Y.Doc;
/** The entries that are changed, one list for each time that the others hear of it. */
let changes: string[][];

beforeEach(() => {
  doc = new Y.Doc();
  bindWarehouseDoc(doc);
  changes = [];
  doc.getMap('racks').observe(({ keysChanged }) => { changes.push([...keysChanged].map(String).sort()); });
});

describe('the records of the racks', () => {
  it('have what a crate has given its share of once, and nothing where that is nothing', () => {
    notePaid('crate-a', 0);
    notePaid('crate-a', 7);
    notePaid('crate-a', 7);
    notePaid('crate-a', 0);
    notePaid('crate-a', 0);
    expect([changes, paidFor('crate-a')]).toEqual([[['paid:crate-a'], ['paid:crate-a']], 0]);
  });

  it('have what a player has put in since the last share of it, under a short name of theirs, once', () => {
    for (const units of [0, 7, 7]) noteRest(ann.key, units);
    noteRest(bo.key, 2);
    expect([changes.length, changes.flat().every((key) => /^rest:\w{1,16}$/.test(key))]).toEqual([2, true]);
    expect([restOf(ann.key), restOf(bo.key), restOf('cy-key')]).toEqual([7, 2, 0]);
    // (Whatever makes no sense there is nothing.)
    for (const wrong of ['7', -7, 1.5, null]) {
      doc.getMap('racks').set(changes[0][0], wrong);
      expect(restOf(ann.key)).toBe(0);
    }
  });

  it('say briefly who did something, and only what there was some of', () => {
    noteLog('rack', { by: ann, lines: [line(), line({ did: 'put', what: noOre() })] });
    const [[key, value]] = [...doc.getMap('racks').entries()] as Array<[string, { lines: Line[] }]>;
    expect(key).toMatch(/^log:rack:\w{1,16}$/);
    expect(value.lines.map(({ what }) => what)).toEqual([{ ice: 3 }, {}]);
    // (It is read as if they were all there.)
    expect(logsOf('rack')).toEqual([{ by: ann, lines: [line(), line({ did: 'put', what: noOre() })] }]);
  });

  it('are read once for as long as they stay the same', () => {
    noteLog('rack', { by: ann, lines: [line()] });
    const before = logsOf('rack');
    doc.getMap('furniture').set('rack', { kind: 'cargo-rack' });
    expect(logsOf('rack')).toBe(before);
    noteLog('rack', { by: bo, lines: [line({ did: 'out' })] });
    expect(logsOf('rack').map(({ by }) => by.name).sort()).toEqual(['Ann', 'Bo']);
  });

  it('are as they are by then for whoever hears of a change', () => {
    const heard: unknown[] = [];
    logsOf('rack');
    doc.getMap('racks').observe(() => { heard.push(logsOf('rack').flatMap(({ lines }) => lines.map(({ at }) => at))); });
    noteLog('rack', { by: ann, lines: [line({ at: 4 })] });
    noteLog('rack', { by: ann, lines: [line({ at: 4 }), line({ at: 5, did: 'out' })] });
    expect(heard).toEqual([[4], [4, 5]]);
  });

  it('lose the log of a rack all at once, or nobody hears of anything', () => {
    for (const by of [ann, bo]) for (const rack of ['rack', 'other']) noteLog(rack, { by, lines: [line()] });
    changes = [];
    forgetLogs('rack');
    forgetLogs('rack');
    expect([changes.map((keys) => keys.length), logsOf('rack'), logsOf('other').length]).toEqual([[2], [], 2]);
  });
});
