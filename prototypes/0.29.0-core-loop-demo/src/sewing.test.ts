/**
 * ✂️ Cutting and sewing by hand (sewing.ts): the scissors follow the pointer along a line, the needle goes from hole to hole, and
 * what others wrote of it.
 */
import { describe, expect, it } from 'vitest';
import { readyCuts } from './cuts';
import { EDGE_SPOTS, OFF_MOST, isInside, lyingAt, outlineOf, piecesOf, type PieceId, type Spot } from './garment';
import { KNITS } from './knitTestKit';
import { REACH, asSewing, asStage, createCutting, createStitching, cutBy, garmentOf, lineTo, nextOf, noStage, offOf, seamsOf, steadied, stepsOf, stopped, type Cutting, type Sewing } from './sewing';

const ANN = { key: 'ann', name: 'Ann' };
const [sweater, vest, dress] = readyCuts();
const sewing: Sewing = { by: ANN, at: 5, roll: 'crate-a', knit: KNITS[1], cut: sweater };

const square: Spot[] = [[10, 10], [30, 10], [30, 30], [10, 30]];
/** Around it, so far outside of the line, from the middle of its upper side on. */
const around = (off: number, back = false): Spot[] => {
  const spots: Spot[] = [[20, 10 - off], [30 + off, 10 - off], [30 + off, 30 + off], [10 - off, 30 + off], [10 - off, 10 - off], [20, 10 - off]];
  return back ? spots.reverse() : spots;
};
const go = (cutting: Cutting, spots: readonly Spot[]): void => {
  cutting.press(spots[0]);
  for (const spot of spots.slice(1)) cutting.move(spot);
  cutting.lift();
};

describe('the scissors', () => {
  it('cut all the way around, whichever way, also with a quick hand that is in few places', () => {
    for (const back of [false, true]) {
      const cutting = createCutting(square);
      go(cutting, around(0, back));
      expect([cutting.done, cutting.part]).toEqual([true, 1]);
      expect(Math.max(...cutting.edge().map(Math.abs))).toBeLessThan(0.1);
    }
  });

  it('write down how far off the line they were: outwards, or inwards, and at most so far', () => {
    const mean = (off: number, back = false): number => {
      const cutting = createCutting(square);
      go(cutting, around(off, back));
      expect(cutting.done).toBe(true);
      return cutting.edge().reduce((sum, one) => sum + one, 0) / EDGE_SPOTS;
    };
    expect(mean(0.6)).toBeCloseTo(0.6, 1);
    expect(mean(0.6, true)).toBeCloseTo(0.6, 1);
    expect(mean(-0.6)).toBeCloseTo(-0.6, 1);
    expect(mean(2)).toBeCloseTo(OFF_MOST, 1);
  });

  it('say where it was: the edge begins at the first spot of the outline, wherever they began to cut', () => {
    // Only the left side is cut too wide.
    const line: Spot[] = [[20, 30], [10, 30], [9, 28], [9, 12], [10, 10], [30, 10], [30, 30], [20, 30]];
    const one = createCutting(square);
    go(one, line);
    const other = createCutting(square);
    go(other, [...line].reverse());
    for (const edge of [one.edge(), other.edge()]) {
      const side = (from: number): number => Math.max(...edge.slice(from + 2, from + 6).map(Math.abs));
      for (const from of [0, 8, 16]) expect(side(from)).toBeLessThan(0.1);
      expect(side(24)).toBeCloseTo(1, 1);
    }
  });

  it('wait where the line was left, until the pointer is there again', () => {
    const cutting = createCutting(square);
    expect([cutting.press([20, 20]), cutting.from]).toEqual([false, null]);
    expect(cutting.press([20, 10.5])).toBe(true);
    cutting.move([26, 10]);
    const part = cutting.part;
    expect(part).toBeCloseTo(6 / 80, 2);
    cutting.move([26, 20]);
    expect([cutting.lost, cutting.part - part < 0.04]).toEqual([true, true]);
    const [, y] = cutting.at!;
    expect(y).toBe(10);
    cutting.lift();
    // Not from the other side of it, and not with the pointer up.
    expect([cutting.press([10, 25]), cutting.lost]).toEqual([false, false]);
    cutting.move([30, 12]);
    expect(cutting.press(cutting.at!)).toBe(true);
    cutting.move([30, 10]);
    cutting.move([30, 30]);
    expect(cutting.part).toBeCloseTo(30 / 80, 2);
    expect(cutting.done).toBe(false);
  });

  it('can’t be led over the line to its end at once', () => {
    const cutting = createCutting(square);
    cutting.press([20, 10]);
    // To and fro where it begins.
    for (let i = 0; i < 20; i++) cutting.move([20 + (i % 2 ? 1.5 : -1.5), 10]);
    expect(cutting.part).toBeLessThan(0.05);
  });

  it('go around every piece of all that there is', () => {
    for (const { shape, lay } of [sweater, vest, dress]) {
      for (const id of piecesOf(shape)) {
        const line = lyingAt(shape, id, lay[id]!);
        const cutting = createCutting(line);
        // (A hand that shakes a little.)
        go(cutting, [...line, line[0]].map(([x, y], i): Spot => [x + 0.3 * Math.sin(i * 2), y + 0.3 * Math.cos(i * 3)]));
        expect([id, cutting.done, offOf(cutting.edge()) < 0.35]).toEqual([id, true, true]);
      }
    }
  });

  it('go straighter the more somebody has sewn', () => {
    const edge = [1, -1, 0.5];
    expect([steadied(edge, 0), steadied(edge, 50), steadied(edge, 100)]).toEqual([[1, -1, 0.5], [0.55, -0.55, 0.28], [0.1, -0.1, 0.05]]);
    // 🔧 And half as far off with good shears.
    expect(steadied(edge, 0, 0.5)).toEqual([0.5, -0.5, 0.25]);
    expect([offOf(edge).toFixed(2), offOf([])]).toEqual(['0.83', 0]);
    expect(REACH).toBeGreaterThan(OFF_MOST);
  });
});

