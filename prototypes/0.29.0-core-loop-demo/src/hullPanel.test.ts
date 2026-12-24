/**
 * ☀️ Solar panels on the outside of a module: the sizes there are, where one
 * of each kind can go, and what is in its way or in the way of a door.
 */
import { describe, expect, it } from 'vitest';
import { DOCK_HALF_LEN } from './adapter';
import { cupolaPlans, cupolaStripRun } from './cupola';
import {
  aFitting, bodiesMeet, bodiesOf, clearOfDoors, doorAhead, doorBy, fittingBlocker, fittingCount, furthest, hullBody, placeFitting, planOf,
  type HullFitting, type HullPlan, type HullSpan,
} from './hullFitting';
import {
  FLAT_HIGH, PANEL_LONG_MAX, PANEL_WIDE, WING_SIDES, cellArea, cellsOn, cellsText, cleanPanels, isHullPanel, isPanelSize, panelCount, panelReach, panelSizeText,
  panelSlabs, sheetsOf, widestOn, type HullPanel, type PanelSize,
} from './hullPanel';
import { SURFACES, computeOctagonProfile, middleOfSide, type HullSurface } from './hullSection';
import { TANK_ACROSS, thickestOn, type TankSize } from './hullTank';

const module = (across: number, long = across) => computeOctagonProfile({ halfX: across / 2, halfZ: long / 2 });
const TWELVE = module(12);
const flat = (side: HullSurface, wide = 3, long = 12, along = 0): HullPanel => ({ kind: 'flat', side, wide, long, along });
const wing = (side: HullSurface, wide = 12, long = 18, along = 0): HullPanel => ({ kind: 'wing', side, wide, long, along });
const SLOPES = SURFACES.filter((side) => side.startsWith('roof') || side.startsWith('basement'));

const plan = (over: Partial<HullPlan> = {}): HullPlan => {
  const profile = over.profile ?? TWELVE;
  return { profile, run: [-profile.longHalf, profile.longHalf], taken: [], fittings: [], ...over };
};
const nothing = () => null;
const put = (on: HullPlan, { along: _, ...panel }: HullPanel, hits: Parameters<typeof placeFitting>[2] = nothing) => placeFitting<HullPanel>(on, panel, hits);
const door = (side: HullSurface, at: number, name = 'DOOR 2'): HullSpan => ({ side, from: at - 1.8, to: at + 1.8, name, door: true, ahead: doorAhead(1.8) });

