/**
 * 🗄️ The two drawers under a bunk bed, with whose each is on its front (drawersHere.ts). The
 * bed may stand with either side to a wall. So a drawer goes through under it from one side to
 * the other, with a front on both, and comes out on the side of whoever is at it, with a lump
 * for each unit that is in it.
 *
 * World shows whose they are with showDrawers, and has one come out. Local frame of the bed
 * (rot 0): the ladder is at −x, and its long sides are at ±z. Pinned by drawerBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintPlate } from './crateBuild';
import { CRATE_LIMIT, DRAWERS, berthOf } from './crates';
import type { Crate, DrawerNo } from './crates';
import { frontWords } from './drawers';
import type { BuildCtx } from './furniture';
import { heap } from './minerGear';
import { eachOre } from './ore';

/** The middle of each of the two along the bed, m, how wide and deep they are, and from where
 *  to where they reach up. */
export const DRAWER = { x: [-0.442, 0.442], wide: 0.864, deep: 0.92, foot: 0.012, top: 0.146 } as const;
/** So far one comes out, m, and so long that takes, s. */
const OUT = 0.5;
const OUT_S = 0.45;
/** How thick its fronts are, and its floor and other sides. */
const FRONT = 0.024;
const SIDE = 0.012;
/** The plate on each front, and its canvas. */
const PLATE = { wide: 0.3, tall: 0.082, w: 320, h: 88 } as const;
const PLAIN = { ground: '#14181e', edge: '#e8760a', ink: '#f3e6c8', small: '#ffb454' } as const;
const FREE = { ...PLAIN, edge: '#5d8f79', ink: '#8fe0b8' } as const;
/** Who wants to click it need not aim that well: so far out from each front, m, and so high. */
const AROUND = { out: 0.12, tall: 0.17 } as const;

/** Where each unit lies: seven side by side, from the front to the back. */
const LUMP = 0.056;
const SPOTS = Array.from({ length: CRATE_LIMIT }, (_, i) => {
  const [row, at] = [Math.floor(i / 7), i % 7];
  const across = Math.ceil(at / 2) * (at % 2 === 0 ? 1 : -1);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(across * 0.112 + ((i * 7) % 5 - 2) * 0.005, DRAWER.foot + SIDE + 0.048 + ((i * 5) % 3) * 0.006, 0.355 - row * 0.101 + ((i * 3) % 7 - 3) * 0.006),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(i * 1.7, i * 2.4, i * 0.9)), new THREE.Vector3(1, 0.9, 1),
  );
});

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));
/** The same on both sides. */
const onBoth = <T>(what: (side: 1 | -1) => T): T[] => [what(-1), what(1)];

/** On which side of the bed a drawer comes out: at +z of it, at −z, or on neither. */
export type DrawerSide = 1 | -1 | 0;

export interface Drawer {
  /** Whose it is, and what is in it; undefined: nobody's. */
  show(drawer: Pick<Crate, 'label' | 'ore'> | undefined): void;
  /** Have it come out on this side, or go back in. */
  slide(side: DrawerSide): void;
  update(dt: number): void;
}

/** Both of them, under the bed with this id. */
export function buildDrawers({ itemId, m, attach }: Pick<BuildCtx, 'itemId' | 'm' | 'attach'>): void {
  const skins = { front: m(0x7d8794, 0.6, 0.35), inside: m(0x3a434f, 0.85, 0.1), grip: m(0xe8760a, 0.5, 0.4) };
  const drawers = DRAWERS.map((no) => {
    const { group, ...drawer } = oneDrawer(m, skins);
    group.position.x = DRAWER.x[no];
    // What a click on it is for (main.ts openDrawer).
    group.traverse((part) => { Object.assign(part.userData, { ofBunk: true, drawer: berthOf(itemId, no) }); });
    attach(group);
    return { group, drawer };
  });
  const all = drawers.map(({ drawer }) => drawer);
  Object.assign(drawers[0].group.children[0].userData, { drawers: all, propAnim: { update: (dt: number) => { for (const drawer of all) drawer.update(dt); } } });
}

