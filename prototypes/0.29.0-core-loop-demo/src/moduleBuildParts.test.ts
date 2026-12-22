/**
 * 🏗️ The pieces of a module under construction: that they go up in order from
 * the door it hangs on, stay where the finished module will be, and leave
 * every welding arm a piece to stand on.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DoorWall } from './doorLayoutDoc';
import { BUILD_STEPS } from './moduleBuild';
import { MAX_ARMS, SET_DOWN, modulePieces, pieceDone, torchAt, type BuildPart } from './moduleBuildParts';
import { MODULE_BUILD_HALF } from './moduleHullParts';

const WALLS: DoorWall[] = ['x-', 'x+', 'y-', 'y+'];
const IN: Record<DoorWall, readonly [number, number]> = { 'x-': [1, 0], 'x+': [-1, 0], 'y-': [0, 1], 'y+': [0, -1] };
/** The middle of a piece: of its place, or of the line it follows. */
const middle = (p: BuildPart) => (p.path ? p.path[Math.floor(p.path.length / 2)] : new THREE.Vector3().setFromMatrixPosition(p.place));
const shapes = (pieces: BuildPart[], step: number) => new Set(pieces.filter((p) => p.step === step).map((p) => p.shape));

describe('the pieces of a module', () => {
  it('go up over the same steps the robots work, each with its own', () => {
    for (const wall of WALLS) {
      const pieces = modulePieces(wall, 0);
      const steps = pieces.map((p) => p.step);
      expect(steps).toEqual([...steps].sort((a, b) => a - b));
      expect(new Set(steps).size).toBe(BUILD_STEPS.length);
      expect(shapes(pieces, 0)).toContain('beam');
      expect(shapes(pieces, 1)).toContain('grate');
      expect([...shapes(pieces, 2)]).toEqual(expect.arrayContaining(['pipe', 'cable', 'blanket', 'plate']));
      expect([...shapes(pieces, 3)]).toEqual(expect.arrayContaining(['cap', 'porthole', 'antenna', 'conduit', 'bellows']));
      // No step's drawing runs ahead of its materials: no plate in the frame.
      expect(shapes(pieces, 0)).not.toContain('plate');
      expect(shapes(pieces, 1)).not.toContain('plate');
      // Only the truss the frame is held on comes off again.
      expect(pieces.filter((p) => p.jig).map((p) => p.shape)).toEqual(['truss', 'truss', 'truss']);
    }
  });

  it('start at the door it hangs on and move away from the station', () => {
    for (const wall of WALLS) {
      const [x, z] = IN[wall];
      const deep = modulePieces(wall, 0).filter((p) => p.step === 0 && p.shape === 'beam').map((p) => middle(p).x * x + middle(p).z * z);
      const third = Math.floor(deep.length / 3);
      const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
      expect(mean(deep.slice(0, third))).toBeLessThan(mean(deep.slice(third, -third)));
      expect(mean(deep.slice(third, -third))).toBeLessThan(mean(deep.slice(-third)));
    }
  });

  it('stand inside the hull until the fit-out hangs things on it', () => {
    for (const wall of WALLS) {
      for (const p of modulePieces(wall, 0)) {
        if (p.jig || p.shape === 'port') continue;
        const at = middle(p);
        const slack = p.step < 3 ? 0.05 : 1.1;
        expect(Math.abs(at.x)).toBeLessThanOrEqual(MODULE_BUILD_HALF + slack);
        expect(Math.abs(at.z)).toBeLessThanOrEqual(MODULE_BUILD_HALF + slack);
      }
    }
  });

  it('put a docking ring at both ends, and a bellows where no tube comes in', () => {
    const ends = (wall: DoorWall, shape: string) => modulePieces(wall, 0).filter((p) => p.shape === shape).map((p) => Math.sign(middle(p).z)).sort();
    expect(ends('y-', 'ring')).toEqual([-1, 1]);
    expect(ends('x-', 'ring')).toEqual([-1, 1]);
    expect(ends('y-', 'bellows')).toEqual([1]);
    expect(ends('y+', 'bellows')).toEqual([-1]);
    expect(ends('x+', 'bellows')).toEqual([-1, 1]);
    // The ring at the tube stands round the door, as far as the hull allows.
    const ring = (lateral: number) => middle(modulePieces('y-', lateral).find((p) => p.shape === 'ring')!).x;
    expect(ring(1.5)).toBeCloseTo(1.5);
    expect(ring(4)).toBeCloseTo(2.2);
  });

  it('leave an arm somewhere to stand for every weld', () => {
    for (const p of modulePieces('x-', 0)) {
      expect(p.feet).toHaveLength(p.seam ? 1 : p.welds.length);
      expect(p.feet.every((f) => f.at.distanceTo(p.welds[0]) < 12 && Math.abs(f.up.length() - 1) < 1e-6)).toBe(true);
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
    const beam = modulePieces('y-', 0).find((p) => p.shape === 'beam')!;
    expect(torchAt(beam, SET_DOWN / 2, torch).welding).toBe(false);
    expect(torchAt(beam, SET_DOWN + 0.1, torch)).toEqual({ foot: beam.feet[0], welding: true });
    expect(torch.distanceTo(beam.welds[0])).toBe(0);
    expect(torchAt(beam, 0.99, torch).foot).toBe(beam.feet[1]);
    expect(torch.distanceTo(beam.welds[1])).toBe(0);
    // A seam is followed all the way round, back to where it began.
    const plate = modulePieces('y-', 0).find((p) => p.shape === 'plate')!;
    torchAt(plate, 1, torch);
    expect(torch.distanceTo(plate.welds[0])).toBeLessThan(0.01);
  });
});
