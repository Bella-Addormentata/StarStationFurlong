/**
 * 🪢 A rope, or a hose, as it hangs in space (ropeLine.ts): a tube through its points, drawn anew in each frame.
 */

import * as THREE from 'three';
import { RopeLine } from './ropeLine';
import type { V3 } from './spacewalk';

const SIDES = 6;

export class RopeLook {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly rope: RopeLine;
  constructor(from: V3, to: V3, private readonly as: { r: number; color: number }) {
    this.rope = new RopeLine(from, to);
    const many = this.rope.at.length / 3;
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(many * SIDES * 3), 3));
    const faces: number[] = [];
    for (let i = 0; i < many - 1; i++) {
      for (let s = 0; s < SIDES; s++) {
        const [a, b] = [i * SIDES + s, i * SIDES + ((s + 1) % SIDES)];
        faces.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
      }
    }
    geometry.setIndex(faces);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: as.color, roughness: 0.8, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }
  show(): void {
    const { at } = this.rope;
    const { r } = this.as;
    const many = at.length / 3;
    const [position, normal] = [this.mesh.geometry.attributes.position, this.mesh.geometry.attributes.normal] as THREE.BufferAttribute[];
    const [way, a, b] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < many; i++) {
      const [p, q] = [Math.max(0, i - 1) * 3, Math.min(many - 1, i + 1) * 3];
      way.set(at[q] - at[p], at[q + 1] - at[p + 1], at[q + 2] - at[p + 2]).normalize();
      a.set(0.31, 0.9, 0.17).cross(way).normalize();
      b.crossVectors(way, a);
      for (let s = 0; s < SIDES; s++) {
        const angle = (s / SIDES) * 2 * Math.PI;
        const [c, d] = [Math.cos(angle), Math.sin(angle)];
        const [nx, ny, nz] = [a.x * c + b.x * d, a.y * c + b.y * d, a.z * c + b.z * d];
        position.setXYZ(i * SIDES + s, at[i * 3] + nx * r, at[i * 3 + 1] + ny * r, at[i * 3 + 2] + nz * r);
        normal.setXYZ(i * SIDES + s, nx, ny, nz);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
