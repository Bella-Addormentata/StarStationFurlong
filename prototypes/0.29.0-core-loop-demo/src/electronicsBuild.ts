/**
 * 🔌 The electronics bench: a table with a mat, a soldering iron in its stand, a magnifier with a ring of light, reels of
 * copper wire, a cabinet of little drawers, and behind it a scope with a trace on it and a power supply. What somebody makes at it
 * (benchHere.ts) is on the mat: a control board, on which part after part is soldered, or a motor, which is wound and then put into its
 * housing.
 *
 * World says how far that is, as for a WORKBENCH (workbenchBuild.ts showBenches). Local frame (rot 0): the player stands at −z, so
 * their left is +x.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { GADGET_SHAPES, PARTS_ON_BOARD, boardShape, gadgetSkin } from './gadgetShapes';
import { benchNow } from './workbenchBuild';

/** The top of the table, m. */
const TOP = 0.88;
/** As good as not there. (World shows every part of a piece anew in each frame.) */
const NONE = 1e-4;
/** Where the work lies on it. */
const AT = { x: 0.02, z: -0.12 } as const;
/** The scope's picture. */
const SCOPE = { w: 128, h: 80 } as const;

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

const along = (at: number, from: number, to: number): number => Math.min(1, Math.max(0, (at - from) / (to - from)));
const smooth = (t: number): number => t * t * (3 - 2 * t);

