/** 🥇 Of two first visits to a new module the earlier one counts, with all that
 *  was changed there since (firstVisit.ts). */
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { asWriter, firstVisitWriter } from './firstVisit';

const T0 = Date.UTC(2026, 11, 22, 19);
const HOUR = 3_600_000;

/** A computer that made its first visit at `at`. */
function visited(at: number, player: string, own?: number, random?: () => number): Y.Doc {
  const doc = new Y.Doc();
  if (own !== undefined) doc.clientID = own;
  asWriter(doc, firstVisitWriter(at, random), () => {
    doc.transact(() => {
      doc.getMap('roomInfo').set('owner', player);
      doc.getMap('roomInfo').set('name', 'module-abc123');
    });
    doc.getMap('furniture').set('sofa', { x: 0 });
    doc.getMap('furniture').set('lamp', { x: 1 });
  });
  return doc;
}

/** What both docs say once they met, whichever hears of the other first. */
function met(a: Y.Doc, b: Y.Doc): unknown {
  const said = [[a, b], [b, a]].map(([first, then]) => {
    const doc = new Y.Doc();
    for (const from of [first, then]) Y.applyUpdate(doc, Y.encodeStateAsUpdate(from));
    return { ...doc.getMap('roomInfo').toJSON(), ...doc.getMap('furniture').toJSON() };
  });
  expect(said[0]).toEqual(said[1]);
  return said[0];
}

describe('two first visits to one module', () => {
  it.each([[1, 0xffffffff], [0xffffffff, 1]])('keep the earlier one, and what was changed after it (writers %i and %i)', (early, late) => {
    const desktop = visited(T0, 'desktop', early);
    desktop.getMap('roomInfo').set('name', 'Greenhouse');
    desktop.getMap('furniture').set('sofa', { x: 4 });
    desktop.getMap('furniture').delete('lamp');
    const laptop = visited(T0 + 2 * HOUR, 'laptop', late);
    expect(met(desktop, laptop)).toEqual({ owner: 'desktop', name: 'Greenhouse', sofa: { x: 4 } });
  });

  it('keep the earlier one also where the later is made up for by somebody who was in there before', () => {
    // The laptop's player walked in first of all. Their list came in once the other visit was made.
    const laptop = new Y.Doc();
    laptop.getMap('roomInfo').set('seen', 'laptop');
    asWriter(laptop, firstVisitWriter(T0 + HOUR), () => laptop.getMap('roomInfo').set('owner', 'laptop'));
    expect(met(visited(T0, 'desktop'), laptop)).toMatchObject({ owner: 'desktop', seen: 'laptop' });
    expect(met(visited(T0 + 2 * HOUR, 'desktop'), laptop)).toMatchObject({ owner: 'laptop', name: 'module-abc123' });
  });

  it('add up where each changed something else', () => {
    const desktop = visited(T0, 'desktop');
    const laptop = visited(T0 + HOUR, 'laptop');
    laptop.getMap('furniture').set('chair', { x: 2 });
    expect(met(desktop, laptop)).toMatchObject({ owner: 'desktop', chair: { x: 2 }, sofa: { x: 0 } });
  });
});

describe('the number of a first visit', () => {
  const lowest = (): number => 0;
  const highest = (): number => 1 - 2 ** -53;

  it('goes down with time, whatever is drawn, and is exact on any clock', () => {
    const times = [0, Date.UTC(2026, 0, 1), T0, T0 + 1000, Date.UTC(2100, 0, 1), Date.UTC(2300, 0, 1)];
    expect(times.flatMap((at) => [firstVisitWriter(at, lowest), firstVisitWriter(at, highest)]).every(Number.isSafeInteger)).toBe(true);
    expect(firstVisitWriter(0, highest)).toBe(Number.MAX_SAFE_INTEGER);
    expect(firstVisitWriter(Date.UTC(2300, 0, 1), lowest)).toBe(0);
    for (const at of [T0, T0 + HOUR, Date.UTC(2100, 0, 1)]) {
      expect(firstVisitWriter(at, lowest)).toBeGreaterThan(firstVisitWriter(at + 1000, highest));
    }
  });

  it('is drawn anew for each visit in one second, and one of them counts on every computer', () => {
    const drawn = new Set(Array.from({ length: 50 }, () => firstVisitWriter(T0)));
    expect(drawn.size).toBeGreaterThan(45);
    expect(met(visited(T0, 'desktop', 1, lowest), visited(T0, 'laptop', 2, highest))).toMatchObject({ owner: 'laptop' });
    expect(met(visited(T0, 'desktop', 1, highest), visited(T0, 'laptop', 2, lowest))).toMatchObject({ owner: 'desktop' });
  });

  it('leaves the doc its own number, also when the visit fails', () => {
    const doc = new Y.Doc();
    const own = doc.clientID;
    asWriter(doc, 7, () => expect(doc.clientID).toBe(7));
    expect(() => asWriter(doc, 7, () => { throw new Error('no'); })).toThrow('no');
    expect(doc.clientID).toBe(own);
  });
});