describe('the needle', () => {
  const holes: Spot[] = [[0, 0], [3, 2], [6, 0], [9, 2]];
  it('goes through one hole after the other, as long as it is held', () => {
    const stitching = createStitching(holes);
    stitching.move([0, 0]);
    expect(stitching.through).toBe(0);
    stitching.press([0.5, 0.5]);
    stitching.move([9, 2]);
    // (Straight there it misses the second one… it comes near enough.)
    expect(stitching.through).toBeGreaterThanOrEqual(1);
    stitching.lift();
    stitching.move([3, 2]);
    const { through } = stitching;
    for (const hole of holes.slice(through)) stitching.press(hole);
    expect([stitching.done, stitching.through]).toEqual([true, 4]);
  });

  it('has a seam for each side, each sleeve and the collar, with holes in the pieces', () => {
    const names = (shape: typeof sweater.shape): string[] => seamsOf(shape).map(({ name }) => name);
    expect(names(sweater.shape)).toEqual(['ONE SIDE', 'THE OTHER SIDE', 'LEFT SLEEVE', 'RIGHT SLEEVE']);
    expect(names({ ...vest.shape, collar: 2 })).toEqual(['ONE SIDE', 'THE OTHER SIDE', 'COLLAR']);
    for (const shape of [sweater.shape, dress.shape, { ...vest.shape, collar: 1 }]) {
      for (const { piece, holes: all, folded } of seamsOf(shape)) {
        const { spots, size } = outlineOf(shape, piece);
        expect(all).toHaveLength(12);
        for (const [x, y] of all) expect([Math.abs(x) <= size.w / 2, Math.abs(y) <= size.h / 2, !folded || x > -1]).toEqual([true, true, true]);
        expect(all.filter((hole) => isInside(spots, hole)).length).toBeGreaterThan(9);
      }
    }
    // The two sides are on different sides.
    const [one, other] = seamsOf(sweater.shape);
    expect([one.holes[6][0] > 5, other.holes[6][0] < -5]).toEqual([true, true]);
  });
});

