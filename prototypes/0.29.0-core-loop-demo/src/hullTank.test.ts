/**
 * 🛢️ Fuel tanks on the outside of a module (issue 500): the sizes there are,
 * where one lies, what is in its way, and what it holds. ⚗️ And what it is for.
 */
import { describe, expect, it } from 'vitest';
import { cupolaPlans, cupolaStripRun } from './cupola';
import { DOCK_HALF_LEN } from './adapter';
import type { DoorWall } from './doorLayoutDoc';
import {
  bodiesMeet, clearOfDoors, doorBy, fittingBlocker, hullBody, pastWall, placeFitting, planOf, sideOfWall, tankLine, type Hits, type HullPlan,
  type HullSpan,
} from './hullFitting';
import { SURFACES, computeOctagonProfile, middleOfSide, type HullSurface } from './hullSection';
import {
  TANK_ACROSS, cleanTanks, co2Room, engineTanks, fromKept, isForLife, isHullTank, isTankSize, longestIn, plainTank, tankCounts, tankHolds, tankMiddle,
  thickestOn, toKept, waterRoom,
  type HullTank, type TankSize,
} from './hullTank';
import { TANK_CAPACITY } from './shipDoc';

const module = (across: number, long = across) => computeOctagonProfile({ halfX: across / 2, halfZ: long / 2 });
const TWELVE = module(12);
const tank = (side: HullSurface, across: number, long = 12, along = 0): HullTank => ({ side, across, long, along });

const plan = (over: Partial<HullPlan> = {}): HullPlan => {
  const profile = over.profile ?? TWELVE;
  return { profile, run: [-profile.longHalf, profile.longHalf], taken: [], fittings: [], ...over };
};
const placeTank = (on: HullPlan, side: HullSurface, size: TankSize, hits: Hits) => placeFitting<HullTank>(on, { side, ...size }, hits);
const nothing = () => null;
const door = (side: HullSurface, at: number, name = 'DOOR 2'): HullSpan => ({ side, from: at - 1.8, to: at + 1.8, name, door: true });

