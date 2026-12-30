/**
 * 🧶 The KNITTING MACHINE, and the rug that a roll of fabric is once it is laid out.
 *
 * The machine is a long bed of needles on a stand. Its carriage goes across, a row at a time, four cones of yarn stand
 * over it in the colours of what it knits, and the fabric hangs down in front as far as it is (knitting.ts rowsDone).
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x. (World shows every part of a piece anew in each
 * frame: what is not to be seen is as good as nothing in size.)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boxOf, type Crate } from './crates';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { KNIT_H, KNIT_W, dyeOf, unpackStitches, type Knit } from './knit';
import { RUG_SIZE, rowsDone } from './knitting';
import { knittingAt } from './knittingDoc';
import { colorsOf, paintFabric } from './knitPaint';

const NONE = 1e-4;
type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

/** A canvas with a knit on it, for a piece of fabric. `show` says whether there was anything new to paint. */
function cloth(of: THREE.MeshStandardMaterial): (knit: Pick<Knit, 'yarns' | 'stitches'>) => boolean {
  const canvas = document.createElement('canvas');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  of.map = map;
  // (A little light of its own: it often hangs or lies in the shade.)
  of.emissive.setHex(0xffffff);
  of.emissiveMap = map;
  of.emissiveIntensity = 0.22;
  let shown = '';
  return ({ yarns, stitches }) => {
    const [next, all] = [`${yarns.join()}:${stitches}`, unpackStitches(stitches)];
    if (next === shown || !all) return false;
    shown = next;
    paintFabric(canvas, all, colorsOf(yarns));
    // (The canvas may be of another size than before, and then the old picture can't be kept.)
    map.dispose();
    map.needsUpdate = true;
    return true;
  };
}

/** The fabric in the machine, m, and where its needles are. */
const WIDE = 1.28;
const TALL = (WIDE * KNIT_H) / KNIT_W;
const BED = { y: 1.08, z: -0.26 } as const;