describe('⚙️ a FABRIC CUTTER', () => {
  const stage = { ...noStage(5), cut: ['back' as const], cutter: { id: 'cutter', at: 10_000 } };
  it('cuts what is left, one piece after the other, and is as far in every game', () => {
    expect(cutBy(sewing, noStage(5), 10_000)).toBeNull();
    const begun = cutBy(sewing, stage, 10_000)!;
    expect(begun).toMatchObject({ done: [], now: 'front', around: 0, part: 0 });
    expect(begun.left).toBeGreaterThan(20_000);
    expect(begun.left).toBeLessThan(180_000);
    const seen: Array<string | null> = [];
    let last = 0;
    for (let at = 9_000; at <= 10_000 + begun.left + 500; at += 250) {
      const { now, part, done, left } = cutBy(sewing, stage, at)!;
      if (seen.at(-1) !== now) seen.push(now);
      expect([part >= last, done.includes('back'), Math.abs(left - (begun.left - Math.max(0, at - 10_000))) < 1 || part === 1]).toEqual([true, false, true]);
      last = part;
    }
    expect([seen, last]).toEqual([['front', 'left', 'right', null], 1]);
  });

  it('leaves the pieces that it is done with, exactly along their lines, as it stops', () => {
    const { left } = cutBy(sewing, stage, 10_000)!;
    expect(stopped(sewing, stage, 10_500)).toEqual({ ...noStage(5), cut: ['back'] });
    expect(stopped(sewing, stage, 10_000 + left - 100)).toEqual({ ...noStage(5), cut: ['front', 'back', 'left'] });
    expect(stopped(sewing, stage, 10_000 + left)).toEqual({ ...noStage(5), cut: ['front', 'back', 'left', 'right'] });
  });

  it('is on the record only while there is something to cut', () => {
    expect(asStage(JSON.parse(JSON.stringify(stage)), sewing)).toEqual(stage);
    expect(asStage({ ...stage, cut: piecesOf(sweater.shape) }, sewing).cutter).toBeUndefined();
    for (const cutter of [null, 'x', { id: 3, at: 1 }, { id: 'a' }, { id: 'a', at: 'b' }]) expect(asStage({ ...stage, cutter }, sewing).cutter).toBeUndefined();
  });

  it('goes around a line from its first spot', () => {
    expect(lineTo(square, 0)).toEqual([[10, 10], [10, 10]]);
    expect(lineTo(square, 0.375)).toEqual([[10, 10], [30, 10], [30, 20]]);
    expect(lineTo(square, 1).at(-1)).toEqual([10, 10]);
  });
});

describe('how far it is', () => {
  const edge = Array(EDGE_SPOTS).fill(0.25);
  it('goes from piece to piece, and then from seam to seam', () => {
    let stage = noStage(5);
    const did: string[] = [];
    for (let next = nextOf(sewing, stage); next; next = nextOf(sewing, stage)) {
      did.push('cut' in next ? next.cut : 'sew' in next ? next.sew.name : '');
      stage = 'cut' in next ? { ...stage, cut: [...stage.cut, next.cut], edges: { ...stage.edges, [next.cut]: edge } } : { ...stage, sewn: stage.sewn + 1 };
      expect(asStage(JSON.parse(JSON.stringify(stage)), sewing)).toEqual(stage);
    }
    expect(did).toEqual(['front', 'back', 'left', 'right', 'ONE SIDE', 'THE OTHER SIDE', 'LEFT SLEEVE', 'RIGHT SLEEVE']);
    expect([stepsOf(sewing, stage), stepsOf(sewing, noStage(5))]).toEqual([{ done: 8, all: 8 }, { done: 0, all: 8 }]);
    expect(garmentOf(sewing, stage)).toEqual({ cut: sweater, knit: KNITS[1], by: ANN, edges: { front: edge, back: edge, left: edge, right: edge } });
    expect(garmentOf(sewing, noStage(5))).toEqual({ cut: sweater, knit: KNITS[1], by: ANN });
  });

  it('is what others wrote only as far as that is possible', () => {
    expect(asSewing({ ...sewing, more: 1 })).toEqual(sewing);
    for (const odd of [null, { ...sewing, by: 1 }, { ...sewing, at: 'x' }, { ...sewing, roll: 'can-1' }, { ...sewing, knit: null }, { ...sewing, cut: { ...sweater, lay: { ...sweater.lay, left: sweater.lay.right } } }]) expect(asSewing(odd)).toBeNull();
    const all = piecesOf(sweater.shape);
    // Of another job, or none.
    for (const odd of [null, 7, { at: 4, cut: all, edges: {}, sewn: 1 }]) expect(asStage(odd, sewing)).toEqual(noStage(5));
    // No seam before all is cut, no more of them than there are, and no edge of what isn't cut.
    expect(asStage({ at: 5, cut: ['front', 'hat'], edges: { front: edge, back: edge }, sewn: 3 }, sewing)).toEqual({ at: 5, cut: ['front'], edges: { front: edge }, sewn: 0 });
    expect(asStage({ at: 5, cut: all, edges: { front: [9] }, sewn: 99 }, sewing)).toEqual({ at: 5, cut: all satisfies PieceId[], edges: {}, sewn: 4 });
  });
});
