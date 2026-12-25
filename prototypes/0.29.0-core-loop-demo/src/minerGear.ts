/**
 * ⛏️ What a mining robot wears (poolWaiter.ts): a hard hat with a lamp and a
 * bright vest, the hopper on its back, heaped with the ore that is in it, and
 * the box in its hands that steers its drone.
 *
 * All of it goes on the robot's body, in the robot's own frame: its front is
 * +z, its head at y 1.93, its hands at z 0.4. Pinned by minerGear.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ORES, oreTotal } from './ore';
import type { OreCount } from './ore';
import { HOPPER_LIMIT } from './robotDig';

export interface MinerGear {
  readonly clothes: THREE.Group;
  readonly hopper: THREE.Group;
  readonly control: THREE.Group;
  /** Heap up the hopper with this much ore. */
  fill(ore: OreCount): void;
}

/** Lumps in a full hopper: four abreast, in layers. */
const LUMPS = 12;
/** The hopper: its middle, and its size, m. It is wider than the robot and as
 *  high as its chin, so that the ore shows from the front too: most stand with
 *  their back to a wall. */
const AT = new THREE.Vector3(0, 1.54, -0.36);
const [W, H, D] = [0.58, 0.42, 0.28];

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

function part(name: string, ...meshes: THREE.Mesh[]): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  for (const mesh of meshes) mesh.castShadow = true;
  group.add(...meshes);
  return group;
}

/** The colour of each lump that `ore` comes to, where `most` lumps are all that
 *  `limit` units come to: of every kind as many as there is of it, mixed. */
export function heap(ore: OreCount, most = LUMPS, limit = HOPPER_LIMIT): number[] {
  const total = oreTotal(ore);
  const shares = ORES.map(({ kind, color }) => ({ color, share: ore[kind] / total, lumps: 0 }));
  return Array.from({ length: Math.min(most, Math.ceil((total / limit) * most)) }, (_, i) => {
    // The kind that is furthest behind its share so far.
    const behind = (s: (typeof shares)[number]): number => s.share * (i + 1) - s.lumps;
    const next = shares.reduce((a, b) => (behind(b) > behind(a) ? b : a));
    next.lumps += 1;
    return next.color;
  });
}

export function buildMinerGear(): MinerGear {
  const steel = new THREE.MeshStandardMaterial({ color: 0x5b6573, roughness: 0.5, metalness: 0.4 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffc02e, roughness: 0.45, metalness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.6, metalness: 0.3 });
  const shine = (color: number) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4, roughness: 0.4 });

  const dome = new THREE.SphereGeometry(0.2, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.95, 1.06);
  const brim = new THREE.CylinderGeometry(0.235, 0.245, 0.022, 20).translate(0, 0.005, 0.025);
  const ridge = new THREE.TorusGeometry(0.2, 0.024, 6, 14, Math.PI).rotateY(Math.PI / 2).scale(1, 0.95, 1.06);
  const lamp = new THREE.CylinderGeometry(0.036, 0.042, 0.05, 12).rotateX(Math.PI / 2).translate(0, 0.1, 0.205);
  const hat = [new THREE.Mesh(mergeGeometries([dome, brim, ridge]), yellow), new THREE.Mesh(lamp, shine(0xfff2c4))];
  for (const mesh of hat) mesh.position.set(0, 1.99, -0.01);
  // Round the robot from the hips up, a little way off it all over.
  const shape = [[0.18, 1.14], [0.168, 1.28], [0.174, 1.4], [0.208, 1.52], [0.208, 1.57], [0.165, 1.63], [0.085, 1.66]];
  const vest = new THREE.LatheGeometry(shape.map(([r, y]) => new THREE.Vector2(r, y)), 22);
  const bands = [1.2, 1.34].map((y) => new THREE.CylinderGeometry(0.178, 0.181, 0.035, 22, 1, true).translate(0, y, 0));
  const clothes = part(
    'minerClothes', ...hat,
    new THREE.Mesh(vest, new THREE.MeshStandardMaterial({ color: 0xb8ec2c, emissive: 0x3c5200, roughness: 0.7 })),
    new THREE.Mesh(mergeGeometries(bands), new THREE.MeshStandardMaterial({ color: 0xe6edf0, emissive: 0x59626a, roughness: 0.35 })),
  );

  // An open cage, so the ore shows from all round; its straps run over the
  // shoulders.
  const posts = [-1, 1].flatMap((x) => [-1, 1].map((z): Box => [0.03, H, 0.03, (x * W) / 2, 0, (z * D) / 2]));
  const rims = [-H / 2, 0, H / 2].flatMap((y): Box[] => [
    [W, 0.026, 0.026, 0, y, D / 2], [W, 0.026, 0.026, 0, y, -D / 2], [0.026, 0.026, D, W / 2, y, 0], [0.026, 0.026, D, -W / 2, y, 0],
  ]);
  const straps = [-0.13, 0.13].flatMap((x): Box[] => [[0.045, 0.02, 0.4, x, 0.12, 0.33], [0.045, 0.32, 0.02, x, -0.03, 0.52]]);
  const cage = new THREE.Mesh(boxes([[W, 0.025, D, 0, -H / 2, 0], ...posts, ...rims]), steel);
  const lumps = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.095, 0), new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.15, flatShading: true }), LUMPS);
  for (let i = 0; i < LUMPS; i++) {
    const [across, layer] = [i % 4, Math.floor(i / 4)];
    const place = new THREE.Vector3((across - 1.5) * 0.14, -H / 2 + 0.09 + layer * 0.14, across % 2 === layer % 2 ? 0.05 : -0.05);
    lumps.setMatrixAt(i, new THREE.Matrix4().compose(place, new THREE.Quaternion().setFromEuler(new THREE.Euler(i, i * 2.1, i * 0.7)), new THREE.Vector3(1, 0.9, 1)));
    lumps.setColorAt(i, new THREE.Color(ORES[0].color));
  }
  // As far as a full hopper goes, however little is in it as it is first drawn:
  // that is worked out once, and what is outside the picture by it isn't drawn.
  lumps.computeBoundingSphere();
  const hopper = part('minerHopper', cage, new THREE.Mesh(boxes(straps), dark), lumps);
  hopper.position.copy(AT);

  const sticks = [-0.1, 0.1].map((x) => new THREE.CylinderGeometry(0.012, 0.016, 0.05, 8).translate(x, 0.045, 0.03));
  const control = part(
    'minerControl',
    new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(0.32, 0.045, 0.18), ...sticks]), dark),
    new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.006, 0.1).translate(0, 0.025, -0.02), shine(0x2fd6c3)),
  );
  control.position.set(0, 1.26, 0.44);
  control.rotation.x = 0.25;

  const tint = new THREE.Color();
  return {
    clothes, hopper, control,
    fill(ore) {
      const colors = heap(ore);
      lumps.count = colors.length;
      for (const [i, color] of colors.entries()) lumps.setColorAt(i, tint.set(color));
      lumps.instanceColor!.needsUpdate = true;
    },
  };
}
