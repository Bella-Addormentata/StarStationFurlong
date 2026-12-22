/**
 * 🏗️ The drawing of a module under construction: what stands at each point of
 * the work, the arms at it, and that nothing of it is left behind or in the
 * way of a click.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_ARMS, modulePieces } from './moduleBuildParts';
import { ModuleBuildView } from './moduleBuildView';

/** How many pieces stand (instances with a size, objects shown); the arms
 *  are apart. */
function standing(view: ModuleBuildView): number {
  const m = new THREE.Matrix4();
  let n = 0;
  for (const child of view.group.children) {
    if (child instanceof THREE.InstancedMesh) {
      for (let i = 0; i < child.count; i++) {
        child.getMatrixAt(i, m);
        if (Math.abs(m.determinant()) > 1e-9) n++;
      }
    } else if (child instanceof THREE.Mesh && child.visible) n++;
  }
  return n;
}

const armsAt = (view: ModuleBuildView) => view.group.children.filter((c) => c.type === 'Group' && c.visible).length;

describe('a module being built, as drawn', () => {
  it('shows each step whole before the next, and the truss only for the frame', () => {
    const pieces = modulePieces('y-', 0);
    const upTo = (step: number) => pieces.filter((p) => p.step <= step && !p.jig).length;
    const view = new ModuleBuildView('y-', 0);
    view.update(0.1, 0, 1, false);
    expect(standing(view)).toBe(0);
    view.update(0.1, 1, 1, false);
    expect(standing(view)).toBe(upTo(0) + 3); // still on its truss
    for (const step of [1, 2, 3]) {
      view.update(0.1, step + 1, 1, false);
      expect(standing(view)).toBe(upTo(step));
    }
  });

  it('has an arm for each robot at work, none once it is built', () => {
    const view = new ModuleBuildView('x-', 0);
    // Waiting for the first beams: nothing out there for an arm to stand on.
    view.update(0.1, 0, 3, false);
    expect(armsAt(view)).toBe(0);
    view.update(0.1, 1.5, 3, true);
    expect(armsAt(view)).toBe(3);
    view.update(0.1, 1.5, 9, true);
    expect(armsAt(view)).toBe(MAX_ARMS);
    // Out of materials: they wait where they are; called away: they are gone.
    view.update(0.1, 1.5, 9, false);
    expect(armsAt(view)).toBe(MAX_ARMS);
    view.update(0.1, 1.5, 0, false);
    expect(armsAt(view)).toBe(0);
    view.update(0.1, 4, 3, true);
    expect(armsAt(view)).toBe(0);
  });

  it('puts the arcs out when nothing is in hand', () => {
    const view = new ModuleBuildView('x-', 0);
    const arcs = () => {
      let lit = 0;
      view.group.traverse((o) => { if (o instanceof THREE.Sprite && o.visible) lit++; });
      return lit;
    };
    for (let i = 0; i < 60 && arcs() === 0; i++) view.update(0.05, 1.5, 3, true);
    expect(arcs()).toBeGreaterThan(0);
    // The step is finished at once (DEV menu), and the next has no materials.
    view.update(0.05, 2, 3, false);
    expect([armsAt(view), arcs()]).toEqual([3, 0]);
  });

  it('is never in the way of the pointer', () => {
    const view = new ModuleBuildView('y+', 0);
    view.update(0.1, 3.5, 4, true);
    view.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 30, 0), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(view.group, true)).toEqual([]);
  });

  it('leaves the scene with everything it made', () => {
    const scene = new THREE.Group();
    const view = new ModuleBuildView('y-', 0);
    scene.add(view.group);
    view.update(0.1, 2.5, 2, true);
    const kept = new Set<THREE.BufferGeometry | THREE.Material>();
    const keep = (made: THREE.BufferGeometry | THREE.Material | undefined) => {
      if (!made) return;
      kept.add(made);
      (made as THREE.BufferGeometry).addEventListener('dispose', () => kept.delete(made));
    };
    view.group.traverse((o) => {
      keep((o as THREE.Mesh).geometry);
      keep((o as THREE.Mesh).material as THREE.Material | undefined);
    });
    expect(kept.size).toBeGreaterThan(20);
    view.dispose();
    expect(scene.children).toEqual([]);
    expect(kept.size).toBe(0);
  });
});
