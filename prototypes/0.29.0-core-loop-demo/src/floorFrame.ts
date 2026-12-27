/**
 * ✋ A frame on the floor: round something that can be picked up, or where a piece will stand
 * that is set down (armsUI.ts). 🏬 In a rack it is the edges of the whole bay, seen through
 * whatever is before them.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Box } from './furniture';

/** How wide its line is, m, and how far over the floor it lies. */
const LINE = 0.1;
const HIGH = 0.025;
/** The same in a rack. */
const EDGE = 0.045;

type Lines = readonly [line: THREE.BufferGeometry, within: THREE.BufferGeometry];

function onFloor(w: number, d: number): Lines {
  const rect = (by: number): THREE.Vector2[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector2(x * (w / 2 - by), z * (d / 2 - by)));
  const ring = new THREE.Shape(rect(0));
  ring.holes.push(new THREE.Path(rect(LINE)));
  const flat = (shape: THREE.Shape): THREE.BufferGeometry => new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  return [flat(ring), flat(new THREE.Shape(rect(LINE)))];
}

function inRack(w: number, d: number, tall: number): Lines {
  const ends = [-1, 1] as const;
  const edges = ends.flatMap((a) => ends.flatMap((b) => [
    new THREE.BoxGeometry(w, EDGE, EDGE).translate(0, (a * tall) / 2, (b * d) / 2),
    new THREE.BoxGeometry(EDGE, EDGE, d).translate((b * w) / 2, (a * tall) / 2, 0),
    new THREE.BoxGeometry(EDGE, tall, EDGE).translate((a * w) / 2, 0, (b * d) / 2),
  ]));
  return [mergeGeometries(edges), new THREE.BoxGeometry(w, tall, d)];
}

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

  /** Round this box, a little out from it. `bay`: how high the shelf is that it is on, in a
   *  rack, and how tall the frame is there. */
  show({ x0, x1, z0, z1 }: Box, color: number, bay?: { from: number; tall: number }): void {
    const more = bay === undefined ? 0.12 : -0.1;
    const [w, d] = [x1 - x0 + more, z1 - z0 + more];
    const size = `${w} ${d} ${bay?.tall}`;
    if (size !== this.size) {
      this.size = size;
      const [line, within] = bay === undefined ? onFloor(w, d) : inRack(w, d, bay.tall);
      for (const [mesh, geometry] of [[this.line, line], [this.within, within]] as const) {
        mesh.geometry.dispose();
        mesh.geometry = geometry;
        mesh.material.depthTest = bay === undefined;
        mesh.renderOrder = bay === undefined ? 0 : 5;
      }
    }
    for (const mesh of [this.line, this.within]) {
      mesh.position.set((x0 + x1) / 2, bay === undefined ? HIGH : bay.from + bay.tall / 2 + 0.02, (z0 + z1) / 2);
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
