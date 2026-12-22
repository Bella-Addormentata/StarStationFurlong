/**
 * 🏗️ The pieces of a module under construction: that they go up in order from
 * the door it hangs on, stay where the finished module will be, and leave
 * every welding arm a piece to stand on.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DoorWall } from './doorLayoutDoc';
import { STEP_WORDS } from './moduleBuild';
import { MAX_ARMS, SEAM_WORK, SET_DOWN, modulePieces, pieceDone, ringPieces, torchAt, type BuildPart } from './moduleBuildParts';
import { STANDARD, barrelOf, type Barrel } from './moduleHullParts';

const WALLS: DoorWall[] = ['x-', 'x+', 'y-', 'y+'];
const IN: Record<DoorWall, readonly [number, number]> = { 'x-': [1, 0], 'x+': [-1, 0], 'y-': [0, 1], 'y+': [0, -1] };
/** The middle of a piece: of its place, or of the line it follows. */
const middle = (p: BuildPart) => (p.path ? p.path[Math.floor(p.path.length / 2)] : new THREE.Vector3().setFromMatrixPosition(p.place));
/** The pieces of the standard module, or of one with this barrel. */
const piecesOf = (wall: DoorWall, lateral = 0, b: Barrel = STANDARD) => modulePieces(b, { wall, lateral });
/** From one tile by one to five by five. */
const SIZES = [[3, 3], [6, 9], [3, 15], [9, 9], [6, 15], [15, 15]].map(([wide, long]) => barrelOf(wide, long));
const shapes = (pieces: BuildPart[], step: number) => new Set(pieces.filter((p) => p.step === step).map((p) => p.shape));

describe('the pieces of a module', () => {
  it('go up over the same steps the robots work, each with its own', () => {
    for (const [wall, b] of WALLS.flatMap((w) => [STANDARD, ...SIZES].map((size) => [w, size] as const))) {
      const pieces = piecesOf(wall, 0, b);
      const steps = pieces.map((p) => p.step);
      expect(steps).toEqual([...steps].sort((x, y) => x - y));
      expect(new Set(steps).size).toBe(STEP_WORDS.new.length);
      expect(shapes(pieces, 0)).toContain('beam');
      expect(shapes(pieces, 1)).toContain('grate');
      expect([...shapes(pieces, 2)]).toEqual(expect.arrayContaining(['pipe', 'cable', 'blanket', 'plate']));
      expect([...shapes(pieces, 3)]).toEqual(expect.arrayContaining(['cap', 'porthole', 'conduit', 'bellows', ...(b.long > 3 ? ['antenna'] : [])]));
      // No step's drawing runs ahead of its materials: no plate in the frame.
      expect(shapes(pieces, 0)).not.toContain('plate');
      expect(shapes(pieces, 1)).not.toContain('plate');
      // Only the truss the frame is held on comes off again.
      expect(new Set(pieces.filter((p) => p.jig).map((p) => p.shape))).toEqual(new Set(['truss']));
    }
  });

  it('start at the door it hangs on and move away from the station', () => {
    for (const wall of WALLS) {
      const [x, z] = IN[wall];
      const deep = piecesOf(wall).filter((p) => p.step === 0 && p.shape === 'beam').map((p) => middle(p).x * x + middle(p).z * z);
      const third = Math.floor(deep.length / 3);
      const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
      expect(mean(deep.slice(0, third))).toBeLessThan(mean(deep.slice(third, -third)));
      expect(mean(deep.slice(third, -third))).toBeLessThan(mean(deep.slice(-third)));
    }
  });

  it('stand inside the hull until the fit-out hangs things on it', () => {
    for (const [wall, b] of WALLS.flatMap((w) => [STANDARD, ...SIZES].map((size) => [w, size] as const))) {
      for (const p of piecesOf(wall, 0, b)) {
        if (p.jig || p.shape === 'port') continue;
        const at = middle(p);
        const slack = p.step < 3 ? 0.05 : 1.1;
        expect(Math.abs(at.x)).toBeLessThanOrEqual(b.wide + slack);
        expect(Math.abs(at.z)).toBeLessThanOrEqual(b.long + slack);
      }
    }
  });

  it('put a docking ring at both ends, and a bellows where no tube comes in', () => {
    const ends = (wall: DoorWall, shape: string) => piecesOf(wall).filter((p) => p.shape === shape).map((p) => Math.sign(middle(p).z)).sort();
    expect(ends('y-', 'ring')).toEqual([-1, 1]);
    expect(ends('x-', 'ring')).toEqual([-1, 1]);
    expect(ends('y-', 'bellows')).toEqual([1]);
    expect(ends('y+', 'bellows')).toEqual([-1]);
    expect(ends('x+', 'bellows')).toEqual([-1, 1]);
    // The ring at the tube stands round the door, as far as the hull allows.
    const ring = (lateral: number) => middle(piecesOf('y-', lateral).find((p) => p.shape === 'ring')!).x;
    expect(ring(1.5)).toBeCloseTo(1.5);
    expect(ring(4)).toBeCloseTo(2.2);
  });

  it('have none at an end a cupola has, once one was put there', () => {
    const open = barrelOf(6, 9, [-9, 5]);
    for (const wall of ['y-', 'x+'] as const) {
      const pieces = piecesOf(wall, 0, open);
      expect(pieces.filter((p) => !p.jig && middle(p).z > open.to).map((p) => p.shape)).toEqual([]);
      const count = (shape: string) => pieces.filter((p) => p.shape === shape).length;
      expect([count('ring'), count('bellows')]).toEqual([1, wall === 'y-' ? 0 : 1]);
      expect(new Set(pieces.map((p) => p.step)).size).toBe(4);
    }
  });

  it('leave an arm somewhere to stand for every weld', () => {
    for (const b of [STANDARD, ...SIZES]) {
      for (const p of piecesOf('x-', 0, b)) {
        expect(p.feet).toHaveLength(p.seam ? 1 : p.welds.length);
        expect(p.feet.every((f, i) => f.at.distanceTo(p.welds[i]) < b.wide + 3 && Math.abs(f.up.length() - 1) < 1e-6)).toBe(true);
      }
    }
  });

  it('are more of them the larger it is, few enough to draw', () => {
    const count = (b: Barrel) => piecesOf('y-', 0, b).length;
    const counts = SIZES.map(count);
    expect(counts).toEqual([...counts].sort((x, y) => x - y));
    expect(counts[0]).toBeLessThan(count(STANDARD));
    expect(counts[counts.length - 1]).toBeLessThan(1500);
  });
});

