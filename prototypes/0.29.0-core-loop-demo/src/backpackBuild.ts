/**
 * 🎒 The backpack on a fox's back (backpack.ts): a sack of teal canvas, higher the fuller it
 * is, with lumps of what is in it at its top. The rig wears it (voxelCharacter.ts wearPack).
 *
 * Built in the frame of the torso: the fox looks along +z, and stands 1.03 m under the origin.
 * Pinned by backpackBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LUMPS, type PackLook } from './backpack';
import { oreInfo } from './ore';

const CANVAS = 0x2f8f9d;
const LEATHER = 0x8a5230;
const ROPE = 0xf0dcb0;

/** Where the sack is, m, and how high it is with next to nothing in it, and full. */
const [FOOT_Y, BACK_Z] = [-0.2, -0.46];
const HIGH = [0.36, 0.5] as const;
/** Half its width from its foot to its top, which are at 0 and 1, and a lid a little below
 *  that; it is so much less deep. */
const SHAPE = [[0, 0], [0.22, 0], [0.28, 0.05], [0.31, 0.25], [0.31, 0.6], [0.28, 0.93], [0.25, 1], [0, 0.95]] as const;
const DEPTH = 0.46;

/** Where the lumps lie at its top. */
const TOP = [
  [0.02, 0.03, -0.03], [-0.15, 0.02, 0.02], [0.17, 0.02, 0.02], [-0.07, 0.03, -0.07], [0.12, 0.03, -0.06], [-0.2, 0.01, -0.05], [0.06, 0.09, 0], [-0.07, 0.09, -0.01],
] as const;

/** One strap: over the shoulder and back under the arm, close to the fox's body all the way. */
const STRAP = [
  [0.17, 0.16, -0.42], [0.21, 0.18, -0.26], [0.24, 0.28, -0.17], [0.26, 0.34, -0.03], [0.27, 0.31, 0.13], [0.26, 0.23, 0.23], [0.3, 0.1, 0.29],
  [0.36, -0.02, 0.27], [0.43, -0.11, 0.17], [0.46, -0.14, 0], [0.42, -0.14, -0.15], [0.33, -0.14, -0.25], [0.24, -0.12, -0.44],
] as const;

/** Lumps of ore that look out of the top of a sack, none of them shown yet. `deep`: how much
 *  deeper it is than a backpack. */
export function lumpsAtTop(material: THREE.Material, deep = 1): THREE.InstancedMesh {
  const lumps = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.085, 0), material, LUMPS);
  for (const [i, [x, y, z]] of TOP.entries()) {
    lumps.setMatrixAt(i, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(i * 1.7, i * 2.4, 0)).setPosition(x, y, z * deep));
    lumps.setColorAt(i, new THREE.Color());
  }
  // As far as all of them go: that is worked out once, however few there are then.
  lumps.computeBoundingSphere();
  lumps.count = 0;
  return lumps;
}

export function showLumps(lumps: THREE.InstancedMesh, look: PackLook): void {
  lumps.count = look.length;
  for (const [i, kind] of look.entries()) lumps.setColorAt(i, new THREE.Color(oreInfo(kind).color));
  lumps.instanceColor!.needsUpdate = true;
}

export class Backpack {
  readonly group = new THREE.Group();
  private readonly sack = new THREE.Group();
  private readonly top = new THREE.Group();
  private readonly lumps: THREE.InstancedMesh;

  /** Both as the fox itself is drawn: `toon` in a colour, `edge` its outlines. */
  constructor(toon: (color: number) => THREE.Material, private readonly edge: THREE.Material) {
    const canvas = new THREE.LatheGeometry(SHAPE.map(([r, y]) => new THREE.Vector2(r, y)), 28).scale(1, 1, DEPTH);
    const outline = new THREE.Mesh(canvas, edge);
    outline.scale.set(1.03, 1, 1.06);
    outline.renderOrder = -1;
    this.sack.add(new THREE.Mesh(canvas, toon(CANVAS)), outline);
    this.sack.position.set(0, FOOT_Y, BACK_Z);

    this.lumps = lumpsAtTop(toon(0xffffff));
    this.top.add(new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.035, 8, 28).rotateX(Math.PI / 2).scale(1, 1, 0.52), toon(ROPE)), this.lumps);

    const strap = (side: 1 | -1): THREE.BufferGeometry => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(STRAP.map(([x, y, z]) => new THREE.Vector3(side * x, y, z))), 48, 0.035, 8);
    this.group.add(this.sack, this.top, new THREE.Mesh(mergeGeometries([strap(1), strap(-1)]), toon(LEATHER)));
  }

  show(look: PackLook): void {
    const high = THREE.MathUtils.lerp(...HIGH, look.length / LUMPS);
    this.sack.scale.y = high;
    this.top.position.set(0, FOOT_Y + high, BACK_Z);
    showLumps(this.lumps, look);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.lumps.dispose();
    this.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      part.geometry.dispose();
      if (part.material !== this.edge) part.material.dispose();
    });
  }
}
