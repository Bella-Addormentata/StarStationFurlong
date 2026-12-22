/**
 * 📐 A module's size: what can be picked and changed, and what each size
 * takes to build, to take apart, or to make longer or shorter.
 */
import { describe, expect, it } from 'vitest';
import { cupolaEndWalls } from './cupola';
import { DEFAULT_DIMS, isRoomDims, type RoomDims } from './floorPlanDoc';
import { addMaterialsTo, billOf, eachKind, isBuildSteps, noMaterials, totalHours } from './moduleBuild';
import {
  acrossOf, apartSteps, buildSteps, endWallsOf, lengthOf, lengthSteps, lengthened, moduleBill, newModuleDims, ringsBill, sizeText,
} from './moduleSize';

/** Every size a new module can have. */
const SIZES: RoomDims[] = [1, 2, 3, 4, 5].flatMap((cols) => [1, 2, 3, 4, 5].filter((rows) => rows >= cols).map((rows) => ({ cols, rows })));
const hours = (d: RoomDims) => totalHours(buildSteps(d));

describe("a module's size", () => {
  it('is a diameter and a length no shorter than that, along z', () => {
    expect(newModuleDims(2, 3)).toEqual({ cols: 2, rows: 3 });
    // Wider than it is long: the length follows.
    expect(newModuleDims(4, 2)).toEqual({ cols: 4, rows: 4 });
    // As near as there is one.
    expect(newModuleDims(0, 9)).toEqual({ cols: 1, rows: 5 });
    expect(newModuleDims(7, 1)).toEqual({ cols: 5, rows: 5 });
    for (const d of SIZES) {
      expect(newModuleDims(d.cols, d.rows)).toEqual(d);
      expect(isRoomDims(d)).toBe(true);
      expect(endWallsOf(d)).toEqual(['y-', 'y+']);
    }
  });

  it('reads the same off a module that lies along x', () => {
    const long = { cols: 4, rows: 2 };
    expect([acrossOf(long), lengthOf(long)]).toEqual([2, 4]);
    expect(endWallsOf(long)).toEqual(['x-', 'x+']);
    expect(sizeText(long)).toBe('12 m across, 24 m long');
  });

  it('changes in length alone, and never which way it lies', () => {
    expect(lengthened({ cols: 2, rows: 2 }, 1)).toEqual({ cols: 2, rows: 3 });
    expect(lengthened({ cols: 2, rows: 4 }, -2)).toEqual({ cols: 2, rows: 2 });
    expect(lengthened({ cols: 4, rows: 2 }, 1)).toEqual({ cols: 5, rows: 2 });
    expect(lengthened({ cols: 4, rows: 2 }, -1)).toEqual({ cols: 3, rows: 2 });
    // A square one lies along z: one along x stops a ring short of that.
    expect(lengthened({ cols: 3, rows: 2 }, -1)).toBeNull();
    expect([lengthened({ cols: 2, rows: 5 }, 1), lengthened({ cols: 2, rows: 2 }, -1), lengthened(DEFAULT_DIMS, 0), lengthened(DEFAULT_DIMS, 0.5)])
      .toEqual([null, null, null, null]);
    for (const d of [...SIZES, { cols: 3, rows: 2 }, { cols: 5, rows: 1 }]) {
      for (let rings = -4; rings <= 4; rings++) {
        const to = lengthened(d, rings);
        if (!to) continue;
        expect(acrossOf(to)).toBe(acrossOf(d));
        expect(lengthOf(to)).toBe(lengthOf(d) + rings);
        expect(cupolaEndWalls(to.cols, to.rows)).toEqual(cupolaEndWalls(d.cols, d.rows));
      }
    }
  });
});

describe('what a size takes', () => {
  it('costs the standard module 48 labor hours, more for each ring and more for each metre across', () => {
    expect(buildSteps().map((s) => s.hours)).toEqual([12, 8, 16, 12]);
    expect(moduleBill()).toEqual({ beam: 24, plate: 32, insulation: 8, copper: 16 });
    expect([[1, 1], [1, 5], [2, 3], [3, 3], [5, 5]].map(([cols, rows]) => hours({ cols, rows }))).toEqual([16, 68, 67, 98, 253]);
    for (const d of SIZES) {
      const steps = buildSteps(d);
      expect(isBuildSteps(steps)).toBe(true);
      expect(billOf(steps)).toEqual(moduleBill(d));
      const [longer, wider] = [{ ...d, rows: d.rows + 1 }, { cols: d.cols + 1, rows: Math.max(d.rows, d.cols + 1) }];
      if (isRoomDims(longer)) expect(hours(longer)).toBeGreaterThan(hours(d));
      if (isRoomDims(wider)) expect(hours(wider)).toBeGreaterThan(hours(d));
    }
    // The same module, whichever way it lies.
    expect(buildSteps({ cols: 4, rows: 2 })).toEqual(buildSteps({ cols: 2, rows: 4 }));
  });

  it('takes one apart in half the time, for nothing', () => {
    expect(apartSteps(DEFAULT_DIMS).map((s) => s.hours)).toEqual([6, 8, 4, 6]);
    for (const d of SIZES) {
      expect(isBuildSteps(apartSteps(d))).toBe(true);
      expect(totalHours(apartSteps(d))).toBe(hours(d) / 2);
      expect(billOf(apartSteps(d))).toEqual(noMaterials());
    }
  });

  it('makes one longer for what the rings would have taken from the start, and the end cap off and on', () => {
    for (const d of SIZES) {
      const to = lengthened(d, 1);
      if (!to) continue;
      const steps = lengthSteps(d, to);
      expect(isBuildSteps(steps)).toBe(true);
      expect(steps).toHaveLength(6);
      expect(addMaterialsTo(moduleBill(d), billOf(steps))).toEqual(moduleBill(to));
      const cap = steps[0].hours + steps[5].hours;
      expect(totalHours(steps) - cap).toBeCloseTo(hours(to) - hours(d));
      // The cap needs no materials: it is the same one.
      expect([steps[0].needs, steps[5].needs]).toEqual([noMaterials(), noMaterials()]);
    }
  });

  it('makes one shorter for nothing, and gives back what the rings held', () => {
    for (const d of SIZES) {
      const to = lengthened(d, -1);
      if (!to) continue;
      const steps = lengthSteps(d, to);
      expect(isBuildSteps(steps)).toBe(true);
      expect(billOf(steps)).toEqual(noMaterials());
      expect(addMaterialsTo(moduleBill(to), ringsBill(d, to))).toEqual(moduleBill(d));
    }
    // There and back again: nothing lost, nothing won.
    const [short, long] = [{ cols: 2, rows: 2 }, { cols: 2, rows: 5 }];
    expect(ringsBill(long, short)).toEqual(billOf(lengthSteps(short, long)));
    expect(eachKind((k) => moduleBill(long)[k] - moduleBill(short)[k])).toEqual(ringsBill(short, long));
  });
});