describe('the rings that make a module longer', () => {
  /** Six metres more at either end of a module, or twelve, up to a cupola. */
  const STRETCHES: Array<[Barrel, 1 | -1]> = [
    [barrelOf(6, 9, [3, 9]), 1], [barrelOf(6, 9, [-9, -3]), -1], [barrelOf(3, 15, [3, 15]), 1], [barrelOf(15, 15, [-13, -7]), -1],
  ];

  it('go up over the same steps the robots work, between two seams', () => {
    for (const [b, sign] of STRETCHES) {
      const pieces = ringPieces(b, sign, []);
      const steps = pieces.map((p) => p.step);
      expect(steps).toEqual([...steps].sort((x, y) => x - y));
      expect(new Set(steps).size).toBe(STEP_WORDS.longer.length);
      expect([...shapes(pieces, 0), ...shapes(pieces, 5)]).toEqual(['seam', 'seam']);
      expect(shapes(pieces, 1)).toContain('beam');
      expect([...shapes(pieces, 2)]).toEqual(expect.arrayContaining(['beam', 'grate']));
      expect([...shapes(pieces, 3)]).toEqual(expect.arrayContaining(['pipe', 'blanket', 'plate']));
      expect(shapes(pieces, 4)).toContain('plate');
      for (const step of [1, 2]) expect(shapes(pieces, step)).not.toContain('plate');
      // The cap is cut loose at the old end and welded on at the new one, all
      // the way round, with time in that step left to move it.
      const [old, end] = sign > 0 ? [b.from, b.to] : [b.to, b.from];
      for (const [step, z, during] of [[0, old, [0, SEAM_WORK]], [5, end, [1 - SEAM_WORK, 1]]] as const) {
        const seam = pieces.filter((p) => p.step === step);
        expect(seam).toHaveLength(8);
        for (const p of seam) {
          expect(p.during).toEqual(during);
          expect(p.welds.map((w) => w.z)).toEqual([z, z]);
        }
      }
    }
  });

  it('go in where the module grows, from its old end out, and nowhere else', () => {
    for (const [b, sign] of STRETCHES) {
      const pieces = ringPieces(b, sign, []).filter((p) => p.shape !== 'seam');
      const out = pieces.filter((p) => p.step === 1).map((p) => sign * middle(p).z);
      const third = Math.floor(out.length / 3);
      const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
      expect(mean(out.slice(0, third))).toBeLessThan(mean(out.slice(-third)));
      for (const p of pieces) {
        expect(middle(p).z).toBeGreaterThanOrEqual(b.from - 0.05);
        expect(middle(p).z).toBeLessThanOrEqual(b.to + 0.05);
      }
    }
  });

  it('leave an arm somewhere to stand for every weld', () => {
    for (const [b, sign] of STRETCHES) {
      for (const p of ringPieces(b, sign, [])) {
        expect(p.feet).toHaveLength(p.seam ? 1 : p.welds.length);
        expect(p.feet.every((f, i) => f.at.distanceTo(p.welds[i]) < b.wide + 3 && Math.abs(f.up.length() - 1) < 1e-6)).toBe(true);
      }
    }
  });
});

describe('the work on them', () => {
  it('gives each arm a piece of its own, one after the other', () => {
    const count = 30;
    for (let arms = 1; arms <= MAX_ARMS; arms++) {
      const done = (part: number) => Array.from({ length: count }, (_, k) => pieceDone(k, count, part, arms));
      expect(done(0).every((d) => d === 0)).toBe(true);
      expect(done(1).every((d) => d === 1)).toBe(true);
      for (const part of [0.1, 0.33, 0.5, 0.87]) {
        const at = done(part);
        expect(at.filter((d) => d > 0 && d < 1).length).toBeLessThanOrEqual(arms);
        expect(at).toEqual([...at].sort((a, b) => b - a));
      }
    }
  });

  it('sets a piece down first, then welds it from end to end', () => {
    const torch = new THREE.Vector3();
    const beam = piecesOf('y-').find((p) => p.shape === 'beam')!;
    expect(torchAt(beam, SET_DOWN / 2, torch).welding).toBe(false);
    expect(torchAt(beam, SET_DOWN + 0.1, torch)).toEqual({ foot: beam.feet[0], welding: true });
    expect(torch.distanceTo(beam.welds[0])).toBe(0);
    expect(torchAt(beam, 0.99, torch).foot).toBe(beam.feet[1]);
    expect(torch.distanceTo(beam.welds[1])).toBe(0);
    // A seam is followed all the way round, back to where it began.
    const plate = piecesOf('y-').find((p) => p.shape === 'plate')!;
    torchAt(plate, 1, torch);
    expect(torch.distanceTo(plate.welds[0])).toBeLessThan(0.01);
  });
});
