/**
 * 🛢️ The pieces of a fuel tank outside: that they lie where the rules have the
 * tank, close up from end to end, and go up in the steps the robots work with
 * something to stand on for every weld.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SURFACES, computeOctagonProfile, type HullSurface } from './hullSection';
import { tankLine } from './hullFitting';
import { TANK_ACROSS, TANK_GAP, thickestOn, type HullTank } from './hullTank';
import { formOf, onBarrel, tankBox, tankParts, tankPieces } from './hullTankParts';
import { STEP_WORDS } from './moduleBuild';
import { OFF_WALL } from './moduleBuildParts';
import { mergedPieces } from './moduleBuildView';
import { OUT, barrelOf, onSide } from './moduleHullParts';

/** Modules of every kind: small, long one way or the other, and the largest. */
const HALVES = [{ halfX: 3, halfZ: 6 }, { halfX: 6, halfZ: 15 }, { halfX: 15, halfZ: 6 }, { halfX: 15, halfZ: 15 }];
const SIZES = TANK_ACROSS.flatMap((across) => [6, 10, 12, 20, 30].map((long) => ({ across, long })));
const profileOf = (half: { halfX: number; halfZ: number }) => computeOctagonProfile(half);
const barrelFor = (half: { halfX: number; halfZ: number }) => barrelOf(Math.min(half.halfX, half.halfZ), Math.max(half.halfX, half.halfZ));
const cornersOf = (g: THREE.BufferGeometry): THREE.Vector3[] => {
  const at = g.getAttribute('position');
  return Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i));
};
/** What stands of a tank in the module's room, and not in its barrel's frame. */
const drawn = (half: { halfX: number; halfZ: number }, tank: HullTank): THREE.Box3 => {
  const { narrowAxis } = profileOf(half);
  const skin = tankPieces(barrelFor(half), onBarrel(narrowAxis, tank)).filter((p) => p.shape === 'tankSkin' || p.shape === 'tankEnd');
  return new THREE.Box3().setFromPoints(cornersOf(mergedPieces(skin).steel.rotateY(narrowAxis === 'z' ? Math.PI / 2 : 0)));
};

