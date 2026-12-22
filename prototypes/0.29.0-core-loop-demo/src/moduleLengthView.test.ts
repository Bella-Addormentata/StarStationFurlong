/**
 * ↔️ A module getting longer or shorter, as drawn: where the end cap is at each
 * point of the work, what goes with it, and that the pieces come out as the
 * module it is to be.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DoorWall } from './doorLayoutDoc';
import type { RoomDims } from './floorPlanDoc';
import { STEP_WORDS } from './moduleBuild';
import { SEAM_WORK } from './moduleBuildParts';
import { CAP_CLEAR, LENGTH_STEPS, LengthView, capOut } from './moduleLengthView';
import { metresLonger } from './moduleSize';
import { buildPlatedHull, type PlatedModule } from './platedHull';

interface Case { dims: RoomDims; end: DoorWall; to: RoomDims }
/** Each end, on a module that lies along x and one along z. */
const LONGER: Case[] = [
  { dims: { cols: 2, rows: 2 }, end: 'y+', to: { cols: 2, rows: 3 } }, { dims: { cols: 2, rows: 3 }, end: 'y-', to: { cols: 2, rows: 5 } },
  { dims: { cols: 3, rows: 1 }, end: 'x+', to: { cols: 4, rows: 1 } }, { dims: { cols: 3, rows: 2 }, end: 'x-', to: { cols: 4, rows: 2 } },
];
const SHORTER: Case[] = LONGER.map(({ dims, end, to }) => ({ dims: to, end, to: dims }));
const OUT: Record<DoorWall, THREE.Vector3> = {
  'x+': new THREE.Vector3(1, 0, 0), 'x-': new THREE.Vector3(-1, 0, 0), 'y+': new THREE.Vector3(0, 0, 1), 'y-': new THREE.Vector3(0, 0, -1),
};
const halfOf = ({ cols, rows }: RoomDims) => ({ halfX: cols * 3, halfZ: rows * 3 });
const module = (dims: RoomDims, over: Partial<PlatedModule> = {}): PlatedModule => ({ ...halfOf(dims), cupolas: [], doors: [], ...over });

/** What hangs on the end cap, a hand's breadth off it. */
const lamp = ({ dims, end }: Case) => {
  const { halfX, halfZ } = halfOf(dims);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshBasicMaterial());
  mesh.position.copy(OUT[end]).multiplyScalar((end[0] === 'x' ? halfX : halfZ) + 0.1);
  return mesh;
};

function drawn(job: Case, steps: number, inside = false, over: Partial<PlatedModule> = {}) {
  const hung = lamp(job);
  const from = hung.position.clone();
  const view = new LengthView(job, module(job.dims, over), [hung]);
  view.update(0.1, steps, 2, false, inside);
  view.group.updateMatrixWorld(true);
  const [rings, cap] = view.group.children;
  /** How far the lamp has gone out from where it hung. */
  const out = hung.getWorldPosition(new THREE.Vector3()).sub(from).dot(OUT[job.end]);
  return { view, rings, cap, out };
}

describe('the end cap', () => {
  it('is cut loose, swings out past where the rings go, and comes back to their end', () => {
    expect(STEP_WORDS.longer).toHaveLength(LENGTH_STEPS);
    expect(STEP_WORDS.shorter).toHaveLength(LENGTH_STEPS);
    for (const at of [0, SEAM_WORK]) expect(capOut(at, 6)).toBe(0);
    for (const at of [1, 2.5, 5]) expect(capOut(at, 6)).toBe(6 + CAP_CLEAR);
    for (const at of [6 - SEAM_WORK, 6]) expect(capOut(at, 6)).toBeCloseTo(6);
    const on = Array.from({ length: 61 }, (_, i) => capOut(i / 10, 12));
    expect(on.slice(0, 11)).toEqual([...on.slice(0, 11)].sort((a, b) => a - b));
    expect(on.slice(50)).toEqual([...on.slice(50)].sort((a, b) => b - a));
  });

  it('goes out from its own end, with what hangs on it', () => {
    for (const job of [...LONGER, ...SHORTER]) {
      const more = metresLonger(job.dims, job.to);
      expect(drawn(job, 0).out).toBeCloseTo(0);
      expect(drawn(job, 3).out).toBeCloseTo(Math.max(0, more) + CAP_CLEAR);
      expect(drawn(job, LENGTH_STEPS).out).toBeCloseTo(more);
    }
  });

  it('leaves the module as it will be, once it is back on', () => {
    for (const job of [...LONGER, ...SHORTER]) {
      const { view } = drawn(job, LENGTH_STEPS);
      const less = Math.max(0, -metresLonger(job.dims, job.to));
      const rest = buildPlatedHull(module(job.dims, { off: { end: job.end, cap: false, less } }));
      rest.group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(rest.group);
      // The pieces that are up, plates to beams, and the cap.
      view.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return;
        if (!(o instanceof THREE.InstancedMesh)) { box.expandByObject(o); return; }
        o.geometry.computeBoundingBox();
        const m = new THREE.Matrix4();
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          if (Math.abs(m.determinant()) > 1e-9) box.union(o.geometry.boundingBox!.clone().applyMatrix4(m.premultiply(o.matrixWorld)));
        }
      });
      const whole = new THREE.Box3().setFromObject(buildPlatedHull(module(job.to)).group);
      const size = box.getSize(new THREE.Vector3());
      const want = whole.getSize(new THREE.Vector3());
      expect(size.dot(OUT[job.end].clone().set(Math.abs(OUT[job.end].x), 0, Math.abs(OUT[job.end].z)))).toBeCloseTo(job.end[0] === 'x' ? want.x : want.z, 1);
    }
  });
});

