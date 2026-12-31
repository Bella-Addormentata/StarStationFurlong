/**
 * ⚙️ What a LATHE and a MILL have in common to look at (latheBuild.ts, millBuild.ts): the metal's colors, which tell whoever is at work where
 * it is done and where it is cut too deep, the chips that fly, the line to follow, and what the machine is to whoever runs it
 * (machiningUI.ts).
 */

import * as THREE from 'three';
import type { PropAnimHandle } from './devices';
import type { HandStep, Spot } from './machining';

/** As it was cast, as it is cut, where it is as it should be, where it is cut too deep, and as it glows. */
export const METAL = { rough: 0x77828f, bright: 0xc9d2da, good: 0x9fe8c4, deep: 0xff6a3c, hot: 0xff8a3a } as const;
/** As good as not there. (World shows every mesh anew in each frame.) */
export const NONE = 1e-4;

/** What the player does at it just now: which step that is, their hand, and whether the tool is in the metal. */
export interface LiveWork { no: number; hand: HandStep; down: boolean }

export interface MetalTop extends PropAnimHandle {
  readonly itemId: string;
  /** Where a ray meets the metal, as the hand is told of it; null where it meets nothing. */
  spotAt(ray: THREE.Ray): Spot | null;
  /** The player is at this, or at nothing. */
  setLive(live: LiveWork | null): void;
  /** Where whoever is at work looks from, and to, in the room, with a window like that, and a camera that sees so many degrees from top
   *  to bottom. */
  view(aspect: number, fov: number): { eye: THREE.Vector3; look: THREE.Vector3 };
  /** Does a ray go to the place that blocks are put in? */
  pick(ray: THREE.Raycaster): boolean;
  /** They point there, with so many blocks in their paws. */
  point(units: number): void;
}
/** World has it among the things that move. */
export const metalTopOf = (anim: PropAnimHandle | undefined): MetalTop | null => (anim && 'setLive' in anim && 'view' in anim ? anim as MetalTop : null);

/** A box: how large, and where its middle is. */
export type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];

/** Chips that fly off where it cuts. */
export function createChips(material: THREE.Material, most = 26): { mesh: THREE.InstancedMesh; step(dt: number, from: THREE.Vector3 | null, hard: number): void } {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.006, 0.002, 0.003), material, most);
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  const all = Array.from({ length: most }, () => ({ at: new THREE.Vector3(), v: new THREE.Vector3(), left: 0 }));
  const [m, q, s] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3()];
  const turn = new THREE.Euler();
  let [due, shown] = [0, true];
  return {
    mesh,
    step(dt, from, hard) {
      due = from ? Math.min(3, due + dt * 45 * hard) : 0;
      let any = false;
      for (const [i, one] of all.entries()) {
        if (one.left <= 0 && due >= 1 && from) {
          due--;
          one.left = 0.45 + Math.random() * 0.3;
          one.at.copy(from);
          one.v.set((Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.45, -0.15 - Math.random() * 0.5);
        }
        if (one.left > 0) {
          one.left -= dt;
          one.v.y -= 2.4 * dt;
          one.at.addScaledVector(one.v, dt);
          any = true;
        }
        s.setScalar(one.left > 0 ? 1 : NONE);
        mesh.setMatrixAt(i, m.compose(one.at, q.setFromEuler(turn.set(one.left * 17 + i, one.left * 11, i)), s));
      }
      if (any || shown) mesh.instanceMatrix.needsUpdate = true;
      shown = any;
    },
  };
}

/** These in a group of their own, that can be out of sight. (World shows every mesh anew in each frame, but no group.) */
export function apart(attach: (object: THREE.Object3D) => void, ...parts: readonly THREE.Object3D[]): THREE.Group {
  const group = new THREE.Group().add(...parts);
  attach(group);
  return group;
}

/** A flat line of light through these places, over whatever is there. */
export function lineOver(points: ReadonlyArray<readonly THREE.Vector3[]>, wide: number, up: THREE.Vector3): THREE.BufferGeometry {
  const [at, index]: [number[], number[]] = [[], []];
  const [along, side] = [new THREE.Vector3(), new THREE.Vector3()];
  for (const line of points) {
    const first = at.length / 3;
    line.forEach((p, i) => {
      along.subVectors(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)]);
      side.crossVectors(along, up).setLength(wide / 2);
      at.push(p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z);
      if (i > 0) index.push(first + 2 * i - 2, first + 2 * i - 1, first + 2 * i, first + 2 * i, first + 2 * i - 1, first + 2 * i + 1);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setIndex(index);
  return geometry;
}
/** The light of such a line: seen through everything. */
export function asOverlay(material: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
  material.depthTest = false;
  material.depthWrite = false;
  material.side = THREE.DoubleSide;
  return material;
}