describe('the pieces of a fuel tank', () => {
  it('lie where the rules have it, whichever way the module does', () => {
    for (const half of HALVES) {
      const profile = profileOf(half);
      for (const side of SURFACES) {
        const long = profile.longHalf > 6 ? 10 : 8;
        const tank: HullTank = { side, across: thickestOn(profile), long, along: profile.longHalf - long / 2 };
        const { from, to } = tankLine(profile, tank);
        const box = drawn(half, tank);
        const middle = box.getCenter(new THREE.Vector3());
        const at = new THREE.Vector3((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
        expect(middle.distanceTo(at), `${side} of ${JSON.stringify(half)}`).toBeLessThan(0.05);
        const size = box.getSize(new THREE.Vector3());
        const lengthways = profile.narrowAxis === 'x' ? 'z' : 'x';
        expect(size[lengthways]).toBeGreaterThan(0.6 * long);
        expect(size[lengthways]).toBeLessThan(long);
        expect(size.y).toBeCloseTo(tank.across, 0);
      }
    }
  });

  it('stay in the room it takes, off the hull and off the tanks beside it', () => {
    const b = barrelOf(12, 15);
    for (const size of SIZES) {
      for (let side = 0; side < 8; side++) {
        const tank = { side, z: 0, ...size };
        const space = tankBox(b, tank);
        const foot = onSide(b, side, 0, 0);
        let [far, low] = [0, 1];
        for (const p of cornersOf(mergedPieces(tankPieces(b, tank)).steel)) {
          far = Math.max(far, Math.abs(p.z));
          low = Math.min(low, p.clone().sub(foot).dot(OUT[side]));
        }
        // Its pipes take it to its full length, and like its feet end on the hull.
        expect([far, low], JSON.stringify(tank)).toEqual([expect.closeTo(size.long / 2, 1), expect.closeTo(0, 1)]);
        expect(far).toBeLessThanOrEqual(size.long / 2 + 1e-3);
        const skin = new THREE.Box3().setFromPoints(cornersOf(mergedPieces(tankPieces(b, tank).filter((p) => p.shape.startsWith('tank'))).steel));
        expect(space.clone().expandByScalar(1e-3).containsBox(skin), JSON.stringify(tank)).toBe(true);
      }
    }
  });

  it('close up from one end to the other, with a strap over every end', () => {
    // One as long as it is thick is all ends.
    expect(formOf({ across: 6, long: 6 }).straps).toEqual([0]);
    for (const size of SIZES) {
      if (size.long === size.across) continue;
      const { straps, joints, tip } = formOf(size);
      expect(straps.length).toBeGreaterThanOrEqual(2);
      for (const list of [straps, joints]) {
        expect(list).toEqual([...list].sort((a, b) => a - b));
        // The same from either end.
        list.forEach((x, i) => expect(x).toBeCloseTo(-list[list.length - 1 - i]));
      }
      for (const x of straps) expect(Math.min(...joints.map((j) => Math.abs(j - x)))).toBeLessThan(1e-9);
      expect([joints[0], joints[joints.length - 1]]).toEqual([straps[0], straps[straps.length - 1]]);
      expect(tip).toBeGreaterThan(straps[straps.length - 1]);
      expect(tip).toBeLessThan(size.long / 2);
      // Each length of the skin goes on where the last one ended.
      const b = barrelOf(12, 15);
      const lengths = tankPieces(b, { side: 1, z: 0, ...size }).filter((p) => p.shape === 'tankSkin').map((p) => {
        const [at, long] = [new THREE.Vector3().setFromMatrixPosition(p.place).z, new THREE.Vector3().setFromMatrixScale(p.place).x];
        return [at - long / 2, at + long / 2];
      }).sort((x, y) => x[0] - y[0]);
      expect(lengths[0][0]).toBeCloseTo(joints[0]);
      lengths.slice(1).forEach(([from], i) => expect(from).toBeCloseTo(lengths[i][1]));
      expect(lengths[lengths.length - 1][1]).toBeCloseTo(joints[joints.length - 1]);
    }
  });

  it('go up in the steps the robots work: brackets, the bare shell, foil and straps, and the pipes', () => {
    const b = barrelOf(6, 6);
    const sides: HullSurface[] = ['ridge', 'roof-pos', 'floor'];
    const parts = tankParts(b, sides.map((side) => onBarrel('x', { side, across: 3, long: 12, along: 0 })));
    const steps = parts.map((p) => p.step);
    expect(steps).toEqual([...steps].sort((x, y) => x - y));
    const shapes = (step: number) => [...new Set(parts.filter((p) => p.step === step).map((p) => p.shape))].sort();
    expect(STEP_WORDS.tanks.map((_, step) => shapes(step))).toEqual([
      ['foot'], ['tankEnd', 'tankSkin'], ['strap', 'tankEnd', 'tankSkin'], ['elbow', 'flange'],
    ]);
    // The bare shell stays under the foil: only that is drawn of a finished one.
    const bare = parts.filter((p) => p.step === 1);
    const foil = parts.filter((p) => p.step === 2 && p.shape !== 'strap');
    expect([bare.every((p) => p.look === 0), foil.some((p) => p.look === 0), foil.length]).toEqual([true, false, bare.length]);
    for (const p of bare) expect(foil.some((q) => q.shape === p.shape && q.place.equals(p.place))).toBe(true);
    // One tank after the other within each.
    const up = (p: (typeof parts)[number]) => SURFACES.findIndex((_, i) => p.from.distanceTo(OUT[i]) < 1e-6);
    const order = bare.map(up);
    expect(order.filter((side, i) => side !== order[i - 1])).toHaveLength(sides.length);
  });

  it('leave an arm somewhere to stand for every weld, on the hull or on the tank', () => {
    for (const size of SIZES) {
      // On the smallest module it fits on, from end to end of it.
      const b = barrelOf(size.across > 3 ? 6 : 3, size.long / 2);
      const { joints } = formOf(size);
      for (const side of [0, 1, 4, 7]) {
        const [foot, corner] = [onSide(b, side, 0, 0), b.outline[side]];
        const half = Math.hypot(corner.a - foot.x, corner.y - foot.y);
        for (const p of tankParts(b, [{ side, z: 0, ...size }])) {
          expect(p.feet).toHaveLength(p.seam ? 1 : p.welds.length);
          p.feet.forEach(({ at, up }, i) => {
            const what = `${p.shape} of ${JSON.stringify(size)}`;
            expect(up.distanceTo(OUT[side])).toBeLessThan(1e-6);
            expect(at.distanceTo(p.welds[i]), what).toBeLessThan(b.wide + 3);
            const off = at.clone().sub(foot);
            const high = off.dot(OUT[side]);
            // On the hull it has the whole of its foot on this side; on the
            // tank it stands where that is at its thickest.
            if (high < 0.2) {
              expect(high).toBeCloseTo(OFF_WALL);
              expect(Math.hypot(off.x, off.y), what).toBeLessThan(half - 0.35);
              expect(Math.abs(off.z), what).toBeLessThan(b.long);
            } else {
              expect(high).toBeCloseTo(TANK_GAP + size.across);
              expect(Math.abs(off.z), what).toBeLessThan(joints[joints.length - 1] + 0.5);
            }
          });
        }
      }
    }
  });

  it('are few enough to draw', () => {
    const b = barrelOf(15, 15);
    const all = Array.from({ length: 8 }, (_, side) => ({ side, z: 0, across: 6, long: 30 }));
    const faces = mergedPieces(all.flatMap((t) => tankPieces(b, t))).steel;
    expect((faces.index?.count ?? faces.getAttribute('position').count) / 3).toBeLessThan(120_000);
  });
});
