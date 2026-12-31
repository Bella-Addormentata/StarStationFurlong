/**
 * 🔥 What there is to see where a part is welded onto a module, out in space (fitOutside.ts): the spots, each a ring that fills up as it is worked
 * on, and the arc and its sparks.
 */

import * as THREE from 'three';
import { haloPicture } from './moduleBuildPaint';

const [WAITS, DONE] = [0xffb454, 0x39f0a8];
const SIDES = 40;
const SPARKS = 26;

/** One spot. It looks at whoever looks at it, and is seen through whatever is before it. */
class Spot {
  readonly group = new THREE.Group();
  private readonly fill: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  constructor(at: THREE.Vector3) {
    const ring = (inner: number, outer: number, opacity: number) => {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, SIDES, 1, Math.PI / 2, -2 * Math.PI),
        new THREE.MeshBasicMaterial({ color: WAITS, transparent: true, opacity, side: THREE.DoubleSide, depthTest: false, depthWrite: false, fog: false }),
      );
      mesh.renderOrder = 9;
      this.group.add(mesh);
      return mesh;
    };
    this.ring = ring(0.1, 0.17, 0.35);
    this.fill = ring(0.1, 0.17, 1);
    this.group.position.copy(at);
  }
  show(done: number, next: boolean, eye: THREE.Camera, beat: number): void {
    this.group.quaternion.copy(eye.quaternion);
    this.group.scale.setScalar(next ? 1 + 0.18 * beat : 0.8);
    this.fill.geometry.setDrawRange(0, 6 * Math.round(SIDES * done));
    for (const { material } of [this.ring, this.fill]) material.color.setHex(done >= 1 ? DONE : WAITS);
  }
  dispose(): void {
    this.group.removeFromParent();
    for (const { geometry, material } of [this.ring, this.fill]) {
      geometry.dispose();
      material.dispose();
    }
  }
}

/** The arc where somebody welds, and its sparks. */
export class Arc {
  readonly group = new THREE.Group();
  private readonly sparks: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly halo: THREE.Sprite;
  private next = 0;
  constructor() {
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3));
    this.sparks = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xa8ddff, map: haloPicture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = this.halo.renderOrder = 10;
    this.group.add(this.sparks, this.halo);
    this.group.visible = false;
  }
  /** It burns there, or not at all. `toward`: they fly off that way for the most part. */
  burn(dt: number, at: THREE.Vector3 | null, toward?: THREE.Vector3): void {
    this.group.visible = at !== null;
    this.next -= dt;
    if (!at || this.next > 0) return;
    this.next = 0.04;
    this.halo.position.copy(at);
    this.halo.scale.setScalar(0.5 + Math.random() * 0.5);
    const position = this.sparks.geometry.getAttribute('position');
    const way = new THREE.Vector3();
    for (let i = 0; i < SPARKS; i++) {
      way.randomDirection();
      if (toward) way.addScaledVector(toward, 0.9).normalize();
      const [near, far] = [0.05 + Math.random() * 0.3, 0.1 + Math.random() * 0.25];
      position.setXYZ(2 * i, at.x + way.x * near, at.y + way.y * near, at.z + way.z * near);
      position.setXYZ(2 * i + 1, at.x + way.x * (near + far), at.y + way.y * (near + far), at.z + way.z * (near + far));
    }
    position.needsUpdate = true;
  }
  dispose(): void {
    this.group.removeFromParent();
    this.sparks.geometry.dispose();
    this.sparks.material.dispose();
    this.halo.material.dispose();
  }
}

/** All spots of a part, and the arc at the one that is worked on. */
export class WeldLook {
  readonly group = new THREE.Group();
  private readonly spots: Spot[];
  private readonly arc = new Arc();
  private clock = 0;
  constructor(private readonly at: readonly THREE.Vector3[]) {
    this.spots = at.map((one) => new Spot(one));
    this.group.add(...this.spots.map(({ group }) => group), this.arc.group);
  }
  tick(dt: number, done: readonly number[], next: number, eye: THREE.Camera, burns: number | null, toward: THREE.Vector3): void {
    this.clock += dt;
    const beat = 0.5 + 0.5 * Math.sin(this.clock * 6);
    this.spots.forEach((spot, i) => spot.show(done[i] ?? 0, i === next, eye, beat));
    this.arc.burn(dt, burns === null ? null : this.at[burns] ?? null, toward);
  }
  dispose(): void {
    for (const spot of this.spots) spot.dispose();
    this.arc.dispose();
    this.group.removeFromParent();
  }
}
