// warehouse.ts tests: how much of what goes into a rack is for the room, and what its log keeps.

import { describe, expect, it } from 'vitest';
import { noOre, oreOf, oreTotal } from './ore';
import { PARTS, SHARES, asLog, asShare, dueOf, dueWords, newest, noted, oreIn, outOf, shareNews, shareWords } from './warehouse';
import type { Line } from './warehouse';

describe('the room’s share', () => {
  it('is every tenth or twentieth unit, however few go in at a time, and never more', () => {
    const none = { tally: 0, gave: 0 };
    const all = [dueOf(20, none, 50), dueOf(10, none, 50), dueOf(20, none, 19), dueOf(20, { tally: 19, gave: 0 }, 1), dueOf(20, none, 1), dueOf(20, { tally: 38, gave: 1 }, 23)];
    expect(all.map(({ due, parts }) => [due, parts])).toEqual([[2, 50], [5, 100], [0, 19], [1, 1], [0, 1], [2, 23]]);
    for (const share of [10, 20] as const) {
      for (const bits of [[1], [7], [50], [3, 19, 20, 1]]) {
        let [into, gave, tally] = [0, 0, 0];
        for (let i = 0; i < 100; i++) {
          const units = bits[i % bits.length];
          const now = dueOf(share, { tally, gave }, units);
          [into, gave, tally] = [into + units, gave + now.due, tally + now.parts];
          expect(gave).toBe(Math.floor(into / share));
        }
      }
    }
  });

  it('is none of what has given it, though that be more than there is, and none where nothing is asked', () => {
    const before = { tally: 19, gave: 0 };
    expect([dueOf(10, before, 0), dueOf(10, before, -30), dueOf(0, before, 50)]).toEqual(Array(3).fill({ due: 0, parts: 0 }));
  });

  it('goes on from what was asked before, as that changes', () => {
    // Nine units at one in ten, or eighteen at one in twenty, come to the same.
    expect([dueOf(20, { tally: 18, gave: 0 }, 1).due, dueOf(20, { tally: 18, gave: 0 }, 2).due, dueOf(10, { tally: 18, gave: 0 }, 1).due]).toEqual([0, 1, 1]);
  });

  it('makes up for what was given twice, and asks for nothing that was not given when it was due', () => {
    // Two units went at the same time for one that was due. The next that would be is free then.
    const twice = { tally: 22, gave: 2 };
    expect([dueOf(10, twice, 9).due, dueOf(10, twice, 18).due, dueOf(10, twice, 19).due]).toEqual([0, 0, 1]);
    // Two computers that had lost touch with each other put in nineteen each, and none was due.
    const none = { tally: 38, gave: 0 };
    expect([dueOf(20, none, 1).due, dueOf(20, none, 2).due, dueOf(20, none, 22).due]).toEqual([0, 1, 2]);
  });

  it('is never more than the share of what goes in, and one, whatever somebody wrote down', () => {
    for (const { tally, gave } of [{ tally: 1e15, gave: 0 }, { tally: 0, gave: 1e15 }, { tally: Number.MAX_SAFE_INTEGER * 3, gave: 1 }]) {
      for (const units of [1, 10, 15]) {
        const { due } = dueOf(10, { tally, gave }, units);
        expect([due >= 0, due <= Math.ceil(units / 10)]).toEqual([true, true]);
      }
    }
    expect(SHARES.filter((share) => share > 0).every((share) => Number.isInteger(PARTS / share))).toBe(true);
  });

  it('is out of what there is the most of, as far as that goes', () => {
    const ore = oreOf({ iron: 3, ice: 8, copper: 5 });
    expect([outOf(ore, 2), outOf(ore, 10), outOf(ore, 14), outOf(ore, 99), outOf(ore, 0)]).toEqual([
      oreOf({ ice: 2 }), oreOf({ ice: 8, copper: 2 }), oreOf({ ice: 8, copper: 5, iron: 1 }), ore, noOre(),
    ]);
  });

  it('is of ore and ice, and of nothing else', () => {
    expect(oreIn({ ...oreOf({ iron: 3, ice: 4 }), beam: 5, pipe: 1 })).toBe(7);
  });

  it('is one of three, out of a record', () => {
    expect(SHARES.map(asShare)).toEqual([0, 20, 10]);
    expect([undefined, null, '10', 5, 1, -10, NaN, {}].map(asShare)).toEqual(Array(8).fill(0));
  });

  it('is told before anything goes in', () => {
    expect([shareWords(0), shareWords(20)]).toEqual(['', 'Of every 20 units of ore and ice that you put in, 1 is for this room.']);
    expect([dueWords(0, 'that'), dueWords(1, 'that'), dueWords(2, 'what you have there')]).toEqual(['', '1 unit of that is for this room.', '2 units of what you have there are for this room.']);
    expect(shareNews(oreOf({ iron: 3, ice: 1 }))).toBe('🏬 This room got 3 iron ore and 1 ice as its share of what others put in its racks. You can take that out at any rack, or on the PACK page of your phone.');
  });
});

