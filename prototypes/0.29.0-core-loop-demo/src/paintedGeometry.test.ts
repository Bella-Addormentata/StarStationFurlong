/**
 * 🧱 Painted geometry, cut (paintedGeometry.ts). What the shapes look like is
 * moduleBuildView.test.ts's and platedHull.test.ts's.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { allOver, box, cutOff } from './paintedGeometry';

/** The area of a geometry, a triangle at a time. */
function areaOf(g: THREE.BufferGeometry): number {
  const at = g.getAttribute('position');
  let all = 0;
  for (let i = 0; i < at.count; i += 3) {
    all += new THREE.Triangle(...([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(at, i + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])).getArea();
  }
  return all;
}
const crate = () => box([2, 4, 6], [0, 0, 0], allOver('steel'));
const plane = (x: number, y: number, z: number, constant: number) => new THREE.Plane(new THREE.Vector3(x, y, z).normalize(), constant);

describe('a geometry that is cut', () => {
  it('has all that is on the side the plane looks to, and nothing of the other', () => {
    // Off the top, a metre above the middle: that end is open now.
    const low = cutOff(crate(), plane(0, -1, 0, 1));
    low.computeBoundingBox();
    expect(low.boundingBox!.min.toArray()).toEqual([-1, -2, -3]);
    expect(low.boundingBox!.max.toArray()).toEqual([1, 1, 3]);
    expect(areaOf(low)).toBeCloseTo(2 * 6 + 3 * 2 * (2 + 6), 4);
    // The two parts are the whole, however it is cut.
    const way = plane(1, 2, -1, 0.3);
    const parts = [cutOff(crate(), way), cutOff(crate(), way.clone().negate())];
    expect(parts.map(areaOf).reduce((a, b) => a + b)).toBeCloseTo(areaOf(crate()), 4);
    for (const [i, part] of parts.entries()) {
      const at = part.getAttribute('position');
      for (let k = 0; k < at.count; k++) expect(way.distanceToPoint(new THREE.Vector3().fromBufferAttribute(at, k)) * (i ? -1 : 1)).toBeGreaterThan(-1e-6);
    }
  });

  it('is the same where nothing is cut off, and empty where everything is', () => {
    const [was, whole, none] = [crate(), cutOff(crate(), plane(0, 1, 0, 9)), cutOff(crate(), plane(0, 1, 0, -9))];
    for (const name of ['position', 'normal', 'uv']) expect([...whole.getAttribute(name).array]).toEqual([...was.getAttribute(name).array]);
    expect(none.getAttribute('position').count).toBe(0);
  });

  it('keeps its picture where it was, and faces the same way', () => {
    const was = new THREE.BufferGeometry();
    was.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 4, 0, 0, 0, 4, 0], 3));
    was.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    was.computeVertexNormals();
    let let_go = 0;
    was.addEventListener('dispose', () => { let_go++; });
    const cut = cutOff(was, plane(-1, 0, 0, 1));
    const [at, uv, normal] = ['position', 'uv', 'normal'].map((name) => cut.getAttribute(name));
    expect(at.count).toBe(6);
    for (let i = 0; i < at.count; i++) {
      expect([uv.getX(i), uv.getY(i)]).toEqual([at.getX(i) / 4, at.getY(i) / 4]);
      expect([normal.getX(i), normal.getY(i), normal.getZ(i)]).toEqual([0, 0, 1]);
    }
    const [a, b, c] = [0, 1, 2].map((i) => new THREE.Vector3().fromBufferAttribute(at, i));
    expect(b.sub(a).cross(c.sub(a)).z).toBeGreaterThan(0);
    expect(let_go).toBe(1);
  });
});
