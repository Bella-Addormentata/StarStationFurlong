/**
 * 🛰️ The hull of a finished module at any size: plated all round, shut at both
 * ends, and out of the way of whatever its owner has put on it.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mergedPieces } from './moduleBuildView';
import {
  AXIS_Y, PLATE, RING_OUTER, barrelOf, boundsOf, finishedPieces, hullCells, lining, sheet, type FinishedHull, type HullDoor, type Piece,
} from './moduleHullParts';

/** Half the width and the length of a barrel: every shape a room can have. */
const SHAPES = [[3, 3], [3, 15], [6, 6], [6, 12], [9, 9], [15, 15]] as const;
const at = (p: Piece) => new THREE.Vector3().setFromMatrixPosition(p.place);
const box = (x0: number, z0: number, x1: number, z1: number) => new THREE.Box3(new THREE.Vector3(x0, -0.6, z0), new THREE.Vector3(x1, 4.4, z1));

function hull(wide: number, long: number, over: Partial<FinishedHull> = {}): FinishedHull {
  return { barrel: barrelOf(wide, long), doors: [], ends: [-1, 1], windows: [], taken: [], ...over };
}

/** How many of 300 rays from all round to the middle of the module get there
 *  through more than a seam: with nothing in the way a hand to the side
 *  either. */