export function buildElectronicsBench({ itemId, m, flat, place, attach }: BuildCtx): void {
  const steel = (): THREE.MeshStandardMaterial => m(0x4a5568, 0.55, 0.5);
  const dark = (): THREE.MeshStandardMaterial => m(0x1f2733, 0.65, 0.4);
  const bright = (): THREE.MeshStandardMaterial => m(0xc3ccd6, 0.35, 0.75);
  const teal = (): THREE.MeshStandardMaterial => m(0x2f9f8f, 0.5, 0.35);

  // The table, and the mat on it.
  place(boxes([[1.94, 0.06, 0.84, 0, TOP - 0.03, 0]]), m(0xd9dde2, 0.6, 0.1), 0, 0, 0);
  place(boxes([[1.96, 0.045, 0.02, 0, TOP - 0.03, -0.425], ...[-1, 1].map((s): Box => [0.02, 0.045, 0.84, s * 0.975, TOP - 0.03, 0])]), teal(), 0, 0, 0);
  place(boxes([
    ...[-0.9, 0.9].flatMap((x) => [-0.34, 0.34].map((z): Box => [0.07, TOP - 0.06, 0.07, x, (TOP - 0.06) / 2, z])),
    [1.74, 0.05, 0.05, 0, TOP - 0.09, 0.34], [1.74, 0.03, 0.05, 0, 0.16, 0.34],
  ]), steel(), 0, 0, 0);
  place(new THREE.BoxGeometry(0.98, 0.008, 0.52), m(0x2c5f8a, 0.9, 0), AT.x, TOP + 0.004, AT.z);

  // Under it at the player's right a computer that runs all that.
  place(boxes([[0.24, 0.5, 0.52, -0.68, 0.28, 0.04]]), dark(), 0, 0, 0);
  place(boxes([0, 1, 2].map((i): Box => [0.16, 0.01, 0.012, -0.68, 0.36 + i * 0.05, -0.226])), flat(0x5ff0d0), 0, 0, 0);

  // A shelf behind, with the scope, the power supply, and the cabinet of little drawers.
  const shelf = TOP + 0.26;
  place(boxes([[1.9, 0.03, 0.3, 0, shelf, 0.26], ...[-0.93, -0.3, 0.3, 0.93].map((x): Box => [0.03, 0.26, 0.28, x, TOP + 0.13, 0.26])]), steel(), 0, 0, 0);
  place(boxes([[0.42, 0.28, 0.24, 0.66, shelf + 0.155, 0.27]]), m(0xe4e2d8, 0.6, 0.1), 0, 0, 0);
  place(mergeGeometries([0, 1, 2, 3].map((i) => new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12).rotateX(Math.PI / 2).translate(0.5, shelf + 0.07 + i * 0.056, 0.144))), dark(), 0, 0, 0);
  place(boxes([[0.4, 0.17, 0.24, 0.16, shelf + 0.1, 0.27]]), m(0x3a4454, 0.6, 0.3), 0, 0, 0);
  place(boxes([[0.13, 0.055, 0.008, 0.25, shelf + 0.13, 0.147], [0.13, 0.055, 0.008, 0.08, shelf + 0.13, 0.147]]), flat(0x3a0f0a), 0, 0, 0);
  // (Its two readings: 5.0 and 12.0 volts, near enough.)
  place(boxes([0.25, 0.08].flatMap((x) => [-0.036, 0, 0.036].map((dx): Box => [0.018, 0.034, 0.004, x + dx, shelf + 0.13, 0.142]))), flat(0xff5a3c), 0, 0, 0);
  place(mergeGeometries([0.3, 0.2, 0.12, 0.02].map((x, i) => new THREE.CylinderGeometry(0.013, 0.013, 0.03, 10).rotateX(Math.PI / 2).translate(x, shelf + 0.055, 0.14 + (i % 2) * 0.001))), m(0xd4a84b, 0.4, 0.5), 0, 0, 0);
  place(boxes([[0.76, 0.4, 0.2, -0.5, shelf + 0.215, 0.29]]), dark(), 0, 0, 0);
  const drawers = [0, 1, 2, 3].flatMap((row) => [0, 1, 2, 3, 4, 5].map((col) => ({ row, col })));
  for (const [i, color] of [0x6fb4ff, 0xffb454, 0x9fe8ff, 0x7be495].entries()) {
    place(boxes(drawers.filter(({ row, col }) => (row * 5 + col * 3) % 4 === i).map(({ row, col }): Box => [0.108, 0.078, 0.012, -0.8 + col * 0.12, shelf + 0.08 + row * 0.092, 0.186])), m(color, 0.4, 0.05), 0, 0, 0);
  }
  place(boxes(drawers.map(({ row, col }): Box => [0.04, 0.012, 0.014, -0.8 + col * 0.12, shelf + 0.062 + row * 0.092, 0.176])), bright(), 0, 0, 0);
  // Under the shelf three reels of wire on a rod.
  place(new THREE.CylinderGeometry(0.01, 0.01, 0.58, 8).rotateZ(Math.PI / 2), bright(), 0, TOP + 0.14, 0.24);
  for (const [i, color] of [0xc9744a, 0xe3a04a, 0xb23c2e].entries()) {
    const x = 0.17 - i * 0.17;
    place(new THREE.CylinderGeometry(0.062, 0.062, 0.09, 20).rotateZ(Math.PI / 2), m(color, 0.35, 0.65), x, TOP + 0.14, 0.24);
    place(mergeGeometries([-1, 1].map((s) => new THREE.CylinderGeometry(0.09, 0.09, 0.012, 24).rotateZ(Math.PI / 2).translate(s * 0.052, 0, 0))), m(0x20262f, 0.7, 0.1), x, TOP + 0.14, 0.24);
  }

  // The iron in its stand, with a sponge beside it.
  place(boxes([[0.13, 0.02, 0.2, -0.66, TOP + 0.01, -0.16]]), dark(), 0, 0, 0);
  place(new THREE.BoxGeometry(0.09, 0.025, 0.06), m(0xe8d24a, 0.95, 0), -0.66, TOP + 0.032, -0.225);
  place(mergeGeometries([0, 1, 2, 3, 4].map((i) => new THREE.TorusGeometry(0.026 + i * 0.003, 0.004, 6, 16).translate(0, 0, -i * 0.024))), bright(), -0.66, TOP + 0.09, -0.08, 0);
  const iron = new THREE.Group();
  attach(iron);
  const inside = (into: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    into.add(mesh);
    return mesh;
  };
  // (Its tip is where the group is, and it points down along −y.)
  inside(iron, new THREE.ConeGeometry(0.008, 0.05, 10).rotateX(Math.PI).translate(0, 0.025, 0), bright());
  inside(iron, new THREE.CylinderGeometry(0.009, 0.009, 0.06, 10).translate(0, 0.08, 0), bright());
  inside(iron, new THREE.CylinderGeometry(0.021, 0.016, 0.15, 12).translate(0, 0.185, 0), m(0xe8760a, 0.5, 0.1));
  const REST = { x: -0.66, y: TOP + 0.055, z: -0.06, rx: -1.15, rz: 0 } as const;

  // The magnifier: an arm from the back, and a ring of light over the mat.
  place(mergeGeometries([
    new THREE.CylinderGeometry(0.012, 0.012, 0.5, 8).rotateX(-0.75).translate(-0.34, TOP + 0.36, 0.0), new THREE.CylinderGeometry(0.03, 0.035, 0.05, 12).translate(-0.34, TOP + 0.17, 0.17),
    new THREE.CylinderGeometry(0.011, 0.011, 0.2, 8).rotateZ(Math.PI / 2 - 0.1).translate(-0.27, TOP + 0.535, -0.17),
  ]), steel(), 0, 0, 0);
  place(new THREE.TorusGeometry(0.105, 0.018, 10, 32).rotateX(Math.PI / 2 - 0.35), m(0xf2f2ee, 0.4, 0.1), -0.08, TOP + 0.52, -0.19);
  place(new THREE.TorusGeometry(0.1, 0.008, 8, 32).rotateX(Math.PI / 2 - 0.35), flat(0xeaf6ff), -0.08, TOP + 0.507, -0.194);
  place(new THREE.CircleGeometry(0.09, 28).rotateX(-Math.PI / 2 - 0.35), new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, side: THREE.DoubleSide }), -0.08, TOP + 0.52, -0.19);

  // The scope's trace.
  const canvas = document.createElement('canvas');
  canvas.width = SCOPE.w;
  canvas.height = SCOPE.h;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  place(new THREE.PlaneGeometry(0.24, 0.17).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map, toneMapped: false }), 0.72, shelf + 0.165, 0.148);
  const trace = (t: number, works: boolean): void => {
    const c2d = canvas.getContext('2d')!;
    c2d.fillStyle = '#04140e';
    c2d.fillRect(0, 0, SCOPE.w, SCOPE.h);
    c2d.strokeStyle = 'rgba(95, 240, 170, 0.22)';
    c2d.lineWidth = 1;
    c2d.beginPath();
    for (let x = 0; x <= SCOPE.w; x += 16) { c2d.moveTo(x + 0.5, 0); c2d.lineTo(x + 0.5, SCOPE.h); }
    for (let y = 0; y <= SCOPE.h; y += 16) { c2d.moveTo(0, y + 0.5); c2d.lineTo(SCOPE.w, y + 0.5); }
    c2d.stroke();
    c2d.strokeStyle = '#5ff0aa';
    c2d.lineWidth = 2;
    c2d.beginPath();
    for (let x = 0; x <= SCOPE.w; x += 2) {
      const wave = works ? Math.sin(x * 0.16 + t * 7) * 17 + Math.sin(x * 0.7 + t * 19) * 5 : Math.sin(x * 0.1 + t * 2) * 12;
      c2d[x === 0 ? 'moveTo' : 'lineTo'](x, SCOPE.h / 2 + wave);
    }
    c2d.stroke();
    map.needsUpdate = true;
  };

  // ── What is being made ──
  const group = (): THREE.Group => {
    const one = new THREE.Group();
    one.position.set(AT.x, TOP + 0.008, AT.z);
    attach(one);
    return one;
  };
  const is = (thing: THREE.Object3D, t: number): void => { thing.scale.setScalar(Math.max(NONE, t)); };
  const skin = gadgetSkin();

  // Two boards side by side, each with one part more on it from one picture to the next.
  const BOARD = { long: 0.3, high: 0.11, apart: 0.36 } as const;
  const boards = Array.from({ length: PARTS_ON_BOARD + 1 }, (_, parts) => {
    const one = group();
    for (const s of [-1, 1]) inside(one, boardShape(BOARD.long, BOARD.high, parts), skin, (s * BOARD.apart) / 2);
    return one;
  });
  // Two motors: the core, the copper that is wound around it, and the housing.
  const cores = group();
  const wound = group();
  const motors = group();
  for (const s of [-1, 1]) {
    const x = (s * BOARD.apart) / 2;
    inside(cores, mergeGeometries([
      new THREE.CylinderGeometry(0.014, 0.014, 0.3, 10).rotateZ(Math.PI / 2).translate(0, 0.075, 0), new THREE.CylinderGeometry(0.04, 0.04, 0.17, 12).rotateZ(Math.PI / 2).translate(0, 0.075, 0),
    ]), bright(), x);
    inside(wound, mergeGeometries([-3, -2, -1, 0, 1, 2, 3].map((i) => new THREE.TorusGeometry(0.047, 0.012, 8, 20).rotateY(Math.PI / 2).translate(i * 0.023, 0.075, 0))), m(0xc9744a, 0.3, 0.7), x);
    inside(motors, GADGET_SHAPES.motor(0.3, 0.17), skin, x);
  }

  const smoke = Array.from({ length: 4 }, () => place(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0xdfe8ee, transparent: true, opacity: 0.18, depthWrite: false }), 0, 0, 0));

  /** `done` of its three steps, of which of the two; null: there is nothing on it. */
  const show = (done: number | null, motor: boolean): void => {
    const at = done ?? 0;
    const there = done === null ? 0 : smooth(along(at, 0, 0.25));
    const parts = Math.floor(along(at, 0.4, 2.7) * PARTS_ON_BOARD);
    boards.forEach((one, i) => is(one, !motor && i === parts ? there : 0));
    const housed = smooth(along(at, 1.9, 2.4));
    is(cores, motor && housed < 1 ? there : 0);
    is(wound, motor && housed < 1 && at > 0.4 ? 1 : 0);
    // (It is wound from one end to the other.)
    if (motor && housed < 1 && at > 0.4) wound.scale.set(1, Math.max(NONE, smooth(along(at, 0.4, 1.8))), Math.max(NONE, smooth(along(at, 0.4, 1.8))));
    wound.position.y = TOP + 0.008 + 0.075 * (1 - wound.scale.y);
    is(motors, motor ? housed : 0);
  };

  let shown: number | null = null;
  let kind = '';
  let [t, painted] = [0, -1];
  const anim: PropAnimHandle = {
    update(dt) {
      const at = benchNow(itemId);
      const want = at?.done ?? null;
      t += dt;
      if (want !== shown || (at && at.makes !== kind)) {
        kind = at?.makes ?? kind;
        shown = want === null || shown === null || want < shown || want - shown > 0.6 ? want : shown + (want - shown) * Math.min(1, dt * 2);
        if (want !== null && shown !== null && Math.abs(want - shown) < 1e-4) shown = want;
        show(shown, kind === 'motor');
      }
      // The iron goes from one spot to the next, and stays at each for a moment.
      const works = at?.works === true;
      const [step, part] = [Math.floor(t * 0.9), (t * 0.9) % 1];
      const spot = (n: number): [number, number] => [AT.x + Math.sin(n * 2.4) * 0.26, AT.z + Math.cos(n * 1.7) * 0.07];
      const [from, to] = [spot(step), spot(step + 1)];
      const over = smooth(along(part, 0.55, 1));
      const [x, z] = [from[0] + (to[0] - from[0]) * over, from[1] + (to[1] - from[1]) * over];
      if (works) {
        iron.position.set(x, TOP + 0.05 + Math.sin(over * Math.PI) * 0.06, z);
        iron.rotation.set(-0.55, 0, 0.5);
      } else {
        iron.position.set(REST.x, REST.y, REST.z);
        iron.rotation.set(REST.rx, 0, REST.rz);
      }
      smoke.forEach((puff, i) => {
        const up = (t * 0.7 + i / 4) % 1;
        puff.scale.setScalar(works && over === 0 ? 0.4 + up * 1.4 : NONE);
        puff.position.set(x + Math.sin(t * 2 + i) * 0.012, TOP + 0.06 + up * 0.22, z);
      });
      if (Math.floor(t * 12) !== painted) {
        painted = Math.floor(t * 12);
        trace(t, works);
      }
    },
  };
  show(null, false);
  anim.update(0);
  smoke[0].userData.propAnim = anim;
}
