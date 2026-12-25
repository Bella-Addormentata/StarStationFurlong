/**
 * ✋ A frame on the floor: round something that can be picked up, or where a piece will stand
 * that is set down (armsUI.ts).
 */

import * as THREE from 'three';
import type { Box } from './furniture';

/** How wide its line is, m, and how far over the floor it lies. */
const LINE = 0.1;
const HIGH = 0.025;

export class FloorFrame {
  private readonly line: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly within: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private size = '';

  constructor(private readonly scene: THREE.Object3D) {
    const flat = (opacity: number) => new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false }));
    [this.line, this.within] = [flat(0.95), flat(0.28)];
    for (const mesh of [this.line, this.within]) {
      // A click goes to the floor under it.
      mesh.raycast = () => {};
      scene.add(mesh);
    }
  }

  /** Round this box, a little out from it. */
  show({ x0, x1, z0, z1 }: Box, color: number): void {
    const [w, d] = [x1 - x0 + 0.12, z1 - z0 + 0.12];
    if (`${w} ${d}` !== this.size) {
      this.size = `${w} ${d}`;
      const rect = (by: number): THREE.Vector2[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector2(x * (w / 2 - by), z * (d / 2 - by)));
      const ring = new THREE.Shape(rect(0));
      ring.holes.push(new THREE.Path(rect(LINE)));
      for (const [mesh, shape] of [[this.line, ring], [this.within, new THREE.Shape(rect(LINE))]] as const) {
        mesh.geometry.dispose();
        mesh.geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
      }
    }
    for (const mesh of [this.line, this.within]) {
      mesh.position.set((x0 + x1) / 2, HIGH, (z0 + z1) / 2);
      mesh.material.color.set(color);
      mesh.visible = true;
    }
  }

  hide(): void {
    this.line.visible = this.within.visible = false;
  }

  remove(): void {
    for (const mesh of [this.line, this.within]) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
