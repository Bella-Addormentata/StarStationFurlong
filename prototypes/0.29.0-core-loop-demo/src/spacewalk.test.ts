/** 👩‍🚀 Flying about in a space suit (spacewalk.ts): it takes fuel to stop, a rope holds, and everybody comes home. */
import { describe, expect, it } from 'vitest';
import { BURN } from './suit';
import { FASTEST, NOTHING, PUSH, REACH, ROUND, apart, atHatch, changeLine, axesOf, homeBy, pullUpTo, setOut, stepWalk, turnsTo, type Asks, type Outside, type V3, type Walk } from './spacewalk';

/** A module of 6 × 4 × 6 m, and a longer one behind it. */
const box = (p: V3, [x0, x1]: number[], [y0, y1]: number[], [z0, z1]: number[]): number => Math.hypot(Math.max(0, x0 - p.x, p.x - x1), Math.max(0, y0 - p.y, p.y - y1), Math.max(0, z0 - p.z, p.z - z1));
const around: Outside = {
  door: { x: 0, y: 1.2, z: 4 }, out: { x: 0, y: 0, z: 1 }, reel: { x: 0.9, y: 1, z: 3.4 }, over: 7, below: -4,
  far: (p) => Math.min(box(p, [-3, 3], [-1, 4.5], [-3, 3]), box(p, [-3, 3], [-1, 4.5], [-19, -5])),
};
const DT = 1 / 30;
const asks = (some: Partial<Asks>): Asks => ({ ...NOTHING, ...some });
function go(walk: Walk, some: Partial<Asks>, s: number): boolean {
  for (let t = 0; t < s; t += DT) if (stepWalk(walk, asks(some), DT, around)) return true;
  return false;
}
const start = (line: Walk['line'] = 'free', air = 600, gas = 1): Walk => setOut(around, line, air, gas);
const speed = ({ v }: Walk): number => Math.hypot(v.x, v.y, v.z);

describe('flying', () => {
  it('drifts on for ever, and takes as much to stop as to get going', () => {
    const walk = start();
    walk.v = { x: 0, y: 0, z: 0 };
    go(walk, { ahead: 1 }, 2);
    expect(speed(walk)).toBeCloseTo(2 * PUSH, 0);
    const [was, gas] = [speed(walk), walk.gas];
    expect(gas).toBeCloseTo(1 - 2 / BURN, 2);
    go(walk, {}, 3);
    expect([speed(walk), walk.gas, walk.burn]).toEqual([was, gas, null]);
    go(walk, { brake: true }, 4);
    expect(speed(walk)).toBeLessThan(0.05);
    // Once it stands still the brake takes no more.
    expect(1 - walk.gas).toBeCloseTo(4 / BURN, 2);
    expect(walk.at.z).toBeGreaterThan(8);
  });

  it('goes the way that one looks, and no faster than it can', () => {
    const walk = start();
    walk.yaw = Math.PI / 2;
    const { ahead, right, up } = axesOf(walk);
    expect([ahead.x, right.z, up.y]).toEqual([expect.closeTo(1), expect.closeTo(1), expect.closeTo(1)]);
    go(walk, { ahead: 1, up: 0.3 }, 12);
    expect(speed(walk)).toBeCloseTo(FASTEST, 5);
    expect(walk.v.x).toBeGreaterThan(5);
    go(walk, { tilt: 0.2 }, 1);
    expect(walk.pitch).toBeLessThan(1.4);
  });

  it('does nothing without fuel, and hand over hand still works on a rope', () => {
    const walk = start('rope', 600, 0);
    go(walk, { ahead: 1, up: 1 }, 5);
    expect([walk.burn, speed(walk)]).toEqual([null, expect.closeTo(0.7)]);
    go(walk, { pull: true }, 9);
    expect(atHatch(walk, around)).toBe(true);
  });
});

describe('what is around', () => {
  it('stops one at a hull, whatever the speed', () => {
    const walk = start();
    Object.assign(walk, { at: { x: 0, y: 1.5, z: 14 }, v: { x: 0.4, y: 0, z: -6 } });
    let bump = 0;
    for (let t = 0; t < 4; t += 0.1) {
      stepWalk(walk, NOTHING, 0.1, around);
      bump = Math.max(bump, walk.bump);
      expect(around.far(walk.at)).toBeGreaterThan(ROUND - 0.02);
    }
    expect(bump).toBeCloseTo(6, 0);
    // It is off again, slowly, and still sliding to the side.
    expect([walk.v.z > 0 && walk.v.z < 2, walk.v.x > 0.2]).toEqual([true, true]);
  });

  it('holds one on a rope, and on a hose sooner', () => {
    for (const line of ['rope', 'hose'] as const) {
      const walk = start(line);
      go(walk, { ahead: 1 }, 14);
      expect(apart(walk.at, around.reel)).toBeLessThan(REACH[line] + 0.01);
      expect(apart(walk.at, around.reel)).toBeGreaterThan(REACH[line] - 3);
    }
  });
});