export function buildKnittingMachine({ itemId, m, flat, place, attach }: BuildCtx): void {
  const steel = (): THREE.MeshStandardMaterial => m(0x4a5568, 0.55, 0.5);
  const cream = (): THREE.MeshStandardMaterial => m(0xd9cfb4, 0.6, 0.1);
  const dark = (): THREE.MeshStandardMaterial => m(0x1f2733, 0.65, 0.4);
  const bright = (): THREE.MeshStandardMaterial => m(0xc3ccd6, 0.35, 0.75);

  // The stand: two legs with feet, and a bar between them.
  place(boxes([
    ...[-0.84, 0.84].flatMap((x): Box[] => [[0.08, 0.94, 0.1, x, 0.47, 0.06], [0.1, 0.05, 0.78, x, 0.025, 0.04]]),
    [1.62, 0.06, 0.06, 0, 0.3, 0.1],
  ]), steel(), 0, 0, 0);
  // The bed, in cream as the computers are, with an amber line, and its needles.
  place(boxes([[1.88, 0.12, 0.42, 0, 0.99, -0.02], [1.88, 0.03, 0.3, 0, 1.065, 0.0]]), cream(), 0, 0, 0);
  place(boxes([[1.89, 0.018, 0.012, 0, 0.965, -0.232]]), m(0xd4a84b, 0.45, 0.45), 0, 0, 0);
  place(mergeGeometries(Array.from({ length: KNIT_W }, (_, i) =>
    new THREE.BoxGeometry(0.007, 0.008, 0.2).translate((i + 0.5 - KNIT_W / 2) * (WIDE / KNIT_W), BED.y + 0.008, -0.12))), bright(), 0, 0, 0);
  // Rails for the carriage.
  place(boxes([[1.84, 0.022, 0.022, 0, BED.y + 0.03, 0.02], [1.84, 0.022, 0.022, 0, BED.y + 0.03, 0.11]]), bright(), 0, 0, 0);

  // Its screen at the player's left, amber: a bar of light for how far it is.
  place(boxes([[0.26, 0.2, 0.08, 0.76, 1.2, 0.12]]), cream(), 0, 0, 0);
  place(new THREE.BoxGeometry(0.21, 0.15, 0.006), dark(), 0.76, 1.2, 0.078);
  const bar = place(new THREE.BoxGeometry(1, 0.022, 0.004), flat(0xffb84d), 0.76, 1.16, 0.074);
  const lamp = place(new THREE.BoxGeometry(0.03, 0.03, 0.004), flat(0x7be495), 0.84, 1.235, 0.074);

  // The cones of yarn on a shelf over the bed, and the arm that each thread goes over.
  place(boxes([
    ...[-0.6, 0.6].map((x): Box => [0.03, 0.62, 0.03, x, 1.36, 0.17]), [1.3, 0.025, 0.2, 0, 1.4, 0.17], [1.24, 0.016, 0.016, 0, 1.74, 0.02], ...[-0.6, 0.6].map((x): Box => [0.02, 0.02, 0.17, x, 1.67, 0.1]),
  ]), steel(), 0, 0, 0);
  const at = [0.42, 0.14, -0.14, -0.42];
  const yarn = at.map(() => m(0xf3ecdc, 0.95, 0));
  at.forEach((x, i) => {
    place(new THREE.CylinderGeometry(0.035, 0.085, 0.22, 16), yarn[i], x, 1.525, 0.17);
    place(new THREE.CylinderGeometry(0.018, 0.022, 0.045, 8), dark(), x, 1.655, 0.17);
    // (From the cone up to the arm.)
    place(new THREE.CylinderGeometry(0.004, 0.004, 0.185, 5).rotateX(-1.08), yarn[i], x, 1.71, 0.1);
  });

  // The carriage, with the thread that runs down to it.
  const carriage = new THREE.Group();
  attach(carriage);
  const on = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    carriage.add(mesh);
    return mesh;
  };
  on(boxes([[0.24, 0.06, 0.32, 0, 0, 0], [0.16, 0.035, 0.2, 0, 0.045, 0.02]]), dark());
  on(boxes([[0.245, 0.012, 0.325, 0, -0.012, 0]]), m(0xd4a84b, 0.45, 0.45));
  on(boxes([[0.12, 0.03, 0.04, 0, 0.08, -0.1]]), cream());
  carriage.position.set(0, BED.y + 0.07, 0.0);
  const thread = place(new THREE.CylinderGeometry(0.004, 0.004, 1, 5), yarn[0], 0, 0, 0);

  // The fabric, that hangs from the needles, the first row at the bottom, and a bar that pulls it down.
  const fabric = m(0xffffff, 0.95, 0);
  fabric.side = THREE.DoubleSide;
  const show = cloth(fabric);
  const sheet = place(new THREE.PlaneGeometry(WIDE, 1).rotateY(Math.PI).translate(0, -0.5, 0), fabric, 0, BED.y - 0.005, BED.z);
  const weight = place(boxes([[WIDE + 0.06, 0.03, 0.03, 0, 0, 0]]), steel(), 0, 0, BED.z);

  let white = true;
  const anim: PropAnimHandle = {
    update() {
      const one = knittingAt(itemId);
      const rows = one ? rowsDone(one, Date.now()) : 0;
      const works = one !== null && rows < KNIT_H;
      if (one && (show(one.knit) || white)) {
        one.knit.yarns.forEach((id, i) => yarn[i].color.setHex(dyeOf(id).color));
        white = false;
      } else if (!one && !white) {
        for (const each of yarn) each.color.setHex(0xf3ecdc);
        white = true;
      }
      const part = rows / KNIT_H;
      sheet.scale.set(part > 0 ? 1 : NONE, Math.max(NONE, part * TALL), part > 0 ? 1 : NONE);
      // (The rows that are done are at the bottom of the picture.)
      fabric.map!.repeat.set(1, Math.max(NONE, part));
      weight.position.y = BED.y - 0.01 - part * TALL;
      weight.scale.setScalar(one ? 1 : NONE);
      // Across and back, a row each way.
      const [row, across] = [Math.floor(rows), rows % 1];
      const x = works ? (row % 2 === 0 ? 1 : -1) * (across - 0.5) * (WIDE + 0.24) : -0.78;
      carriage.position.x = x;
      const [from, to] = [new THREE.Vector3(0, 1.74, 0.02), new THREE.Vector3(x, BED.y + 0.12, 0.02)];
      thread.position.copy(from).add(to).multiplyScalar(0.5);
      thread.scale.set(works ? 1 : NONE, works ? from.distanceTo(to) : NONE, works ? 1 : NONE);
      thread.rotation.z = Math.atan2(from.x - to.x, to.y - from.y);
      bar.scale.x = Math.max(NONE, part * 0.18);
      bar.position.x = 0.76 + 0.09 - part * 0.09;
      lamp.scale.setScalar(works && Math.floor(Date.now() / 500) % 2 === 0 ? NONE : 1);
    },
  };
  anim.update(0);
  sheet.userData.propAnim = anim;
}

// ── The rug ──────────────────────────────────────────────────────────────────

/** How thick it is, m: under a swap mat, and over any other rug. */
const THICK = 0.028;

export function buildKnitRug({ m, place }: BuildCtx): void {
  const { w, d } = RUG_SIZE;
  place(new THREE.BoxGeometry(w - 0.02, THICK - 0.004, d - 0.02), m(0xcfc6b2, 0.98, 0), 0, (THICK - 0.004) / 2, 0);
  const look = m(0xffffff, 0.98, 0);
  const show = cloth(look);
  // (The right way up for who stands in front of it.)
  const top = place(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).rotateY(Math.PI), look, 0, THICK, 0);
  // Fringes at both ends.
  place(mergeGeometries([-1, 1].flatMap((s) => Array.from({ length: 40 }, (_, i) =>
    new THREE.BoxGeometry(0.07, 0.008, 0.012).translate(s * (w / 2 + 0.03), 0.012, (i + 0.5 - 20) * (d / 40))))), m(0xf3ecdc, 0.98, 0), 0, 0, 0);
  top.userData.rugLook = show;
}

/** Show what is knitted into it (World). */
export function showRug(piece: THREE.Object3D, crate: Pick<Crate, 'label' | 'ore'> | undefined): void {
  const knit = crate && boxOf(crate)?.knit;
  if (knit) piece.traverse((part) => (part.userData.rugLook as ReturnType<typeof cloth> | undefined)?.(knit));
}
