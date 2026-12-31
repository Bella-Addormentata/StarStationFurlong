/**
 * 🎒 The backpack on a fox's back (backpack.ts): a sack of teal canvas, higher the fuller it
 * is, with lumps of what is in it at its top, 🧵 or spools of yarn, 🧶 rolls of fabric 📖 or books. The rig wears it (voxelCharacter.ts wearPack).
 *
 * Built in the frame of the torso: the fox looks along +z, and stands 1.03 m under the origin.
 * Pinned by backpackBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LUMPS, type PackLook } from './backpack';
import { lyingBook } from './bookBuild';
import { isBook, isPrint } from './bookKinds';
import { lyingSpool } from './coneBuild';
import { isMade, oreInfo } from './ore';
import { lyingRoll } from './rollBuild';
import { colorsOf } from './rolls';
import { isYarn, yarnLook } from './yarn';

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

/** 🧵 A spool of yarn or 🧶 a roll of fabric is no lump there, but a small one of those: so long and so thick, m, and each lies a
 *  little askew. */
const MADE = { long: 0.23, thick: 0.13 } as const;
const CARDBOARD = 0xc8ae7e;
const LEAVES = 0xf4efe2;

/** How to have the lumps of a sack be these. */
const shows = new WeakMap<THREE.InstancedMesh, (look: PackLook) => void>();
export const showLumps = (lumps: THREE.InstancedMesh, look: PackLook): void => shows.get(lumps)!(look);

/** Lumps of ore that look out of the top of a sack, none of them shown yet, with the spools and rolls among them as parts of it.
 *  `deep`: how much deeper it is than a backpack. */
export function lumpsAtTop(material: THREE.Material, deep = 1): THREE.InstancedMesh {
  const lumpAt = TOP.map(([x, y, z], i) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(i * 1.7, i * 2.4, 0)).setPosition(x, y, z * deep));
  const madeAt = TOP.map(([x, y, z], i) => new THREE.Matrix4().makeRotationY(((i * 5) % 7 - 3) * 0.13).setPosition(x, y - MADE.thick / 2, z * deep));
  const manyOf = (geometry: THREE.BufferGeometry, at: readonly THREE.Matrix4[]): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geometry, material, LUMPS);
    for (const [i, spot] of at.entries()) mesh.setMatrixAt(i, spot);
    mesh.setColorAt(0, new THREE.Color());
    // As far as all of them go: that is worked out once, however few there are then.
    mesh.computeBoundingSphere();
    mesh.count = 0;
    return mesh;
  };
  const lumps = manyOf(new THREE.IcosahedronGeometry(0.085, 0), lumpAt);
  const [spool, roll, book] = [lyingSpool(MADE.long, MADE.thick), lyingRoll(MADE.long, MADE.thick), lyingBook(MADE.long, MADE.thick * 0.8)];
  const [yarn, cloth, books] = [[spool.yarn, spool.core, spool.flecks], [roll.cloth, roll.core, roll.bands], [book.cover, book.leaves]].map((of) => of.map((part) => manyOf(part, madeAt)));
  for (const part of [...yarn, ...cloth, ...books]) part.userData.disposeInstances = () => part.dispose();
  lumps.add(...yarn, ...cloth, ...books);

  const all = [lumps, ...yarn, ...cloth, ...books];
  const tint = new THREE.Color();
  const put = (mesh: THREE.InstancedMesh, at: THREE.Matrix4, color: number): void => {
    mesh.setMatrixAt(mesh.count, at);
    mesh.setColorAt(mesh.count++, tint.set(color));
  };
  shows.set(lumps, (look) => {
    for (const mesh of all) mesh.count = 0;
    for (const [i, kind] of look.entries()) {
      if (!isMade(kind)) {
        put(lumps, lumpAt[i], oreInfo(kind).color);
        continue;
      }
      if (isPrint(kind)) {
        if (isBook(kind)) put(books[0], madeAt[i], oreInfo(kind).color);
        put(books[1], madeAt[i], LEAVES);
        continue;
      }
      const [main, core, bands] = isYarn(kind) ? yarn : cloth;
      const [color, band] = isYarn(kind) ? [yarnLook(kind).color, yarnLook(kind).fleck?.color] : colorsOf(kind);
      put(main, madeAt[i], color);
      put(core, madeAt[i], CARDBOARD);
      if (band !== undefined) put(bands, madeAt[i], band);
    }
    for (const mesh of all) mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
  });
  return lumps;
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
    this.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      if (part instanceof THREE.InstancedMesh) part.dispose();
      part.geometry.dispose();
      if (part.material !== this.edge) part.material.dispose();
    });
  }
}