describe('coming home', () => {
  const spots: V3[] = [{ x: 0, y: 1.2, z: 40 }, { x: 0, y: 2, z: -40 }, { x: 12, y: 1, z: -12 }, { x: 0, y: -9, z: -10 }, { x: 4, y: 1.5, z: -4 }, { x: -60, y: 30, z: -60 }];
  it('finds the way from wherever one is, around the station', () => {
    for (const at of spots) {
      const walk = { ...start(), at, v: { x: 0, y: 0, z: 0 }, home: { why: 'asked' as const, since: 0 } };
      let done = false;
      for (let t = 0; t < 70 && !done; t += DT) {
        done = stepWalk(walk, NOTHING, DT, around);
        expect(around.far(walk.at)).toBeGreaterThan(ROUND - 0.05);
      }
      expect([done, apart(walk.at, around.door) < 1], JSON.stringify(at)).toEqual([true, true]);
    }
    expect(homeBy({ at: { x: 0, y: 1.2, z: 9 } }, around)).toBe(around.door);
  });

  it('is by itself before the air is out, and when one is too far off', () => {
    const walk = start('free', 100);
    expect(go(walk, { ahead: 0.4 }, 110)).toBe(true);
    expect([walk.home?.why, walk.air > 0]).toEqual(['air', true]);
    const far = start();
    far.v = { x: 0, y: 0, z: 6 };
    expect(go(far, {}, 100)).toBe(true);
    expect(far.home?.why).toBe('far');
    // On a hose there is always air.
    const hose = start('hose', 30);
    expect([go(hose, {}, 90), hose.home, hose.air]).toEqual([false, null, Infinity]);
  });

  it('is over after a while in any case', () => {
    const shut = { ...around, far: () => 0 };
    const walk = { ...start(), at: { x: 0, y: 1, z: 60 }, home: { why: 'asked' as const, since: 0 } };
    let t = 0;
    while (!stepWalk(walk, NOTHING, 0.1, shut) && t < 200) t += 0.1;
    expect(t).toBeLessThan(95);
  });
});

it('🧑‍🏭 pulls up to what one holds on to, looks at it, and comes to rest there', () => {
  const walk = { ...setOut(around, 'rope', 900, 1), at: { x: 10, y: 2, z: 10 }, v: { x: 1, y: 0, z: 0 } };
  const spot = { x: 14, y: 4, z: 13 };
  for (let t = 0; t < 8; t += 0.05) {
    pullUpTo(walk, spot, 2.4, 0.05);
    const { turn, tilt } = turnsTo(walk, spot, 0.09);
    expect(Math.max(Math.abs(turn), Math.abs(tilt))).toBeLessThanOrEqual(0.09 + 1e-9);
    walk.yaw += turn;
    walk.pitch += tilt;
    for (const way of ['x', 'y', 'z'] as const) walk.at[way] += walk.v[way] * 0.05;
  }
  expect([apart(walk.at, spot), Math.hypot(walk.v.x, walk.v.y, walk.v.z)]).toEqual([expect.closeTo(2.4, 1), expect.closeTo(0, 1)]);
  const { ahead } = axesOf(walk);
  const off = apart(walk.at, spot);
  expect((ahead.x * (spot.x - walk.at.x) + ahead.y * (spot.y - walk.at.y) + ahead.z * (spot.z - walk.at.z)) / off).toBeGreaterThan(0.999);
  expect(walk.gas).toBe(1);
});

it('another line: a hose has air without end, and fills the suit again', () => {
  const walk = { line: 'rope', air: 90 } as Walk;
  changeLine(walk, 'free', 600);
  expect([walk.line, walk.air]).toEqual(['free', 90]);
  changeLine(walk, 'hose', 600);
  expect([walk.line, walk.air]).toEqual(['hose', Infinity]);
  changeLine(walk, 'rope', 600);
  expect([walk.line, walk.air]).toEqual(['rope', 600]);
});