const line = (over: Partial<Line> = {}): Line => ({ did: 'in', at: 1000, crate: 'crate-a', no: 0, what: oreOf({ iron: 5 }), share: 0, ...over });
const MINUTE = 60_000;

describe('what is kept of what a player did at a rack', () => {
  it('has what goes in or out bit by bit as one line', () => {
    const first = noted([], line({ share: 1 }));
    expect(noted(first, line({ at: 1000 + 9 * MINUTE, what: oreOf({ iron: 1, ice: 2 }), share: 2 }))).toEqual([line({ at: 1000 + 9 * MINUTE, what: oreOf({ iron: 6, ice: 2 }), share: 3 })]);
    // (A clock that was put back in between makes no difference.)
    expect(noted(first, line({ at: -MINUTE }))).toHaveLength(1);
    for (const other of [{ at: 1000 + 10 * MINUTE }, { at: 1000 - 10 * MINUTE }, { crate: 'crate-b' }, { no: 1 }, { did: 'out' }] as Array<Partial<Line>>) {
      expect(noted(first, line(other)), JSON.stringify(other)).toEqual([...first, line(other)]);
    }
    const crate = noted([], line({ did: 'put' }));
    expect([noted(crate, line({ did: 'put' })), noted(crate, line({ did: 'took' }))].map((lines) => lines.length)).toEqual([2, 2]);
    expect(noted(noted([], line({ did: 'out' })), line({ did: 'out' }))).toEqual([line({ did: 'out', what: oreOf({ iron: 10 }) })]);
  });

  it('is what came last', () => {
    let lines: Line[] = [];
    for (let i = 1; i <= 20; i++) lines = noted(lines, line({ no: i }));
    expect(lines.map(({ no }) => no)).toEqual([13, 14, 15, 16, 17, 18, 19, 20]);
  });
});

describe('what went in and out of a rack', () => {
  const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];

  it('is told of all players together, the newest first', () => {
    const logs = [{ by: ann, lines: [1, 4, 5, 5].map((at, no) => line({ at, no })) }, { by: bo, lines: [2, 3, 9].map((at) => line({ at })) }];
    expect(newest(logs).map(({ by, at, no }) => [by.name, at, no])).toEqual([['Bo', 9, 0], ['Ann', 5, 3], ['Ann', 5, 2], ['Ann', 4, 1], ['Bo', 3, 0], ['Bo', 2, 0], ['Ann', 1, 0]]);
    expect(newest(Array.from({ length: 5 }, () => ({ by: ann, lines: Array(8).fill(line()) })))).toHaveLength(12);
    expect(newest([])).toEqual([]);
  });

  it('is read out of a record, and nothing that makes no sense', () => {
    const good = { did: 'in', at: 5, crate: 'crate-a', no: 3, what: { iron: 2 }, share: 1 };
    const read = (over: object): unknown => asLog({ by: ann, lines: [{ ...good, ...over }] })?.lines[0];
    expect(asLog({ by: ann, lines: [good] })).toEqual({ by: ann, lines: [line({ at: 5, no: 3, what: oreOf({ iron: 2 }), share: 1 })] });
    for (const did of ['out', 'put', 'took']) expect(read({ did })).toMatchObject({ did });
    // 📚 A bookshelf has one, too.
    expect(read({ crate: 'shelf-a' })).toMatchObject({ crate: 'shelf-a' });
    for (const over of [{ did: 'ate' }, { at: '5' }, { at: Infinity }, { crate: 7 }, { crate: 'sofa' }, { no: -1 }, { no: 1.5 }, { what: undefined }, { what: { iron: 'x' } }, { what: { iron: 1_000_001 } }, { did: 'out', what: {} }]) {
      expect(read(over), JSON.stringify(over)).toBeUndefined();
    }
    // A crate may well have nothing in it, and a share that makes no sense is none.
    expect([read({ did: 'put', what: null }), read({ did: 'took', what: {} })].map((one) => oreTotal((one as Line).what))).toEqual([0, 0]);
    for (const share of [undefined, -1, 0.5, 'x']) expect(read({ share })).toMatchObject({ share: 0 });
    for (const none of [null, undefined, 5, {}, { by: ann }, { by: {}, lines: [] }, { by: ann, lines: 'x' }]) expect(asLog(none)).toBeNull();
    expect(asLog({ by: ann, lines: [null, 3, ...Array.from({ length: 20 }, (_, no) => ({ ...good, no }))] })?.lines.map(({ no }) => no)).toEqual([12, 13, 14, 15, 16, 17, 18, 19]);
  });
});