describe('the sizes there are', () => {
  it('knows them, and nothing else', () => {
    expect(isTankSize({ across: 1.5, long: 6 })).toBe(true);
    expect(isTankSize({ across: 6, long: 30 })).toBe(true);
    for (const bad of [{ across: 2, long: 12 }, { across: 3, long: 7 }, { across: 3, long: 4 }, { across: 3, long: 32 }, { across: 3 }, { across: 3, long: NaN }, {}]) {
      expect(isTankSize(bad), JSON.stringify(bad)).toBe(false);
    }
    expect(isHullTank(tank('ridge', 3))).toBe(true);
    for (const bad of [null, 5, {}, { ...tank('ridge', 3), side: 'end' }, { ...tank('ridge', 3), along: Infinity }, { ...tank('ridge', 3), along: '0' }, { ...tank('ridge', 3), kind: 'flat' }]) {
      expect(isHullTank(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  const [plain, hydrogen, oxygen, water, co2] = [
    tank('ridge', 3), { ...tank('floor', 3), kind: 'hydrogen' }, { ...tank('wall-pos', 3), kind: 'oxygen' }, { ...tank('roof-neg', 3), kind: 'water' },
    { ...tank('roof-pos', 3), kind: 'co2' },
  ] as HullTank[];

  it('⚗️ is for hydrogen, oxygen, water or CO₂ alone, or says nothing and is for fuel', () => {
    for (const kind of ['hydrogen', 'oxygen', 'water', 'co2', undefined] as const) expect(isTankSize({ across: 3, long: 12, kind })).toBe(true);
    for (const kind of ['fuel', 'ice', '', null, 1, 'toString']) {
      expect(isTankSize({ across: 3, long: 12, kind } as TankSize), `${kind}`).toBe(false);
    }
    // As a peer tells of them, one to a side whatever it is for.
    expect(cleanTanks([plain, { ...hydrogen, took: 1, job: 'x' }, oxygen, water, co2, { ...oxygen, side: 'ridge' }, { ...oxygen, kind: 'ice', side: 'wall-neg' }]))
      .toEqual([plain, hydrogen, oxygen, water, co2]);
    expect(Object.keys(plainTank(plain))).not.toContain('kind');
    expect(tankCounts([co2, water, oxygen, hydrogen, plain, hydrogen, co2])).toEqual(['1 fuel tank', '2 hydrogen tanks', '1 oxygen tank', '1 water tank', '2 CO₂ tanks']);
    expect(tankCounts([])).toEqual([]);
  });

  it('💧🌫️ gives an engine what it burns and nothing else, and the water and the CO₂ their own', () => {
    const all = [water, plain, hydrogen, { ...water, across: 1.5, long: 6 }, oxygen, co2, { ...co2, across: 1.5, long: 6 }];
    expect(engineTanks(all)).toEqual([{ kind: 'fuel', holds: 2400 }, { kind: 'hydrogen', holds: 4800 }, { kind: 'oxygen', holds: 9600 }]);
    expect([all, [water], [plain, hydrogen, co2], []].map(waterRoom)).toEqual([90, 80, 0, 0]);
    expect([all, [co2], [plain, hydrogen, water], []].map(co2Room)).toEqual([54, 48, 0, 0]);
    expect(['water', 'co2', 'fuel', 'hydrogen', 'oxygen', undefined].map(isForLife)).toEqual([true, true, false, false, false, false]);
  });

  it('⚗️ is kept by another name for its thickness, if it is for something else than fuel', () => {
    expect(toKept(plain)).toBe(plain);
    expect(toKept({ ...hydrogen, job: 'x' })).toEqual({ side: 'floor', thick: 3, long: 12, along: 0, kind: 'hydrogen', job: 'x' });
    for (const one of [plain, hydrogen, oxygen, water, co2]) expect(fromKept(toKept(one))).toEqual(one);
    // By any other it is no tank.
    for (const none of [hydrogen, { ...toKept(hydrogen), kind: undefined }, { ...toKept(hydrogen), thick: 2 }]) expect(isHullTank(fromKept(none))).toBe(false);
    for (const other of [null, undefined, 5, 'x', { kind: 'flat', wide: 3 }, []]) expect(fromKept(other)).toBe(other);
  });

  it('goes up to half as thick as the module', () => {
    expect([6, 12, 18, 30].map((w) => thickestOn(module(w)))).toEqual([3, 6, 6, 6]);
  });

  it('goes by two metres in length', () => {
    expect([0, 5.9, 6, 7.9, 8, 12, 29, 30, 99].map(longestIn)).toEqual([0, 0, 6, 6, 8, 12, 28, 30, 30]);
  });

  it('is as thin or as fat as in the pictures on a module 12 m across', () => {
    expect(3 / 12).toBeCloseTo(0.24, 1);
    expect(6 / 12).toBeCloseTo(0.54, 1);
  });
});

describe('where a tank lies', () => {
  it('has every side facing out of the module', () => {
    for (const side of SURFACES) {
      const { at, out, wide } = middleOfSide(TWELVE, side);
      expect(Math.hypot(out.a, out.y)).toBeCloseTo(1);
      // Away from the middle of the section, which is two metres up.
      expect(out.a * at.a + out.y * (at.y - 2), side).toBeGreaterThan(3);
      expect(wide, side).toBeGreaterThan(3);
    }
    expect(middleOfSide(TWELVE, 'wall-neg').out.a).toBeCloseTo(-1);
    expect(middleOfSide(TWELVE, 'ridge').out.y).toBeCloseTo(1);
    expect(middleOfSide(TWELVE, 'floor').out.y).toBeCloseTo(-1);
  });

  it('never touches the hull or the tank on the next side, at any size on any module', () => {
    for (const w of [6, 12, 18, 24, 30]) {
      const profile = module(w);
      const here = { x: 0, z: 0, rotY: 0 };
      for (const across of TANK_ACROSS.filter((t) => t <= thickestOn(profile))) {
        const lines = SURFACES.map((side) => tankLine(profile, tank(side, across, 6)));
        lines.forEach((line, i) => {
          expect(bodiesMeet(line, hullBody(profile, here)), `${across} on ${w}, ${SURFACES[i]}`).toBe(false);
          lines.slice(i + 1).forEach((other, k) => {
            expect(bodiesMeet(line, other), `${across} on ${w}, ${SURFACES[i]} and ${SURFACES[i + 1 + k]}`).toBe(false);
          });
        });
      }
    }
  });

  it('lies along the barrel, whichever way that runs, and turns with the module', () => {
    const { a, y } = tankMiddle(TWELVE, tank('roof-pos', 3));
    const alongZ = tankLine(TWELVE, tank('roof-pos', 3, 12, 1));
    expect(alongZ).toEqual({ from: { x: a, y, z: -3.5 }, to: { x: a, y, z: 5.5 }, r: 1.5 });
    const wide = computeOctagonProfile({ halfX: 9, halfZ: 6 });
    expect(tankLine(wide, tank('roof-pos', 3, 12, 1))).toEqual({ from: { x: -3.5, y, z: a }, to: { x: 5.5, y, z: a }, r: 1.5 });
    const turned = tankLine(TWELVE, tank('roof-pos', 3, 12, 1), { x: 100, z: 50, rotY: Math.PI / 2 });
    expect(turned.from.x).toBeCloseTo(100 - 3.5);
    expect(turned.from.z).toBeCloseTo(50 - a);
  });

  it('knows which side a wall of the room is', () => {
    const walls: DoorWall[] = ['x-', 'x+', 'y-', 'y+'];
    expect(walls.map((w) => sideOfWall('x', w))).toEqual(['wall-neg', 'wall-pos', null, null]);
    expect(walls.map((w) => sideOfWall('z', w))).toEqual([null, null, 'wall-neg', 'wall-pos']);
  });
});

describe('what fits on a side', () => {
  it('takes a tank to a side, lying in the middle', () => {
    for (const side of SURFACES) {
      expect(placeTank(plan(), side, { across: 6, long: 12 }, nothing)).toEqual({ at: tank(side, 6) });
    }
    expect(placeTank(plan({ fittings: [tank('ridge', 3)] }), 'ridge', { across: 3, long: 6 }, nothing))
      .toEqual({ refusal: 'there is a fuel tank already' });
    expect(placeTank(plan({ fittings: [{ ...tank('ridge', 3), kind: 'oxygen' }] }), 'ridge', { across: 3, long: 6 }, nothing))
      .toEqual({ refusal: 'there is an oxygen tank already' });
    expect(placeTank(plan(), 'floor', { across: 6, long: 12, kind: 'hydrogen' }, nothing)).toEqual({ at: { ...tank('floor', 6), kind: 'hydrogen' } });
  });

  it('says how thick and how long one can be', () => {
    expect(placeTank(plan({ profile: module(6, 12) }), 'ridge', { across: 6, long: 6 }, nothing))
      .toEqual({ refusal: 'a module 6 m across takes tanks 3 m thick at most' });
    expect(placeTank(plan(), 'ridge', { across: 3, long: 18 }, nothing))
      .toEqual({ refusal: 'the module is 12 m long: 12 m is the longest that fits' });
  });

  it('goes beside a door or a window in its wall, or not at all', () => {
    const long = plan({ profile: module(12, 24), taken: [door('wall-pos', 0)] });
    expect(placeTank(long, 'wall-pos', { across: 6, long: 10 }, nothing)).toEqual({ at: tank('wall-pos', 6, 10, -6.8) });
    expect(placeTank(long, 'wall-pos', { across: 6, long: 12 }, nothing))
      .toEqual({ refusal: 'DOOR 2 is in the way: 10 m is the longest that fits' });
    const window = plan({ taken: [{ side: 'roof-neg', from: 1, to: 4, name: 'a window' }] });
    expect(placeTank(window, 'roof-neg', { across: 3, long: 6 }, nothing)).toEqual({ at: tank('roof-neg', 3, 6, -2) });
    expect(placeTank(window, 'roof-neg', { across: 3, long: 8 }, nothing))
      .toEqual({ refusal: 'a window is in the way: 6 m is the longest that fits' });
    const both = plan({ taken: [door('wall-pos', 0), { side: 'wall-pos', from: -5, to: -2, name: 'a window' }] });
    expect(placeTank(both, 'wall-pos', { across: 1.5, long: 6 }, nothing)).toEqual({ refusal: 'DOOR 2 and a window are in the way' });
  });

  it('stays off a cupola', () => {
    const profile = module(12, 18);
    const run = cupolaStripRun(cupolaPlans({ halfX: 6, halfZ: 9 }, ['y+']), 9);
    expect(run[1]).toBeLessThan(9);
    const res = placeTank(plan({ profile, run }), 'ridge', { across: 3, long: 10 }, nothing);
    if (!('at' in res)) throw new Error(res.refusal);
    expect(res.at.along + 5).toBeLessThanOrEqual(run[1] + 1e-6);
    expect(placeTank(plan({ profile, run }), 'ridge', { across: 3, long: 18 }, nothing))
      .toEqual({ refusal: expect.stringMatching(/^the cupola is in the way: \d+ m is the longest that fits$/) });
  });

  it('looks for a place where it runs into nothing', () => {
    const far = plan({ profile: module(12, 30) });
    // Something past the middle.
    const hits: Hits = (t) => (t.along + t.long / 2 > 2.5 ? 'Workshop' : null);
    const res = placeTank(far, 'wall-neg', { across: 3, long: 12 }, hits);
    expect(res).toEqual({ at: tank('wall-neg', 3, 12, -4) });
    expect(placeTank(far, 'wall-neg', { across: 3, long: 30 }, hits)).toEqual({ refusal: 'it would run into Workshop' });
  });

  it('answers for a tank where it is as for one still to be placed', () => {
    expect(fittingBlocker(plan(), tank('ridge', 3), nothing)).toBeNull();
    expect(fittingBlocker(plan(), tank('ridge', 3, 12, 1), nothing)).toBe('it would reach past the end of the straight sides');
    expect(fittingBlocker(plan({ taken: [door('ridge', 0)] }), tank('ridge', 3, 6), nothing)).toBe('DOOR 2 is in the way');
    expect(fittingBlocker(plan(), tank('ridge', 3), () => 'Workshop')).toBe('it would run into Workshop');
    // Beside it there is room.
    expect(fittingBlocker(plan({ profile: module(12, 24), taken: [door('ridge', 0)] }), tank('ridge', 3, 6, 4.8), nothing)).toBeNull();
  });
});

describe('a module joined at a door beside the tanks', () => {
  it('keeps the thin ones over and under a door in a long wall, not the fat ones', () => {
    const doors = plan({ taken: [door('wall-pos', 0)] });
    expect(placeTank(doors, 'roof-pos', { across: 3, long: 12 }, nothing)).toEqual({ at: tank('roof-pos', 3) });
    expect(placeTank(doors, 'roof-pos', { across: 6, long: 12 }, nothing)).toEqual({
      refusal: 'DOOR 2 is in the wall next to it, and a module there would hit it: 3 m thick is the most',
    });
    expect(placeTank(doors, 'roof-neg', { across: 6, long: 12 }, nothing)).toEqual({ at: tank('roof-neg', 6) });
    expect(placeTank(doors, 'ridge', { across: 6, long: 12 }, nothing)).toEqual({ at: tank('ridge', 6) });
    expect(TANK_ACROSS.map((across) => clearOfDoors(TWELVE, tank('roof-pos', across), 'wall-pos'))).toEqual([true, true, false, false]);
  });

  it('leaves room for the other module to have the same', () => {
    for (const w of [6, 12, 18, 24, 30]) {
      const profile = module(w);
      const fits = TANK_ACROSS.filter((t) => t <= thickestOn(profile) && clearOfDoors(profile, tank('roof-pos', t), 'wall-pos'));
      expect(fits.length, `${w} m across`).toBeGreaterThan(0);
      for (const across of fits) {
        expect(pastWall(profile, tank('roof-pos', across))).toBeLessThanOrEqual(DOCK_HALF_LEN);
        // The next module, on a dock: its near wall two halves of one away.
        const next = { x: w + 2 * DOCK_HALF_LEN + 0.6, z: 0, rotY: 0 };
        const ours = tankLine(profile, tank('roof-pos', across, 6));
        expect(bodiesMeet(ours, hullBody(profile, next)), `${across} on ${w}`).toBe(false);
        expect(bodiesMeet(ours, tankLine(profile, tank('roof-neg', across, 6), next)), `${across} on ${w}`).toBe(false);
      }
    }
  });

  it('keeps a new door off a tank, and out from between fat ones', () => {
    const at = (tanks: HullTank[], lateral = 0) => doorBy(TWELVE, tanks, 'wall-pos', lateral, 1.8);
    expect(at([])).toBeNull();
    expect(at([tank('wall-neg', 6), tank('ridge', 6), tank('roof-pos', 3)])).toBeNull();
    expect(at([tank('wall-pos', 1.5, 6)])).toBe('a fuel tank is on the outside there');
    expect(at([tank('basement-pos', 6)])).toBe('the tanks outside leave no room for a module at this wall');
    expect(doorBy(module(12, 24), [tank('wall-pos', 3, 6, -5)], 'wall-pos', 0, 1.8)).toBeNull();
  });
});

describe('what else is out there', () => {
  const wall = tankLine(TWELVE, tank('wall-pos', 6)); // to x = 12.15
  const roof = tankLine(TWELVE, tank('roof-pos', 3));

  it('finds a module it runs into, however that one is turned', () => {
    expect(bodiesMeet(wall, hullBody(TWELVE, { x: 15, z: 0, rotY: 0 }))).toBe(true);
    expect(bodiesMeet(wall, hullBody(TWELVE, { x: 18.2, z: 0, rotY: 0 }))).toBe(false);
    // On its corner the same module reaches further.
    expect(bodiesMeet(wall, hullBody(TWELVE, { x: 18.2, z: 0, rotY: Math.PI / 4 }))).toBe(true);
    // Past the end of the tank there is room.
    expect(bodiesMeet(wall, hullBody(TWELVE, { x: 9, z: 12.2, rotY: 0 }))).toBe(false);
  });

  it('goes by the shape of the hull, not by the box round it', () => {
    // The other module's slope leans away: what is up there has more room.
    expect(bodiesMeet(roof, hullBody(TWELVE, { x: 13, z: 0, rotY: 0 }))).toBe(false);
    expect(bodiesMeet({ ...roof, from: { ...roof.from, y: 2 }, to: { ...roof.to, y: 2 } }, hullBody(TWELVE, { x: 12.8, z: 0, rotY: 0 }))).toBe(true);
  });

  it('finds the other tanks', () => {
    const other = (x: number) => tankLine(TWELVE, tank('wall-neg', 6), { x, z: 0, rotY: 0 });
    expect(bodiesMeet(wall, other(24))).toBe(true);
    expect(bodiesMeet(wall, other(24.4))).toBe(false);
  });

  it('is on the floor plan of a tube only if it hangs as low', () => {
    expect(planOf(wall, 0, 3)).toEqual({ x0: expect.closeTo(6.15), x1: expect.closeTo(12.15), z0: -6, z1: 6 });
    expect(planOf(tankLine(TWELVE, tank('ridge', 6)), 0, 3)).toBeNull();
    expect(planOf(tankLine(TWELVE, tank('floor', 3)), 0, 3)).toBeNull();
  });
});

describe('what a tank holds', () => {
  it('goes by its size, and the smallest holds as much as three small ones in a room', () => {
    expect(tankHolds({ across: 1.5, long: 6 })).toBe(3 * TANK_CAPACITY);
    expect(tankHolds({ across: 3, long: 12 })).toBe(2400);
    expect(tankHolds({ across: 6, long: 12 })).toBe(9600);
    expect(tankHolds({ across: 6, long: 30 })).toBe(24000);
  });

  it('💧 is so much ice for one with water, a round number, and the smallest fills two hot tubs', () => {
    const holds = (across: number, long: number) => tankHolds({ across, long, kind: 'water' });
    expect([holds(1.5, 6), holds(3, 12), holds(6, 12), holds(6, 30)]).toEqual([10, 80, 320, 800]);
    for (const across of TANK_ACROSS) for (let long = 6; long <= 30; long += 2) expect(Number.isInteger(holds(across, long))).toBe(true);
  });

  it('🌫️ is what players breathe out in so many hours for one with CO₂: two of them in a day', () => {
    const holds = (across: number, long: number) => tankHolds({ across, long, kind: 'co2' });
    expect([holds(1.5, 6), holds(3, 12), holds(6, 12), holds(6, 30)]).toEqual([6, 48, 192, 480]);
  });
});
