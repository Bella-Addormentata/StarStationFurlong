// jackTrail.ts tests: a pallet jack is pulled along behind its fox like a trailer, or pushed
// ahead of it, and its rollers never slide sideways.

import { describe, expect, it } from 'vitest';
import { HANDLE, ahead, behind, outOfReach, swing, trail, wrap, type JackPose, type Spot } from './jackTrail';

const BASE = 1.14;
const far = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);
const rollers = (jack: JackPose): Spot => ahead(jack, jack.a, BASE);

/** The jack at each step of a fox that walks from spot to spot, 5 cm at a time. */
function pull(jack: JackPose, path: readonly Spot[]): Array<{ fox: Spot; jack: JackPose }> {
  const steps: Array<{ fox: Spot; jack: JackPose }> = [];
  let [fox] = path;
  for (const to of path.slice(1)) {
    const [from, long] = [fox, far(fox, to)];
    for (let i = 1; i <= Math.ceil(long / 0.05); i++) {
      const part = Math.min(1, (i * 0.05) / long);
      fox = { x: from.x + (to.x - from.x) * part, z: from.z + (to.z - from.z) * part };
      jack = trail(jack, fox, BASE);
      steps.push({ fox, jack });
    }
  }
  return steps;
}

describe('a jack that is pulled along', () => {
  it('is straight behind a fox that walks straight on, its forks pointing back', () => {
    for (const facing of [0, 0.7, Math.PI / 2, Math.PI, -2]) {
      const start = { x: 1, z: -2 };
      const { fox, jack } = pull(behind(start, facing), [start, ahead(start, facing, 3)]).at(-1)!;
      const straight = behind(fox, facing);
      expect(far(jack, straight)).toBeCloseTo(0, 6);
      expect(wrap(jack.a - facing)).toBeCloseTo(Math.PI * Math.sign(wrap(jack.a - facing)), 6);
    }
  });

  it('stays on its handle, follows round corners, and rolls only the way its forks point', () => {
    const corner = [{ x: 0, z: 0 }, { x: 0, z: 2 }, { x: 4, z: 2 }, { x: 4, z: -2 }, { x: 0.5, z: -5 }];
    const steps = pull(behind(corner[0], 0), corner);
    let was = behind(corner[0], 0);
    for (const { fox, jack } of steps) {
      expect(far(fox, jack)).toBeCloseTo(HANDLE, 6);
      const [a, b] = [rollers(was), rollers(jack)];
      const slid = Math.abs((b.x - a.x) * Math.cos(jack.a) - (b.z - a.z) * Math.sin(jack.a));
      expect(slid).toBeLessThan(0.003);
      was = jack;
    }
    // Some way after the last corner it is behind the fox again.
    const { fox, jack } = steps.at(-1)!;
    expect(far(jack, behind(fox, Math.atan2(-3.5, -3)))).toBeLessThan(0.12);
  });

  it('is pushed ahead by a fox that walks up to it', () => {
    const start = { x: 0, z: 0 };
    const jack: JackPose = { ...ahead(start, 0, HANDLE), a: 0 };
    const end = pull(jack, [start, { x: 0, z: 2 }]).at(-1)!;
    expect(end.jack.x).toBeCloseTo(0, 6);
    expect(end.jack.z).toBeCloseTo(2 + HANDLE, 6);
    expect(end.jack.a).toBeCloseTo(0, 6);
  });

  it('never folds up further than its handle turns, whatever the fox does', () => {
    const zigzag = Array.from({ length: 40 }, (_, i) => ({ x: Math.sin(i * 2.4) * 1.5, z: Math.cos(i * 1.7) * 1.5 }));
    for (const { fox, jack } of pull(behind(zigzag[0], 0), zigzag)) {
      expect([jack.x, jack.z, jack.a].every(Number.isFinite)).toBe(true);
      expect(Math.abs(wrap(jack.a - Math.atan2(jack.x - fox.x, jack.z - fox.z)))).toBeLessThanOrEqual(1.3 + 1e-9);
    }
    // Nor does it go anywhere at all when the fox stands in the very same spot.
    expect(trail({ x: 1, z: 1, a: 0.5 }, { x: 1, z: 1 }, BASE)).toMatchObject({ x: 1 + Math.sin(0.5) * HANDLE, z: 1 + Math.cos(0.5) * HANDLE });
  });
});

it('is out of reach of a fox that didn’t walk to where it is', () => {
  const jack = behind({ x: 0, z: 0 }, 0);
  expect([{ x: 0, z: 0 }, { x: 0, z: 0.9 }, { x: 0, z: -HANDLE }, { x: 0, z: 1.1 }, { x: 5, z: 0 }].map((fox) => outOfReach(jack, fox))).toEqual([false, false, false, true, true]);
});

it('is swung round its fox, the shorter way, and not through it', () => {
  const fox = { x: 2, z: 1 };
  const [from, to] = [behind(fox, 0.4), { ...ahead(fox, -2.9, HANDLE), a: 2.2 }];
  for (const [part, is] of [[0, from], [1, to]] as const) {
    const at = swing(from, to, fox, part);
    expect(far(at, is)).toBeCloseTo(0, 6);
    expect(wrap(at.a - is.a)).toBeCloseTo(0, 6);
  }
  let [round, was] = [0, from];
  for (let i = 1; i <= 20; i++) {
    const at = swing(from, to, fox, i / 20);
    expect(far(at, fox)).toBeCloseTo(HANDLE, 6);
    round += far(at, was);
    was = at;
  }
  // From straight behind (0.4 + π) to -2.9 it is 0.16 round, not 6.12.
  expect(round).toBeLessThan(0.2);
  // From one side of straight back (π) to the other it is as short.
  const [left, right] = [3, -3].map((a): JackPose => ({ ...ahead(fox, a, HANDLE), a }));
  const half = swing(left, right, fox, 0.5);
  expect([far(half, ahead(fox, Math.PI, HANDLE)), Math.abs(wrap(half.a - Math.PI))]).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6)]);
});

it('keeps an angle between -π and π', () => {
  expect([0, 3, 4, -4, 7].map((a) => Number(wrap(a).toFixed(4)))).toEqual([0, 3, 4 - 2 * Math.PI, 2 * Math.PI - 4, 7 - 2 * Math.PI].map((a) => Number(a.toFixed(4))));
});
