/**
 * ☀️ The pieces of a solar panel outside: that they lie where the rules have
 * the panel, off the hull and in the room it takes, and go up in the steps the
 * robots work with something to stand on for every weld.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WING_SIDES, PANEL_WIDE, panelReach, panelSlabs, standsUnder, widestOn, type HullPanel, type Slab } from './hullPanel';
import { panelOnBarrel, panelParts, panelPieces } from './hullPanelParts';
import { SURFACES, computeOctagonProfile, middleOfSide, sectionToWorld } from './hullSection';
import { STEP_WORDS } from './moduleBuild';
import { OFF_WALL } from './moduleBuildParts';
import { mergedPieces } from './moduleBuildView';
import { OUT, barrelOf, onSide } from './moduleHullParts';

/** Modules of every kind: small, long one way or the other, and the largest. */
const HALVES = [{ halfX: 3, halfZ: 6 }, { halfX: 6, halfZ: 15 }, { halfX: 15, halfZ: 6 }, { halfX: 15, halfZ: 15 }];
type Half = (typeof HALVES)[number];
const profileOf = (half: Half) => computeOctagonProfile(half);
const barrelFor = (half: Half) => barrelOf(Math.min(half.halfX, half.halfZ), Math.max(half.halfX, half.halfZ));
const cornersOf = (g: THREE.BufferGeometry): THREE.Vector3[] => {
  const at = g.getAttribute('position');
  return Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i));
};
/** Every size there is of every kind, on every side it can be on. */
const panelsOn = (half: Half): HullPanel[] => {
  const profile = profileOf(half);
  const lengths = [6, 8, 12, 20, 30].filter((long) => long <= 2 * profile.longHalf);
  return [
    ...SURFACES.flatMap((side) => PANEL_WIDE.flat.filter((w) => w <= widestOn(profile, side)).flatMap((wide) =>
      lengths.map((long): HullPanel => ({ kind: 'flat', side, wide, long, along: profile.longHalf - long / 2 })))),
    ...WING_SIDES.flatMap((side) => PANEL_WIDE.wing.flatMap((wide) => [6, 18, 30].map((long): HullPanel => ({ kind: 'wing', side, wide, long, along: 1 })))),
  ];
};
/** All corners of a panel as drawn, in the module's room and not in its
 *  barrel's frame. */
const drawn = (half: Half, panel: HullPanel): THREE.Vector3[] => {
  const { narrowAxis } = profileOf(half);
  return cornersOf(mergedPieces(panelPieces(barrelFor(half), panelOnBarrel(narrowAxis, panel))).steel.rotateY(narrowAxis === 'z' ? Math.PI / 2 : 0));
};

/** Tells whether a spot is in a slab, or no further than `by` from it. */
const roomOf = ({ outline, from, to }: Slab, by: number): ((a: number, y: number, z: number) => boolean) => {
  const next = (i: number) => outline[(i + 1) % outline.length];
  const turn = Math.sign(outline.reduce((sum, p, i) => sum + p.a * next(i).y - next(i).a * p.y, 0));
  // Each edge as the way in from it, and where that begins.
  const edges = outline.map((p, i) => {
    const [da, dy] = [next(i).a - p.a, next(i).y - p.y];
    const long = turn * Math.hypot(da, dy);
    return [-dy / long, da / long, (da * p.y - dy * p.a) / long - by];
  });
  return (a, y, z) => z >= from - by && z <= to + by && edges.every(([ia, iy, least]) => ia * a + iy * y >= least);
};