describe('the work, as seen', () => {
  it('has an arm at the seam with no piece to show for it', () => {
    const { rings } = drawn(LONGER[0], 0.3);
    expect(rings.children.filter((c) => c.type === 'Group' && c.visible)).toHaveLength(2);
    const m = new THREE.Matrix4();
    const up = rings.children.filter((c): c is THREE.InstancedMesh => c instanceof THREE.InstancedMesh)
      .flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => { mesh.getMatrixAt(i, m); return m.determinant(); }));
    expect(up.every((d) => Math.abs(d) < 1e-9)).toBe(true);
  });

  it('leaves the room whole from inside, with a line where a shorter one will end', () => {
    for (const job of SHORTER) {
      const less = -metresLonger(job.dims, job.to);
      for (const [steps, cap] of [[0, true], [3, true], [LENGTH_STEPS, false]] as const) {
        const { view, rings } = drawn(job, steps, true);
        expect(rings.visible).toBe(false);
        expect(view.group.children[1].visible).toBe(cap);
        const half = job.end[0] === 'x' ? job.dims.cols * 3 : job.dims.rows * 3;
        expect(view.mark!.position.dot(OUT[job.end])).toBeCloseTo(half - less);
        // As wide as the floor.
        view.mark!.updateMatrixWorld(true);
        const size = new THREE.Box3().setFromObject(view.mark!).getSize(new THREE.Vector3());
        expect(job.end[0] === 'x' ? size.z : size.x).toBeCloseTo(6 * Math.min(job.dims.cols, job.dims.rows));
      }
      const outside = drawn(job, LENGTH_STEPS - 1);
      expect([outside.rings.visible, outside.cap.visible]).toEqual([true, true]);
    }
    const longer = drawn(LONGER[0], 3, true);
    expect([longer.view.mark, longer.rings.visible, longer.cap.visible]).toEqual([null, true, true]);
  });

  it('takes up room only outside the end that is open', () => {
    for (const job of [...LONGER, ...SHORTER]) {
      const along = drawn(job, 0).view.footprint.map(({ x, z }) => new THREE.Vector3(x, 0, z).dot(OUT[job.end]));
      const half = job.end[0] === 'x' ? job.dims.cols * 3 : job.dims.rows * 3;
      expect(Math.min(...along)).toBe(half);
      expect(Math.max(...along)).toBe(half + Math.max(0, metresLonger(job.dims, job.to)) + CAP_CLEAR);
    }
  });

  it('is never in the way of the pointer, and leaves nothing behind', () => {
    for (const job of [LONGER[0], SHORTER[0]]) {
      const scene = new THREE.Group();
      const { view } = drawn(job, 3);
      scene.add(view.group);
      if (view.mark) scene.add(view.mark);
      scene.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(new THREE.Vector3(0.2, 30, 9), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObject(scene, true)).toEqual([]);
      const kept = new Set<THREE.BufferGeometry | THREE.Material>();
      scene.traverse((o) => {
        const { geometry, material } = o as THREE.Mesh;
        for (const made of [geometry, ...[material].flat()]) {
          // Plated hulls keep their shapes for the next one alike.
          if (!made || made.userData.sharedCache) continue;
          kept.add(made);
          (made as THREE.BufferGeometry).addEventListener('dispose', () => kept.delete(made));
        }
      });
      expect(kept.size).toBeGreaterThan(20);
      view.dispose();
      expect(scene.children).toEqual([]);
      expect(kept.size).toBe(0);
    }
  });
});
