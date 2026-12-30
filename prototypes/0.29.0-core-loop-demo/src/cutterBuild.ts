/**
 * ⚙️ The FABRIC CUTTER: a flat bed that the fabric lies on, and a beam over it with a round blade that goes along the lines of
 * the pieces, one after the other (sewing.ts cutBy), the same in every game.
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x. (World shows every mesh anew in each frame, so what is not
 * to be seen is in a group that is hidden.)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { lyingAt, type Spot } from './garment';
import { KNIT_H, KNIT_W } from './knit';
import { cutBy, lineTo } from './sewing';
import { STITCH_AT } from './sewingBuild';
import { cuttingAt } from './sewingDoc';
import { MAT, PX, looksLike, paintCutter } from './sewingPaint';

/** How high its bed is, and the middle of that, m. */
const TOP = 0.84;
const BED = { x: -0.26, w: MAT.w * STITCH_AT, d: MAT.h * STITCH_AT } as const;
/** Where the beam rests. */
const REST = BED.x - BED.w / 2 - 0.045;
/** It is painted so often while it cuts, ms. */
const EVERY = 160;

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry => mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

export function buildFabricCutter({ itemId, m, flat, place, attach }: BuildCtx): void {
  const [iron, cream, steel, amber] = [m(0x1f2733, 0.6, 0.45), m(0xd9cfb4, 0.55, 0.12), m(0xc3ccd6, 0.32, 0.75), m(0xd4a84b, 0.45, 0.45)];

  // A cabinet under the bed, with feet, and an amber line around it.
  place(boxes([[BED.w + 0.1, 0.5, 0.86, BED.x, 0.5, 0], [BED.w + 0.2, 0.09, 0.97, BED.x - 0.02, TOP - 0.05, 0]]), cream, 0, 0, 0);
  place(boxes([...[-0.56, 0.56].flatMap((x): Box[] => [[0.07, 0.25, 0.07, BED.x + x, 0.125, -0.36], [0.07, 0.25, 0.07, BED.x + x, 0.125, 0.36]]), [BED.w - 0.1, 0.3, 0.02, BED.x, 0.48, -0.425]]), iron, 0, 0, 0);
  place(boxes([[BED.w + 0.205, 0.014, 0.975, BED.x - 0.02, TOP - 0.09, 0]]), amber, 0, 0, 0);
  // (A grille, for what sucks the fabric flat.)
  place(boxes(Array.from({ length: 9 }, (_, i): Box => [BED.w - 0.2, 0.01, 0.012, BED.x, 0.37 + i * 0.027, -0.437])), steel, 0, 0, 0);
  // Rails for the beam, at the front and the back.
  place(boxes([-0.468, 0.468].map((z): Box => [BED.w + 0.17, 0.018, 0.016, BED.x - 0.02, TOP + 0.004, z])), steel, 0, 0, 0);

  // Its desk at the player's left: a post with a screen, and a red button.
  place(boxes([[0.2, 0.78, 0.4, 0.72, 0.39, 0.05], [0.34, 0.05, 0.5, 0.74, 0.8, 0.02]]), cream, 0, 0, 0);
  const screen = new THREE.Group();
  screen.position.set(0.76, 0.98, 0.12);
  screen.rotation.x = 0.28;
  attach(screen);
  const on = (to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    to.add(mesh);
    return mesh;
  };
  on(screen, new THREE.BoxGeometry(0.36, 0.26, 0.08), cream);
  on(screen, new THREE.BoxGeometry(0.3, 0.2, 0.006).translate(0, 0, -0.041), iron);
  const bar = on(screen, new THREE.BoxGeometry(1, 0.024, 0.004), flat(0xffb84d));
  const lit = new THREE.Group();
  screen.add(lit);
  on(lit, mergeGeometries([0.03, 0, -0.03].map((y, i) => new THREE.BoxGeometry(0.2 - i * 0.05, 0.012, 0.004).translate(0.02 - i * 0.025 + 0.0, y + 0.03, -0.046))), flat(0xffb84d));
  place(new THREE.CylinderGeometry(0.03, 0.034, 0.03, 16), m(0xc8402c, 0.45, 0.1), 0.66, 0.84, -0.15);

  // The bed, and all that lies on it.
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [MAT.w * PX, MAT.h * PX];
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const look = m(0xffffff, 0.95, 0);
  look.map = look.emissiveMap = map;
  look.emissive.setHex(0xffffff);
  look.emissiveIntensity = 0.32;
  // (The right way up for who stands in front of it.)
  const bed = place(new THREE.PlaneGeometry(BED.w, BED.d).rotateX(-Math.PI / 2).rotateY(Math.PI), look, BED.x, TOP, 0);

  // The beam, and the head that runs along it: a motor, the blade, and a lamp.
  const beam = new THREE.Group();
  attach(beam);
  on(beam, boxes([[0.085, 0.07, 0.99, 0, TOP + 0.13, 0], ...[-0.468, 0.468].map((z): Box => [0.1, 0.12, 0.045, 0, TOP + 0.06, z])]), iron);
  on(beam, boxes([[0.09, 0.012, 0.985, 0, TOP + 0.13, 0]]), amber);
  const head = new THREE.Group();
  beam.add(head);
  on(head, boxes([[0.12, 0.13, 0.1, 0, TOP + 0.14, 0], [0.05, 0.07, 0.05, 0, TOP + 0.21, 0]]), cream);
  const knife = new THREE.Group();
  head.add(knife);
  on(knife, new THREE.CylinderGeometry(0.03, 0.03, 0.004, 20).rotateX(Math.PI / 2).translate(0, TOP + 0.03, 0), steel);
  on(knife, new THREE.BoxGeometry(0.014, 0.05, 0.014).translate(0, TOP + 0.06, 0), steel);
  const lamp = new THREE.Group();
  head.add(lamp);
  on(lamp, new THREE.SphereGeometry(0.011, 10, 8).translate(0.045, TOP + 0.2, -0.052), flat(0x7be495));

  const at = ([x, y]: Spot): [number, number] => [BED.x - (x - KNIT_W / 2) * STITCH_AT, -(y - KNIT_H / 2) * STITCH_AT];
  let [x, z] = [REST, 0.36];
  let [shown, painted] = ['?', 0];
  const anim: PropAnimHandle = {
    update(dt) {
      const [here, now] = [cuttingAt(itemId), Date.now()];
      const by = here && cutBy(here.on.sewing, here.on.stage, now);
      const cuts = !!by?.now;
      const is = here ? `${looksLike(here.on)} ${by?.now ?? ''}` : '';
      if (ctx && (is !== shown || (cuts && by.around > 0 && Math.abs(now - painted) >= EVERY))) {
        [shown, painted] = [is, now];
        paintCutter(ctx, here?.on ?? null, now);
        map.needsUpdate = true;
      }
      const { shape, lay } = here?.on.sewing.cut ?? {};
      const [tx, tz] = by?.now && shape && lay ? at(lineTo(lyingAt(shape, by.now, lay[by.now]!), by.around).at(-1)!) : [REST, 0.36];
      // (On its way from one piece to the next, or home.)
      const near = by && by.around > 0 ? 1 : Math.min(1, dt * 4);
      // (The blade stands along its cut.)
      if (near === 1 && Math.hypot(tx - x, tz - z) > 1e-4) knife.rotation.y = Math.atan2(-(tz - z), tx - x);
      [x, z] = [x + (tx - x) * near, z + (tz - z) * near];
      beam.position.x = x;
      head.position.z = z;
      knife.position.y = by && by.around > 0 ? -0.028 : 0.01;
      bar.visible = cuts;
      bar.scale.x = Math.max(1e-4, (by?.part ?? 0) * 0.24);
      bar.position.set(0.12 - (by?.part ?? 0) * 0.12, -0.055, -0.046);
      lit.visible = cuts;
      lamp.visible = cuts ? Math.floor(now / 400) % 2 === 0 : true;
    },
  };
  anim.update(0);
  bed.userData.propAnim = anim;
}
