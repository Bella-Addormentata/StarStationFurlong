/**
 * 🧰 What the parts of a space suit are drawn of (suitBuild.ts): shapes in their own colors that become one mesh, a line around all of
 * them, and what shines by itself. Drawn as the fox itself is (voxelCharacter.ts), with its shades and outlines.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Cloth } from './garmentShape';

/** The line around it is so wide, m. */
const LINE = 0.0075;
export type At = readonly [x: number, y: number, z: number];

export function fromCloth({ at, on, faces }: Cloth): THREE.BufferGeometry {
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  made.setAttribute('uv', new THREE.Float32BufferAttribute(on, 2));
  made.setIndex(faces);
  made.computeVertexNormals();
  return made;
}
/** The same a little bigger all around, along its normals. */
export function around(made: THREE.BufferGeometry, line = LINE): THREE.BufferGeometry {
  const wide = made.clone();
  const [at, out] = [wide.attributes.position, wide.attributes.normal];
  for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i) + out.getX(i) * line, at.getY(i) + out.getY(i) * line, at.getZ(i) + out.getZ(i) * line);
  return wide;
}
/** …and one of a box or the like, that has edges: from its middle. */
function bigger(made: THREE.BufferGeometry, line: number): THREE.BufferGeometry {
  const wide = made.clone();
  wide.computeBoundingBox();
  const [mid, size] = [wide.boundingBox!.getCenter(new THREE.Vector3()), wide.boundingBox!.getSize(new THREE.Vector3())];
  const by = (n: number): number => 1 + (2 * line) / Math.max(0.01, n);
  return wide.translate(-mid.x, -mid.y, -mid.z).scale(by(size.x), by(size.y), by(size.z)).translate(mid.x, mid.y, mid.z);
}

const RUST = new THREE.Color(0x96623c);
/** How rusty a spot is, 0 to 1. */
function rustAt(x: number, y: number, z: number): number {
  const n = Math.sin(x * 23 + 1.3 * Math.sin(y * 17)) + Math.sin(y * 19 + 1.7 * Math.sin(z * 21 + 1)) + Math.sin(z * 25 + 1.1 * Math.sin(x * 15 + 2));
  return Math.min(1, Math.max(0, (n - 1.35) / 0.9));
}

export class Kit {
  private readonly solid: THREE.BufferGeometry[] = [];
  private readonly lines: THREE.BufferGeometry[] = [];
  private readonly lights: THREE.BufferGeometry[] = [];
  /** `outlined`: with the line that is around a fox and what it wears. */
  constructor(private readonly outlined = true) {}

  private put(into: THREE.BufferGeometry[], geometry: THREE.BufferGeometry, color: number | null, rust = 0): void {
    const { position, normal } = geometry.attributes;
    const made = new THREE.BufferGeometry();
    made.setAttribute('position', position);
    made.setAttribute('normal', normal);
    made.setIndex(geometry.index ?? [...Array(position.count).keys()]);
    if (color !== null) {
      const [tint, one] = [new THREE.Color(color), new THREE.Color()];
      const all = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i++) one.copy(tint).lerp(RUST, rust * rustAt(position.getX(i), position.getY(i), position.getZ(i))).toArray(all, i * 3);
      made.setAttribute('color', new THREE.BufferAttribute(all, 3));
    }
    into.push(made);
  }

  /** A shape in this color, at `at` and turned. */
  add(geometry: THREE.BufferGeometry, color: number, at: At = [0, 0, 0], turn?: THREE.Euler | THREE.Quaternion, { rust = 0, line = LINE, round = false }: { rust?: number; line?: number; round?: boolean } = {}): this {
    const place = new THREE.Matrix4().makeRotationFromQuaternion(turn instanceof THREE.Euler ? new THREE.Quaternion().setFromEuler(turn) : turn ?? new THREE.Quaternion()).setPosition(...at);
    if (this.outlined && line > 0) this.put(this.lines, (round ? around(geometry, line) : bigger(geometry, line)).applyMatrix4(place), null);
    this.put(this.solid, geometry.applyMatrix4(place), color, rust);
    return this;
  }
  box(w: number, h: number, d: number, color: number, at: At, turn?: THREE.Euler | THREE.Quaternion, rust = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, at, turn, { rust });
  }
  /** A round one along y. */
  rod(r: number, long: number, color: number, at: At, turn?: THREE.Euler | THREE.Quaternion, { top = r, sides = 18, rust = 0, line = LINE }: { top?: number; sides?: number; rust?: number; line?: number } = {}): this {
    return this.add(new THREE.CylinderGeometry(top, r, long, sides), color, at, turn, { rust, line });
  }
  /** A beam from one point to another. */
  beam(from: At, to: At, wide: number, color: number, rust = 0): this {
    const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
    const long = a.distanceTo(b);
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return this.add(new THREE.BoxGeometry(wide, long + wide * 0.6, wide, 1, rust > 0 ? Math.max(1, Math.round(long / 0.12)) : 1, 1), color, a.add(b).multiplyScalar(0.5).toArray(), turn, { rust });
  }
  /** A pipe or a hose through these points; one with `ribs` is corrugated. */
  pipe(points: readonly At[], r: number, color: number, ribs = 0): this {
    const line = new THREE.CatmullRomCurve3(points.map((at) => new THREE.Vector3(...at)));
    const long = line.getLength();
    const tube = new THREE.TubeGeometry(line, Math.max(6, Math.round(ribs > 0 ? ribs * 4 : long / 0.05)), r, ribs > 0 ? 8 : 6);
    if (ribs > 0) {
      // (Every fourth ring of it is a groove.)
      const { position } = tube.attributes;
      const [mid, at] = [new THREE.Vector3(), new THREE.Vector3()];
      for (let i = 0; i < position.count; i++) {
        const ring = Math.floor(i / 9);
        if (ring % 4 !== 0 && ring % 4 !== 1) continue;
        line.getPointAt(Math.min(1, ring / (ribs * 4)), mid);
        at.fromBufferAttribute(position, i).sub(mid).multiplyScalar(ring % 4 === 0 ? 0.76 : 0.88).add(mid);
        position.setXYZ(i, at.x, at.y, at.z);
      }
      tube.computeVertexNormals();
    }
    return this.add(tube, color, [0, 0, 0], undefined, { round: true });
  }
  /** What lies on a surface (suitShape.ts slab), or the like. */
  cloth(cloth: Cloth, color: number, rust = 0, line = LINE): this {
    return this.add(fromCloth(cloth), color, [0, 0, 0], undefined, { round: true, rust, line });
  }
  /** What shines. */
  light(geometry: THREE.BufferGeometry, color: number, at: At = [0, 0, 0], turn?: THREE.Euler | THREE.Quaternion): this {
    this.put(this.lights, geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(turn instanceof THREE.Euler ? turn : new THREE.Euler().setFromQuaternion(turn ?? new THREE.Quaternion())).setPosition(...at)), color);
    return this;
  }

  /** All of it, as at most three meshes. */
  meshes(skin: THREE.Material, edge: THREE.Material, glow: THREE.Material): THREE.Mesh[] {
    const mesh = (of: THREE.BufferGeometry[], look: THREE.Material): THREE.Mesh[] => (of.length === 0 ? [] : [new THREE.Mesh(mergeGeometries(of), look)]);
    const lines = mesh(this.lines, edge);
    for (const line of lines) line.renderOrder = -1;
    return [...mesh(this.solid, skin), ...lines, ...mesh(this.lights, glow)];
  }
}