describe('the pieces of a solar panel', () => {
  it('lie in the room the rules give it, whichever way the module does, and fill that', () => {
    for (const half of HALVES) {
      const profile = profileOf(half);
      const { narrowAxis } = profile;
      for (const panel of panelsOn(half)) {
        const what = `${JSON.stringify(panel)} of ${JSON.stringify(half)}`;
        const { at, out } = middleOfSide(profile, panel.side);
        const outwards = sectionToWorld(narrowAxis, out.a, out.y, 0);
        const foot = sectionToWorld(narrowAxis, at.a, at.y, 0);
        const [off, along]: [number[], number[]] = [[], []];
        const corners = drawn(half, panel);
        for (const p of corners) {
          off.push((p.x - foot.x) * outwards.x + (p.y - foot.y) * outwards.y + (p.z - foot.z) * outwards.z);
          along.push((narrowAxis === 'x' ? p.z : p.x) - panel.along);
        }
        const slabs = panelSlabs(profile, panel);
        const reach = Math.max(...slabs.flatMap(({ outline }) => outline.map((p) => (p.a - at.a) * out.a + (p.y - at.y) * out.y)));
        // It ends on the hull, and as far out as is said of it.
        expect(Math.min(...off), what).toBeGreaterThan(-0.01);
        expect(Math.min(...off), what).toBeLessThan(0.1);
        expect(Math.abs(Math.max(...off) - reach), what).toBeLessThan(0.2);
        // None of it is anywhere else, but for a clamp or a pipe: something on
        // the next side could be there. (Across, a long one is as a short one.)
        const rooms = slabs.map((slab) => roomOf(slab, 0.28));
        const outside = panel.long > 8 ? [] : corners.filter(({ x, y, z }) => !rooms.some((has) => (narrowAxis === 'x' ? has(x, y, z) : has(z, y, x))));
        expect(outside, what).toEqual([]);
        const halfAlong = Math.max(...slabs.map(({ to }) => to - panel.along));
        for (const end of [Math.max(...along), -Math.min(...along)]) {
          expect(end, what).toBeLessThan(halfAlong + 0.12);
          expect(end, what).toBeGreaterThan(halfAlong - 0.15);
        }
        expect(Math.max(...off), what).toBeLessThan(panelReach(panel) + 0.2);
      }
    }
  }, 20_000);

  it('go up in the steps the robots work: mounts, frames, cells and wiring, one panel after the other in each', () => {
    const b = barrelOf(6, 6);
    const panels: HullPanel[] = [
      { kind: 'flat', side: 'roof-neg', wide: 3, long: 12, along: 0 }, { kind: 'flat', side: 'roof-pos', wide: 3, long: 12, along: 0 },
      { kind: 'wing', side: 'ridge', wide: 12, long: 18, along: 0 },
    ];
    const parts = panelParts(b, panels.map((p) => panelOnBarrel('x', p)));
    const steps = parts.map((p) => p.step);
    expect(steps).toEqual([...steps].sort((x, y) => x - y));
    const shapes = (step: number) => [...new Set(parts.filter((p) => p.step === step).map((p) => p.shape))].sort();
    expect(STEP_WORDS.panels.map((_, step) => shapes(step))).toEqual([
      ['panelStand', 'wingJoint'], ['panelFrame', 'wingBar', 'wingBoom'], ['panelCells', 'wingSheet'], ['panelLead', 'wingTie'],
    ]);
    expect(parts.filter((p) => p.shape === 'panelStand')).toHaveLength(2 * standsUnder({ long: 12 }));
    // Nothing is drawn of a finished one that was not put up.
    expect(parts).toHaveLength(panels.reduce((sum, p) => sum + panelPieces(b, panelOnBarrel('x', p)).length, 0));
  });

  it('give the robots something to put up in every step, whatever the size', () => {
    for (const half of HALVES) {
      const { narrowAxis } = profileOf(half);
      for (const panel of panelsOn(half)) {
        const steps = new Set(panelParts(barrelFor(half), [panelOnBarrel(narrowAxis, panel)]).map((p) => p.step));
        expect([...steps], JSON.stringify(panel)).toEqual(STEP_WORDS.panels.map((_, step) => step));
      }
    }
  });

  it('leave an arm somewhere to stand for every weld, off the hull or on the panel', () => {
    for (const half of HALVES) {
      const b = barrelFor(half);
      const { narrowAxis } = profileOf(half);
      for (const panel of panelsOn(half)) {
        const on = panelOnBarrel(narrowAxis, panel);
        const foot = onSide(b, on.side, 0, on.z);
        for (const p of panelParts(b, [on])) {
          const what = `${p.shape} of ${JSON.stringify(panel)}`;
          expect(p.feet, what).toHaveLength(p.seam ? 1 : p.welds.length);
          for (const { at, up } of p.feet) {
            expect(up.length()).toBeCloseTo(1);
            expect(at.clone().sub(foot).dot(OUT[on.side]), what).toBeGreaterThan(OFF_WALL - 1e-6);
          }
          p.welds.forEach((weld, i) => expect(weld.distanceTo(p.feet[p.seam ? 0 : i].at), what).toBeLessThan(9));
        }
      }
    }
  });

  it('are few enough to draw', () => {
    const b = barrelOf(15, 15);
    const all: HullPanel[] = SURFACES.map((side) => (WING_SIDES.includes(side) ? { kind: 'wing', side, wide: 12, long: 30, along: 0 }
      : { kind: 'flat', side, wide: 6, long: 30, along: 0 }));
    const faces = mergedPieces(all.flatMap((p) => panelPieces(b, panelOnBarrel('x', p)))).steel;
    expect((faces.index?.count ?? faces.getAttribute('position').count) / 3).toBeLessThan(120_000);
  });
});
