/**
 * 🧶 The KNITTING MACHINE, and the rug that a roll of fabric is once it is laid out.
 *
 * The machine is a long bed of needles on a stand. Its carriage goes across, a row at a time, and the fabric hangs down in
 * front as far as it is (knitting.ts rowsDone). Over it is a shelf with four places for yarn, each with its number, and what
 * players have put there: who is at the machine clicks one of them (knittingUI.ts).
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x. (World shows every part of a piece anew in each
 * frame: what is not to be seen is as good as nothing in size.)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildCone, digit } from './coneBuild';
import { boxOf, type Crate } from './crates';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { FABRIC_TAKES, KNIT_H, KNIT_W, countsOf, type YarnNo } from './knit';
import { knitCloth, type KnitCloth } from './knitCloth';
import { RUG_SIZE, rowsDone } from './knitting';
import { knittingAt } from './knittingDoc';
import { onMachine } from './knitterState';
import { yarnInfo, type YarnKind } from './yarn';

const NONE = 1e-4;
type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

/** The light of its own that fabric in a room has. */
const OWN_LIGHT = 0.22;

/** The fabric in the machine, m, and where its needles are. */
const WIDE = 1.28;
const TALL = (WIDE * KNIT_H) / KNIT_W;
const BED = { y: 1.08, z: -0.26 } as const;

/** The places for yarn on a machine, for whoever is at it. */
export interface KnitPlaces {
  /** Which one a ray goes to, or null. */
  pick(ray: THREE.Raycaster): YarnNo | null;
  /** They point at this one, with that yarn in their paws. */
  point(no: YarnNo | null, hand: YarnKind | null): void;
}
export function knitPlacesOf(item: THREE.Object3D | undefined): KnitPlaces | null {
  let found: KnitPlaces | null = null;
  item?.traverse((part) => { found ??= (part.userData.knitPlaces as KnitPlaces | undefined) ?? null; });
  return found;
}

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
  const at = [0.45, 0.15, -0.15, -0.45] as const;
  const cones = at.map((x) => {
    const cone = buildCone(m);
    cone.group.position.set(x, 1.525, 0.17);
    attach(cone.group);
    return cone;
  });
  // (The pin that it goes on, and the thread from there up to the arm.)
  place(mergeGeometries(at.map((x) => new THREE.CylinderGeometry(0.008, 0.008, 0.2, 8).translate(x, 1.5, 0.17))), bright(), 0, 0, 0);
  const lines = at.map((x) => place(new THREE.CylinderGeometry(0.004, 0.004, 0.185, 5).rotateX(-1.08), m(0xf3ecdc, 0.95, 0), x, 1.71, 0.1));
  // Their numbers, on the edge of the shelf: brighter where somebody points.
  place(boxes(at.map((x): Box => [0.13, 0.09, 0.012, x, 1.385, 0.062])), dark(), 0, 0, 0);
  const numbers = at.map((x, no) => place(digit(no as YarnNo, 0.055), flat(0xffb84d), x, 1.385, 0.053));
  // (Something to click on that is larger than a cone. It is not to be seen.)
  const hits = at.map((x) => place(new THREE.BoxGeometry(0.28, 0.4, 0.2), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), x, 1.52, 0.15));
  let [pointed, held]: [YarnNo | null, YarnKind | null] = [null, null];
  const places: KnitPlaces = {
    pick(ray) {
      const hit = ray.intersectObjects(hits, false)[0]?.object;
      return hit ? (hits.indexOf(hit as THREE.Mesh) as YarnNo) : null;
    },
    point(no, hand) { [pointed, held] = [no, hand]; },
  };
  hits[0].userData.knitPlaces = places;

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
  const thread = place(new THREE.CylinderGeometry(0.004, 0.004, 1, 5), m(0xf3ecdc, 0.95, 0), 0, 0, 0);

  // The fabric, that hangs from the needles, the first row at the bottom, and a bar that pulls it down.
  const fabric = m(0xffffff, 0.95, 0);
  fabric.side = THREE.DoubleSide;
  const cloth = knitCloth(fabric, OWN_LIGHT);
  const sheet = place(new THREE.PlaneGeometry(WIDE, 1).rotateY(Math.PI).translate(0, -0.5, 0), fabric, 0, BED.y - 0.005, BED.z);
  const weight = place(boxes([[WIDE + 0.06, 0.03, 0.03, 0, 0, 0]]), steel(), 0, 0, BED.z);

  const colored = (part: THREE.Mesh, kind: YarnKind): void => { (part.material as THREE.MeshStandardMaterial).color.setHex(yarnInfo(kind).color); };
  const anim: PropAnimHandle = {
    update() {
      const one = knittingAt(itemId);
      const rows = one ? rowsDone(one, Date.now()) : 0;
      const works = one !== null && rows < KNIT_H;
      if (one) cloth.show(one.knit);
      const part = rows / KNIT_H;
      // What is on it, or, as it is at work, what that is made of and what is left of it.
      const there = onMachine(itemId);
      at.forEach((_, no) => {
        const knits = one && countsOf(one.knit.stitches)[no] > 0 ? one.knit.yarns[no] : null;
        const kind = knits ?? there.places[no];
        // (Whoever points at a place with a spool sees it there already.)
        const seen = !one && no === pointed && held ? held : kind;
        cones[no].show(seen, knits ? 1 - 0.8 * part : seen === kind && kind ? Math.min(1, 0.4 + (0.6 * there.spools[kind]) / FABRIC_TAKES) : 1);
        lines[no].scale.setScalar(kind ? 1 : NONE);
        if (kind) colored(lines[no], kind);
        (numbers[no].material as THREE.MeshBasicMaterial).color.setHex(no === pointed ? 0xfff3d0 : 0xffb84d);
        numbers[no].scale.setScalar(no === pointed ? 1.35 : 1);
      });
      if (one) colored(thread, one.knit.yarns[0]);
      sheet.scale.set(part > 0 ? 1 : NONE, Math.max(NONE, part * TALL), part > 0 ? 1 : NONE);
      // (The rows that are done are at the bottom of the picture.)
      cloth.upTo(Math.max(NONE, part));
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
  const cloth = knitCloth(look, OWN_LIGHT);
  // (The right way up for who stands in front of it.)
  const top = place(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).rotateY(Math.PI), look, 0, THICK, 0);
  // Fringes at both ends.
  place(mergeGeometries([-1, 1].flatMap((s) => Array.from({ length: 40 }, (_, i) =>
    new THREE.BoxGeometry(0.07, 0.008, 0.012).translate(s * (w / 2 + 0.03), 0.012, (i + 0.5 - 20) * (d / 40))))), m(0xf3ecdc, 0.98, 0), 0, 0, 0);
  top.userData.rugLook = cloth;
}

/** Show what is knitted into it (World). */
export function showRug(piece: THREE.Object3D, crate: Pick<Crate, 'label' | 'ore'> | undefined): void {
  const knit = crate && boxOf(crate)?.knit;
  if (knit) piece.traverse((part) => (part.userData.rugLook as KnitCloth | undefined)?.show(knit));
}