function oneDrawer(m: BuildCtx['m'], skins: Record<'front' | 'inside' | 'grip', THREE.Material>): Drawer & { group: THREE.Group } {
  const { wide, deep, foot, top } = DRAWER;
  const [tall, midY] = [top - foot, (top + foot) / 2];
  const group = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material): void => { group.add(new THREE.Mesh(geometry, material)); };

  add(boxes([
    [wide - 0.03, SIDE, deep - 0.02, 0, foot + SIDE / 2, 0],
    ...onBoth((s): Box => [SIDE, tall - 0.02, deep - 0.02, s * (wide / 2 - 0.021), midY - 0.01, 0]),
  ]), skins.inside);
  add(boxes(onBoth((s): Box => [wide, tall, FRONT, 0, midY, s * (deep - FRONT) / 2])), skins.front);
  // A grip to the left and right of each plate.
  add(boxes(onBoth((s) => onBoth((x): Box => [0.13, 0.022, 0.026, x * 0.29, midY + 0.022, s * (deep / 2 + 0.011)])).flat()), skins.grip);

  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [PLATE.w, PLATE.h];
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  add(mergeGeometries(onBoth((s) => new THREE.PlaneGeometry(PLATE.wide, PLATE.tall).rotateY(s < 0 ? Math.PI : 0).translate(0, midY, s * (deep / 2 + 0.003)))),
    new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0 }));
  add(boxes(onBoth((s): Box => [wide, AROUND.tall, AROUND.out, 0, AROUND.tall / 2, s * (deep + AROUND.out) / 2])), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));

  const lumps = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(LUMP, 0), m(0xffffff, 0.75, 0.15), CRATE_LIMIT);
  for (const [i, at] of SPOTS.entries()) {
    lumps.setMatrixAt(i, at);
    lumps.setColorAt(i, new THREE.Color());
  }
  // As far as all of them go: that is worked out once, however few there are then.
  lumps.computeBoundingBox();
  lumps.computeBoundingSphere();
  lumps.count = 0;
  lumps.userData.disposeInstances = () => lumps.dispose();
  group.add(lumps);

  let words = '';
  let [side, wants]: DrawerSide[] = [0, 0];
  let [out, many] = [0, 0];
  /** (Shut, there is nothing to be seen of what is in it.) */
  const fill = (): void => { lumps.count = out > 0 ? many : 0; };
  return {
    group,
    show(drawer) {
      const front = frontWords(drawer);
      if (front !== words) {
        words = front;
        paintPlate(canvas.getContext('2d')!, PLATE, [front, ''], drawer ? PLAIN : FREE);
        map.needsUpdate = true;
      }
      const colors = drawer ? heap(eachOre((kind) => drawer.ore[kind]), CRATE_LIMIT, CRATE_LIMIT) : [];
      for (const [i, color] of colors.entries()) lumps.setColorAt(i, new THREE.Color(color));
      lumps.instanceColor!.needsUpdate = true;
      many = colors.length;
      fill();
    },
    slide(to) { wants = to; },
    update(dt) {
      // (In on one side first, and then out on the other.)
      if (out === 0) side = wants;
      const to = side !== 0 && side === wants ? 1 : 0;
      if (out === to) return;
      out = THREE.MathUtils.clamp(out + (to > out ? dt : -dt) / OUT_S, 0, 1);
      group.position.z = side * OUT * THREE.MathUtils.smoothstep(out, 0, 1);
      // What is in it lies at the front, whichever of the two that is.
      lumps.rotation.y = side < 0 ? Math.PI : 0;
      fill();
    },
  };
}

/** The drawers under a bunk bed, or null for anything else. */
export function drawersUnder(bed: THREE.Object3D | undefined): readonly Drawer[] | null {
  let found: readonly Drawer[] | null = null;
  bed?.traverse((part) => { found ??= (part.userData.drawers as readonly Drawer[] | undefined) ?? null; });
  return found;
}

/** Show whose the drawers under a bed are, and what is in them. */
export function showDrawers(bed: THREE.Object3D, of: ReadonlyArray<Pick<Crate, 'label' | 'ore'> | undefined>): void {
  for (const [no, drawer] of (drawersUnder(bed) ?? []).entries()) drawer.show(of[no as DrawerNo]);
}
