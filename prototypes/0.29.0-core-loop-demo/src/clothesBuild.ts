/**
 * 🧵 The clothes on a fox (garment.ts): a body and a collar on its torso, and a sleeve on each arm, that moves with it. The rig
 * wears them (voxelCharacter.ts wearClothes).
 *
 * Pinned by clothesBuild.test.ts.
 */

import * as THREE from 'three';
import type { Garment } from './garment';
import { SNUG, bodyCloth, collarCloth, isLong, sleeveCloth, strideOf, type Cloth } from './garmentShape';
import { knitCloth, type KnitCloth } from './knitCloth';

function geometry({ at, on, faces }: Cloth): THREE.BufferGeometry {
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  made.setAttribute('uv', new THREE.Float32BufferAttribute(on, 2));
  made.setIndex(faces);
  made.computeVertexNormals();
  return made;
}

/** Its outline is so far off it, m. */
const LINE = 0.011;
/** The same a little bigger all around: what of that is behind it is its outline (as OUTLINE_MAT draws it). */
function around(made: THREE.BufferGeometry): THREE.BufferGeometry {
  const wide = made.clone();
  const [at, out] = [wide.attributes.position, wide.attributes.normal];
  for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i) + out.getX(i) * LINE, at.getY(i) + out.getY(i) * LINE, at.getZ(i) + out.getZ(i) * LINE);
  return wide;
}

export class Clothes {
  /** What goes on the torso, and on the arms. */
  readonly body = new THREE.Group();
  readonly sleeves: readonly [left: THREE.Group, right: THREE.Group] = [new THREE.Group(), new THREE.Group()];
  /** A long skirt as the fox stands, and as it sits. */
  private readonly skirts: readonly [stands: THREE.Group, sits: THREE.Group] | null;
  /** 🦵 What the legs push at as the fox walks: where its points are as it stands, and how far off the fur. */
  private readonly swings: ReadonlyArray<{ at: THREE.BufferAttribute; rest: Float32Array; off: number }>;
  private strides = false;
  private readonly fabric: THREE.MeshToonMaterial;
  private readonly look: KnitCloth;
  /** Does its collar stand up? */
  readonly high: boolean;

  /** `shades`: how the fox itself is lit; `edge` its outlines. */
  constructor({ cut, knit, edges }: Garment, shades: THREE.Texture | null, private readonly edge: THREE.Material) {
    this.high = cut.shape.collar === 2;
    this.fabric = new THREE.MeshToonMaterial({ gradientMap: shades, side: THREE.DoubleSide });
    this.look = knitCloth(this.fabric, 0.08);
    this.look.show(knit);
    const [stands, sits] = [new THREE.Group(), new THREE.Group()];
    this.swings = this.put(stands, bodyCloth(cut, { knit, edges })).map((of, i) => {
      const at = of.attributes.position as THREE.BufferAttribute;
      return { at, rest: at.array.slice() as Float32Array, off: SNUG + i * LINE };
    });
    this.body.add(stands);
    this.skirts = isLong(cut.shape) ? [stands, sits] : null;
    if (this.skirts) {
      this.put(sits, bodyCloth(cut, { knit, edges }, true));
      sits.visible = false;
      this.body.add(sits);
    }
    if (cut.shape.collar > 0) this.put(this.body, collarCloth(cut));
    if (cut.shape.sleeve > 0) for (const i of [0, 1] as const) this.put(this.sleeves[i], sleeveCloth(cut, i === 0 ? -1 : 1, { knit, edges }));
  }

  private put(group: THREE.Group, cloth: Cloth): [cloth: THREE.BufferGeometry, line: THREE.BufferGeometry] {
    const made = geometry(cloth);
    const line = new THREE.Mesh(around(made), this.edge);
    line.renderOrder = -1;
    group.add(new THREE.Mesh(made, this.fabric), line);
    return [made, line.geometry];
  }

  /** Are they to be seen, and does the fox stand? */
  show(seen: boolean, stands: boolean): void {
    this.body.visible = seen;
    for (const sleeve of this.sleeves) sleeve.visible = seen;
    if (this.skirts) [this.skirts[0].visible, this.skirts[1].visible] = [stands, !stands];
  }

  /** How far the legs are turned just now, as the fox stands or walks. */
  stride(left: number, right: number): void {
    const strides = Math.max(Math.abs(left), Math.abs(right)) > 0.03;
    if (!strides && !this.strides) return;
    this.strides = strides;
    for (const { at, rest, off } of this.swings) {
      strideOf(rest, strides ? [left, right] : [0, 0], off, at.array);
      at.needsUpdate = true;
    }
  }

  dispose(): void {
    this.look.dispose();
    this.fabric.dispose();
    for (const group of [this.body, ...this.sleeves]) {
      group.removeFromParent();
      group.traverse((part) => { if (part instanceof THREE.Mesh) part.geometry.dispose(); });
    }
  }
}
