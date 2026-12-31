/** 👻 Every piece of a module belongs to the parts that players fit. */
import { expect, it } from 'vitest';
import { unitsOfSteps } from './buildUnits';
import { moduleHalves } from './doorMatch';
import { fitPieces } from './fitPieces';
import { moduleSite } from './moduleBuildView';
import { buildSteps } from './moduleSize';

const SIZES = [{ cols: 1, rows: 1 }, { cols: 2, rows: 2 }, { cols: 2, rows: 4 }, { cols: 4, rows: 2 }, { cols: 4, rows: 4 }];

it.each(SIZES)('has something to show for each part of a module of $cols × $rows, and a part for each piece', (dims) => {
  const steps = buildSteps(dims);
  const { parts } = moduleSite(moduleHalves(dims), { wall: 'y-', lateral: 0 });
  const { of, into } = fitPieces(parts, steps);
  for (const { no, step } of unitsOfSteps(steps)) {
    expect(of(no).length, `part ${no}`).toBeGreaterThan(0);
    for (const piece of of(no)) {
      expect(parts[piece].step).toBe(step);
      expect(into(piece)).toContain(no);
    }
  }
  parts.forEach((part, i) => (part.jig ? expect(into(i)).toEqual([]) : expect(into(i).length, part.shape).toBeGreaterThan(0)));
});

it('is a rib or so to a beam, from the door on, and a blanket is never on after the plate over it', () => {
  const steps = buildSteps({ cols: 2, rows: 2 });
  const { parts } = moduleSite(moduleHalves({ cols: 2, rows: 2 }), { wall: 'y-', lateral: 0 });
  const { of } = fitPieces(parts, steps);
  const frame = unitsOfSteps(steps).filter(({ step }) => step === 0);
  const firsts = frame.map(({ no }) => of(no)[0]);
  expect(firsts).toEqual([...firsts].sort((a, b) => a - b));
  expect(Math.max(...frame.map(({ no }) => of(no).length))).toBeLessThan(8);
  // In the hull each blanket cell has its number among the blankets, and the plate over it the same one among the plates.
  const hull = unitsOfSteps(steps).filter(({ step }) => step === 2);
  const [blankets, plates] = (['blanket', 'plate'] as const).map((shape) => parts.flatMap((part, i) => (part.step === 2 && part.shape === shape ? [i] : [])));
  const whenOn = (piece: number): number => hull.findIndex(({ no }) => of(no).includes(piece));
  const late = blankets.filter((blanket, i) => whenOn(blanket) > whenOn(plates[i])).length;
  expect(late).toBe(0);
});

it('puts several parts into one piece where there are fewer of those', () => {
  const steps = [{ hours: 1, needs: { beam: 3, plate: 0, insulation: 0, copper: 1 } }];
  const { of, into } = fitPieces([{ shape: 'ring', step: 0 }, { shape: 'truss', step: 0, jig: true }], steps);
  expect(into(0)).toHaveLength(4);
  expect([0, 1, 2, 3].map((no) => of(no))).toEqual([[0], [0], [0], [0]]);
  expect([into(1), of(9)]).toEqual([[], []]);
});