function openings(h: FinishedHull): number {
  const mesh = new THREE.Mesh(mergedPieces(finishedPieces(h)).steel, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const RAYS = 300;
  return Array.from({ length: RAYS }, (_, i) => {
    const y = 1 - (2 * i + 1) / RAYS;
    const turn = i * Math.PI * (3 - Math.sqrt(5));
    const way = new THREE.Vector3(Math.cos(turn) * Math.sqrt(1 - y * y), y, Math.sin(turn) * Math.sqrt(1 - y * y));
    const side = new THREE.Vector3(0.36, 0.48, 0.8).cross(way).setLength(0.08);
    return [new THREE.Vector3(), side, side.clone().cross(way)].every((aside) =>
      new THREE.Raycaster(new THREE.Vector3(0, AXIS_Y, 0).addScaledVector(way, 60).add(aside), way.clone().negate(), 0, 60).intersectObject(mesh).length === 0);
  }).filter(Boolean).length;
}

describe('the hull of a finished module', () => {
  it('has plates from end to end on all eight sides', () => {
    for (const [wide, long] of SHAPES) {
      for (const run of [[-long, long], [-long, long - 2.5]] as const) {
        const b = barrelOf(wide, long, run);
        const plates = hullCells(b).map((c) => c.plate);
        const size = new THREE.Vector3();
        const area = plates.reduce((sum, p) => {
          size.setFromMatrixScale(p.place);
          return sum + (size.x + 0.03) * (size.z + 0.03);
        }, 0);
        const round = b.outline.reduce((sum, p, i) => sum + Math.hypot(b.outline[(i + 1) % 8].a - p.a, b.outline[(i + 1) % 8].y - p.y), 0);
        expect(area).toBeCloseTo(round * (run[1] - run[0]), 3);
        for (const p of plates) {
          size.setFromMatrixScale(p.place);
          expect(at(p).z - size.x / 2).toBeGreaterThanOrEqual(run[0]);
          expect(at(p).z + size.x / 2).toBeLessThanOrEqual(run[1]);
        }
      }
    }
  });

  it('is shut all round, whatever is at its ends', () => {
    const cases: FinishedHull[] = [
      ...SHAPES.map(([wide, long]) => hull(wide, long)),
      hull(6, 6, { doors: [{ wall: 'y+', lateral: 0 }, { wall: 'x-', lateral: 2 }] }),
      hull(9, 9, { doors: [{ wall: 'y-', lateral: -4 }] }),
      hull(6, 12, { taken: [box(-1.5, 12, 1.5, 14), box(-1.5, -14, 1.5, -12)] }),
    ];
    expect(cases.map(openings)).toEqual(cases.map(() => 0));
  }, 30_000); // about 2 s alone, more than the usual 5 s beside the rest of the suite

  it('shows nothing of the room through the seams between its plates', () => {
    for (const [wide, long] of SHAPES) {
      const b = barrelOf(wide, long);
      const plates = hullCells(b).map((c) => c.plate);
      const seen = (pieces: Piece[]) => {
        const mesh = new THREE.Mesh(mergedPieces(pieces).steel, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        return plates.flatMap((p) => {
          const size = new THREE.Vector3().setFromMatrixScale(p.place);
          return [[-1, 0], [1, 0], [0, -1], [0, 1]].flatMap(([u, w]) => {
            // The middle of the seam at one of its edges, looked into straight.
            const seam = new THREE.Vector3(u * (0.5 + 0.015 / size.x), 0.5, w * (0.5 + 0.015 / size.z)).applyMatrix4(p.place);
            if (Math.abs(seam.z) > long - 0.02) return [];
            const eye = seam.clone().add(p.from);
            return new THREE.Raycaster(eye, p.from.clone().negate(), 0, 1 + 5 * PLATE).intersectObject(mesh).length > 0 ? [] : [seam];
          });
        }).length;
      };
      expect(seen(plates)).toBeGreaterThan(0);
      expect(seen([...plates, ...lining(b)])).toBe(0);
    }
  });

  it('has a docking ring at each end, round the door that is there, no larger than the end', () => {
    for (const [wide, long] of SHAPES) {
      const pieces = finishedPieces(hull(wide, long, { doors: [{ wall: 'y+', lateral: 1 }] }));
      const rings = pieces.filter((p) => p.shape === 'ring');
      expect(rings.map((p) => Math.sign(at(p).z)).sort()).toEqual([-1, 1]);
      for (const ring of rings) {
        const r = RING_OUTER * new THREE.Vector3().setFromMatrixScale(ring.place).x;
        expect(Math.abs(at(ring).x) + r).toBeLessThan(wide);
        expect(at(ring).x).toBeCloseTo(at(ring).z > 0 && wide > 3.8 ? 1 : 0);
      }
      // A tube comes in at one end; the other has its bellows.
      expect(pieces.filter((p) => p.shape === 'bellows').map((p) => Math.sign(at(p).z))).toEqual([-1]);
    }
    // A cupola closes its end itself.
    const domed = finishedPieces(hull(6, 6, { barrel: barrelOf(6, 6, [-6, 3.5]), ends: [-1], doors: [{ wall: 'y+', lateral: 0 }] }));
    expect(domed.filter((p) => ['ring', 'cap', 'port', 'bellows'].includes(p.shape) && at(p).z > 0)).toEqual([]);
  });

  it('keeps clear of tubes, windows and what stands on the hull', () => {
    const doors: HullDoor[] = [{ wall: 'x+', lateral: 0 }, { wall: 'x-', lateral: -3 }, { wall: 'y+', lateral: 0 }];
    const skylight = sheet('window', new THREE.Vector3(0, 7.55, 0.5), new THREE.Vector3(0, 1, 0), [3, 0.16, 2.4]);
    const engine = box(-1.5, -8, 1.5, -6);
    for (const [wide, long] of SHAPES) {
      const hung = (h: FinishedHull) => finishedPieces(h).filter((p) => !['plate', 'cap', 'ring', 'port', 'window'].includes(p.shape));
      const plain = hung(hull(wide, long));
      const left = hung(hull(wide, long, { doors, windows: [skylight], taken: [engine] }));
      expect(left.length).toBeLessThan(plain.length);
      for (const p of left) {
        expect(boundsOf(p).intersectsBox(boundsOf(skylight))).toBe(false);
        expect(boundsOf(p).intersectsBox(engine)).toBe(false);
        // A tube is three metres wide and three high.
        expect(boundsOf(p).intersectsBox(box(wide, -1.5, wide + 2, 1.5).translate(new THREE.Vector3(0, -0.4, 0)))).toBe(false);
        expect(boundsOf(p).intersectsBox(box(-wide - 2, -4.5, -wide, -1.5).translate(new THREE.Vector3(0, -0.4, 0)))).toBe(false);
      }
    }
  });
});