describe('the sizes there are', () => {
  it('knows them, and nothing else', () => {
    for (const good of [flat('ridge', 1.5, 6), flat('ridge', 6, 30), flat('ridge', 3, 8), wing('ridge', 6, 6), wing('ridge', 12, 30)]) {
      expect(isPanelSize(good), JSON.stringify(good)).toBe(true);
    }
    for (const bad of [
      flat('ridge', 9), flat('ridge', 3, 7), flat('ridge', 3, 4), flat('ridge', 3, 32), wing('ridge', 3), wing('ridge', 12, 8), wing('ridge', 12, NaN),
      { ...flat('ridge'), kind: 'dish' }, { wide: 3, long: 12 }, {},
    ]) expect(isPanelSize(bad as Partial<PanelSize>), JSON.stringify(bad)).toBe(false);
    for (const bad of [null, 5, {}, { ...flat('ridge'), side: 'end' }, { ...flat('ridge'), along: Infinity }, { ...flat('ridge'), along: '0' }, wing('roof-neg')]) {
      expect(isHullPanel(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('takes from a peer the panels that make sense, one to a side, and nothing more of them', () => {
    expect(cleanPanels([{ ...flat('ridge'), job: 'x' }, flat('ridge', 6), wing('floor'), wing('roof-pos'), null])).toEqual([flat('ridge'), wing('floor')]);
    expect(cleanPanels('no list')).toEqual([]);
  });

  it('goes up to the width of the side, less its edges', () => {
    expect((['wall-neg', 'roof-neg', 'ridge'] as const).map((side) => widestOn(TWELVE, side))).toEqual([3, 4.5, 4.5]);
    expect((['wall-neg', 'roof-neg', 'ridge'] as const).map((side) => widestOn(module(30), side))).toEqual([3, 6, 6]);
    for (const across of [6, 12, 18, 24, 30]) {
      for (const side of SURFACES) expect(widestOn(module(across), side), `${side} of ${across} m`).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('has its sheets side by side on both sides of the boom, within its crossbars', () => {
    for (const wide of PANEL_WIDE.wing) {
      const { at, size } = sheetsOf(wide);
      expect(at).toHaveLength(wide === 6 ? 1 : 2);
      expect(at[at.length - 1] + size / 2).toBeLessThan(wide / 2);
      if (at.length > 1) expect(at[1] - at[0]).toBeGreaterThan(size);
    }
  });

  it('says how large it is and how many cells it has', () => {
    expect(panelSizeText(flat('ridge'))).toBe('3 m wide, 12 m long');
    expect(cellsOn(flat('ridge'))).toBe(36);
    // A wing's gaps are no cells.
    expect(cellsOn(wing('ridge'))).toBeGreaterThan(0.7 * 12 * 18);
    expect(cellsOn(wing('ridge'))).toBeLessThan(12 * 18);
    expect(cellArea([])).toBe(0);
    expect(cellArea([flat('ridge'), wing('floor'), flat('wall-pos')])).toBe(2 * 36 + cellsOn(wing('floor')));
    expect(cellsText([wing('ridge', 12, 30), ...Array(23).fill(flat('ridge'))])).toMatch(/^1,\d{3} m² of solar cells$/);
    expect([panelCount([flat('ridge')]), panelCount([wing('ridge'), wing('floor')]), panelCount([wing('ridge'), flat('floor')]), panelCount([])])
      .toEqual(['1 solar panel', '2 solar wings', '2 solar panels', '0 solar panels']);
    expect(fittingCount([{ across: 3, long: 12 }, flat('ridge')])).toBe('1 fuel tank and 1 solar panel');
    expect([wing('ridge'), flat('ridge')].map(aFitting)).toEqual(['a solar wing', 'a solar panel']);
    const [fuel, hydrogen, oxygen] = [undefined, 'hydrogen', 'oxygen'].map((kind) => ({ across: 3, long: 12, ...(kind && { kind }) }) as TankSize);
    expect([fuel, hydrogen, oxygen].map(aFitting)).toEqual(['a fuel tank', 'a hydrogen tank', 'an oxygen tank']);
    expect(fittingCount([oxygen, flat('ridge'), hydrogen, fuel, hydrogen])).toBe('1 fuel tank, 2 hydrogen tanks, 1 oxygen tank and 1 solar panel');
  });
});

describe('the room one takes', () => {
  it('begins at the hull and reaches as far out as is said of it', () => {
    for (const across of [6, 12, 30]) {
      const profile = module(across);
      for (const panel of [...SURFACES.map((side) => flat(side, widestOn(profile, side))), ...WING_SIDES.map((side) => wing(side))]) {
        const { at, out } = middleOfSide(profile, panel.side);
        const off = panelSlabs(profile, panel).flatMap(({ outline }) => outline.map((p) => (p.a - at.a) * out.a + (p.y - at.y) * out.y));
        const what = `${JSON.stringify(panel)} on ${across} m`;
        expect(Math.min(...off), what).toBeCloseTo(0);
        expect(Math.max(...off), what).toBeLessThanOrEqual(panelReach(panel) + 1e-6);
        expect(Math.max(...off), what).toBeGreaterThan(panel.kind === 'wing' ? panelReach(panel) - 1e-6 : FLAT_HIGH);
      }
    }
  });

  it('is turned up to the light on a slope, whichever that is, and lies flat elsewhere', () => {
    for (const side of SURFACES) {
      const [frame] = panelSlabs(TWELVE, flat(side));
      const [low, high] = [frame.outline[0], frame.outline[1]];
      const { out } = middleOfSide(TWELVE, side);
      // The way it faces, over the way the side does.
      const up = Math.abs(high.a - low.a) / Math.hypot(high.a - low.a, high.y - low.y);
      if (!SLOPES.includes(side)) expect(up).toBeCloseTo(Math.abs(out.y));
      else if (out.y > 0) expect(up, side).toBeGreaterThan(out.y + 0.1);
      else expect(up, side).toBeLessThan(-out.y - 0.1);
    }
  });

  it('is never that of what is on another side, whatever that is, nor any of the hull', () => {
    for (const across of [6, 12, 18, 24, 30]) {
      const profile = module(across);
      const on = (side: HullSurface): HullFitting[] => [
        ...TANK_ACROSS.filter((t) => t <= thickestOn(profile)).map((t) => ({ side, across: t, long: 6, along: 0 })),
        ...PANEL_WIDE.flat.filter((w) => w <= widestOn(profile, side)).map((w) => flat(side, w, 6)),
        ...(WING_SIDES.includes(side) ? PANEL_WIDE.wing.map((w) => wing(side, w)) : []),
      ];
      const all = SURFACES.map((side) => on(side).map((f) => ({ f, bodies: bodiesOf(profile, f) })));
      all.forEach((these, i) => {
        for (const { f, bodies } of these) {
          expect(bodies.some((body) => bodiesMeet(body, hullBody(profile))), `${JSON.stringify(f)} and the hull ${across} m across`).toBe(false);
          for (const other of all.slice(i + 1).flat()) {
            const meet = bodies.some((body) => other.bodies.some((b) => bodiesMeet(body, b)));
            if (meet) expect.fail(`${JSON.stringify(f)} meets ${JSON.stringify(other.f)} on a module ${across} m across`);
          }
        }
      });
    }
  });

  it('is of the view as far as its tip', () => {
    expect(furthest(TWELVE, [])).toBe(0);
    const tip = furthest(TWELVE, [wing('wall-pos')]);
    expect(tip).toBeGreaterThan(6 + panelReach(wing('wall-pos')));
    expect(tip).toBeLessThan(6 + panelReach(wing('wall-pos')) + 2);
    expect(furthest(TWELVE, [wing('wall-pos')], { x: 40, z: 0, rotY: 0 })).toBeCloseTo(tip + 40, 0);
    expect(furthest(TWELVE, [wing('wall-pos')], { x: 40, z: 0, rotY: Math.PI })).toBeLessThan(40);
    expect(furthest(TWELVE, [{ side: 'ridge', across: 6, long: 12, along: 0 }])).toBeLessThan(15);
  });
});

describe('what fits on a side', () => {
  it('takes one to a side, tank or panel, in the middle', () => {
    for (const side of SURFACES) expect(put(plan(), flat(side))).toEqual({ at: flat(side) });
    for (const side of WING_SIDES) expect(put(plan(), wing(side))).toEqual({ at: wing(side) });
    expect(put(plan({ fittings: [{ side: 'ridge', across: 3, long: 12, along: 0 }] }), flat('ridge'))).toEqual({ refusal: 'there is a fuel tank already' });
    expect(put(plan({ fittings: [wing('ridge')] }), flat('ridge'))).toEqual({ refusal: 'there is a solar wing already' });
    expect(placeFitting(plan({ fittings: [flat('ridge')] }), { side: 'ridge', across: 3, long: 6 }, nothing)).toEqual({ refusal: 'there is a solar panel already' });
  });

  it('says where a wing goes, and how large either can be', () => {
    for (const side of SLOPES) expect(put(plan(), wing(side))).toEqual({ refusal: 'a wing goes on a wall, the roof or the underside' });
    expect(put(plan(), flat('wall-neg', 4.5))).toEqual({ refusal: 'this side takes panels 3 m wide at most' });
    expect(put(plan(), flat('ridge', 3, 18))).toEqual({ refusal: 'the module is 12 m long: 12 m is the longest that fits' });
    expect(put(plan({ profile: module(6) }), wing('ridge', 12))).toEqual({ refusal: 'the module is 6 m long: 6 m is the widest that fits' });
    // How far out it reaches is no matter of the module's.
    expect(put(plan({ profile: module(6) }), wing('ridge', 6, PANEL_LONG_MAX))).toEqual({ at: wing('ridge', 6, PANEL_LONG_MAX) });
  });

  it('goes beside a door or a window, a wing with its mount alone', () => {
    const long = plan({ profile: module(12, 24), taken: [door('wall-pos', 0)] });
    expect(put(long, flat('wall-pos', 3, 10))).toEqual({ at: flat('wall-pos', 3, 10, -6.8) });
    expect(put(long, flat('wall-pos', 3, 12))).toEqual({ refusal: 'DOOR 2 is in the way: 10 m is the longest that fits' });
    // Its sheets reach over the window, out where nobody minds.
    const window: HullSpan = { side: 'ridge', from: -1.5, to: 1.5, name: 'a window' };
    const res = put(plan({ profile: module(12, 24), taken: [window] }), wing('ridge'));
    expect(res).toEqual({ at: wing('ridge', 12, 18, -3.4) });
    expect(put(plan({ taken: [window] }), wing('ridge'))).toEqual({ refusal: 'a window is in the way' });
    expect(put(plan({ taken: [{ ...window, from: -0.5, to: 0.5 }] }), wing('ridge'))).toEqual({ refusal: 'a window is in the way: 6 m is the widest that fits' });
  });

  it('leaves a module at a door in the same wall its room, all of a wing', () => {
    expect(put(plan({ profile: module(12, 18), taken: [door('wall-pos', 0)] }), wing('wall-pos', 6)))
      .toEqual({ refusal: 'DOOR 2 is in the way' });
    const far = plan({ profile: module(12, 30), taken: [door('wall-pos', 0)] });
    const res = put(far, wing('wall-pos', 9));
    if (!('at' in res)) throw new Error(res.refusal);
    expect(Math.abs(res.at.along) - 4.5).toBeGreaterThanOrEqual(6);
    expect(put(far, wing('wall-pos', 12))).toEqual({ refusal: 'DOOR 2 is in the way: 9 m is the widest that fits' });
    // On the wall across from it there is no such matter.
    expect(put(far, wing('wall-neg'))).toEqual({ at: wing('wall-neg') });
  });

  it('stays off a cupola', () => {
    const profile = module(12, 18);
    const run = cupolaStripRun(cupolaPlans({ halfX: 6, halfZ: 9 }, ['y+']), 9);
    for (const panel of [flat('ridge', 3, 10), wing('ridge', 12)]) {
      const res = put(plan({ profile, run }), panel);
      if (!('at' in res)) throw new Error(res.refusal);
      expect(res.at.along + (panel.kind === 'wing' ? 6 : 5)).toBeLessThanOrEqual(run[1] + 1e-6);
    }
  });

  it('answers for one where it is as for one still to be placed', () => {
    expect(fittingBlocker(plan(), wing('ridge'), nothing)).toBeNull();
    expect(fittingBlocker(plan(), wing('ridge', 12, 18, 1), nothing)).toBe('it would reach past the end of the straight sides');
    expect(fittingBlocker(plan({ profile: module(12, 24), taken: [door('wall-pos', 6)] }), wing('wall-pos', 6, 18, 0), nothing)).toBe('DOOR 2 is in the way');
    expect(fittingBlocker(plan(), wing('ridge'), () => 'Workshop')).toBe('it would run into Workshop');
  });
});

describe('a module joined at a door beside them', () => {
  it('has room over and under it for flat ones as wide as is good for both modules', () => {
    const doors = plan({ taken: [door('wall-pos', 0)] });
    expect(put(doors, flat('roof-pos'))).toEqual({ at: flat('roof-pos') });
    expect(put(doors, flat('roof-pos', 4.5))).toEqual({
      refusal: 'DOOR 2 is in the wall next to it, and a module there would hit it: 3 m wide is the most',
    });
    expect(put(doors, flat('roof-neg', 4.5))).toEqual({ at: flat('roof-neg', 4.5) });
    for (const across of [6, 12, 18, 24, 30]) {
      const profile = module(across);
      const next = { x: across + 2 * DOCK_HALF_LEN + 0.6, z: 0, rotY: 0 };
      for (const slope of ['roof', 'basement'] as const) {
        const fits = PANEL_WIDE.flat.filter((w) => w <= widestOn(profile, `${slope}-pos`) && clearOfDoors(profile, flat(`${slope}-pos`, w), 'wall-pos'));
        expect(fits.length, `${across} m across`).toBeGreaterThan(0);
        for (const w of fits) {
          const ours = bodiesOf(profile, flat(`${slope}-pos`, w, 6));
          const theirs = [hullBody(profile, next), ...bodiesOf(profile, flat(`${slope}-neg`, w, 6), next)];
          expect(ours.some((a) => theirs.some((b) => bodiesMeet(a, b))), `${w} on ${across}, ${slope}`).toBe(false);
        }
      }
    }
  });

  it('keeps a new door off them', () => {
    const at = (fittings: HullFitting[], lateral = 0, across = TWELVE) => doorBy(across, fittings, 'wall-pos', lateral, 1.8);
    expect(at([wing('wall-neg'), wing('ridge'), flat('roof-pos')])).toBeNull();
    expect(at([flat('wall-pos', 3, 6)])).toBe('a solar panel is on the outside there');
    expect(at([flat('roof-pos', 4.5)])).toBe('the solar panels outside leave no room for a module at this wall');
    // Under a wing's sheets the wall is free, and still no place for a door.
    expect(at([wing('wall-pos', 12, 18, -8)], 0, module(12, 30))).toBe('the solar wing on that wall leaves no room for a module there');
    expect(at([wing('wall-pos', 6, 18, -12)], 0, module(12, 30))).toBeNull();
  });
});

describe('what else is out there', () => {
  const meets = (a: HullFitting, b: HullFitting | null, at: { x: number; z: number; rotY: number }) => {
    const theirs = b ? bodiesOf(TWELVE, b, at) : [hullBody(TWELVE, at)];
    return bodiesOf(TWELVE, a).some((x) => theirs.some((y) => bodiesMeet(x, y)));
  };

  it('is run into by a wing as far as that reaches', () => {
    const reach = 6 + panelReach(wing('wall-pos'));
    expect(meets(wing('wall-pos'), null, { x: reach + 5.9, z: 0, rotY: 0 })).toBe(true);
    expect(meets(wing('wall-pos'), null, { x: reach + 6.1, z: 0, rotY: 0 })).toBe(false);
    // Past the edge of its sheets there is room.
    expect(meets(wing('wall-pos'), null, { x: 15, z: 12.1, rotY: 0 })).toBe(false);
    expect(meets(wing('wall-pos'), null, { x: 15, z: 11.9, rotY: 0 })).toBe(true);
    // A wing of another module that comes across it, and one that ends before.
    expect(meets(wing('wall-pos'), wing('wall-pos'), { x: 18, z: -25, rotY: -Math.PI / 2 })).toBe(true);
    expect(meets(wing('wall-pos'), wing('wall-pos'), { x: 18, z: -40, rotY: -Math.PI / 2 })).toBe(false);
    expect(meets(wing('ridge'), wing('ridge'), { x: 18, z: 0, rotY: 0 })).toBe(false);
    expect(meets(wing('wall-pos'), { side: 'wall-neg', across: 6, long: 12, along: 0 }, { x: reach + 12, z: 0, rotY: 0 })).toBe(true);
    expect(meets(wing('wall-pos'), { side: 'wall-neg', across: 6, long: 12, along: 0 }, { x: reach + 12.4, z: 0, rotY: 0 })).toBe(false);
  });

  it('is on the floor plan of a tube only as low as that is', () => {
    const plans = (f: HullFitting) => bodiesOf(TWELVE, f).map((body) => planOf(body, 0, 3));
    expect(plans(wing('wall-pos')).every((p) => p !== null)).toBe(true);
    expect(plans(wing('ridge'))).toEqual([null, null, null]);
    expect(plans(flat('floor')).every((p) => p === null)).toBe(true);
  });
});
