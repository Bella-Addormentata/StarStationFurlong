/**
 * 🧊 The MILL: a column with a head over a table, and a vise on that with the block of metal in it. The metal is as whoever cuts it has left it
 * (machiningDoc.ts), for everybody to see; while the player is at work themselves, it is as their own hand has it (milling.ts), and the head is
 * out of their way: they look down on the block, and see only the cutter.
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { unitsOf } from './cargo';
import type { BuildCtx } from './furniture';
import { inMachine } from './loads';
import type { Spot } from './machining';
import { metalAt } from './machiningDoc';
import { METAL, NONE, apart, asOverlay, createChips, lineOver, type Box, type LiveWork, type MetalTop } from './metalLook';
import { CELLS, CUTTER, FLAT, GONE, HIGH, MILLING, PORTS, WIDE, WITHIN, fromLine, grooveCells, milledTo, newBillet, readMilled, type Milled, type MillingHand, type MillingKind } from './milling';

/** The table's top, and the block on it: a cell of that, its middle, its underside, and how high it is as it came, milled flat, and cut away, m. */
const TABLE = 0.96;
const CELL = 0.0034;
const AT = { x: 0, y: 1.035, z: -0.1 } as const;
const HEIGHTS = { rough: 0.052, flat: 0.048, gone: 0.004 } as const;
const RUNS_S = 4;

const boxes = (list: readonly Box[]): THREE.BufferGeometry => mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));
const upright = (radius: number, high: number, x: number, y: number, z: number, sides = 24): THREE.BufferGeometry => new THREE.CylinderGeometry(radius, radius, high, sides).translate(x, y, z);
/** Where a place of the block is, seen from its middle: across is to the player's right, and down towards them. */
const onBlock = ([x, y]: Spot): [x: number, z: number] => [(WIDE / 2 - x) * CELL, (HIGH / 2 - y) * CELL];

/** The line around both valves, and around the ports. */
function outlines(): THREE.Vector3[][] {
  const bodies = PORTS.filter((_, i) => i % 3 === 0).map(({ at: [bx, by] }) => Array.from({ length: 121 }, (_, i): THREE.Vector3 => {
    const turn = (i * 2 * Math.PI) / 120;
    let [near, far] = [0, 20];
    for (let n = 0; n < 24; n++) {
      const mid = (near + far) / 2;
      if (fromLine([bx + mid * Math.cos(turn), by + mid * Math.sin(turn)]) < 0) near = mid; else far = mid;
    }
    const [x, z] = onBlock([bx + near * Math.cos(turn), by + near * Math.sin(turn)]);
    return new THREE.Vector3(x, 0, z);
  }));
  return bodies;
}
const markLines = ({ at: [px, py], wide }: (typeof PORTS)[number]): THREE.Vector3[][] => {
  const to = (dx: number, dy: number): THREE.Vector3 => { const [x, z] = onBlock([px + dx, py + dy]); return new THREE.Vector3(x, 0, z); };
  return [
    Array.from({ length: 29 }, (_, i) => to(wide * Math.cos((i * Math.PI) / 14), wide * Math.sin((i * Math.PI) / 14))),
    [to(-wide * 0.6, 0), to(wide * 0.6, 0)], [to(0, -wide * 0.6), to(0, wide * 0.6)],
  ];
};

export function buildMill({ itemId, m, flat, place, attach }: BuildCtx): void {
  const green = m(0x3f6f62, 0.5, 0.25);
  const dark = m(0x1f2733, 0.6, 0.45);
  const steel = m(0xaab4bf, 0.32, 0.75);
  const cream = m(0xd9cfb4, 0.55, 0.12);
  const amber = m(0xd4a84b, 0.45, 0.45);

  // The foot, the column behind, and the knee that has the table.
  place(boxes([[0.7, 0.1, 0.86, 0, 0.05, 0.02], [0.36, 1.62, 0.3, 0, 0.86, 0.28], [0.3, 0.42, 0.34, 0, 0.66, -0.06]]), green, 0, 0, 0);
  place(boxes([[0.72, 0.03, 0.88, 0, 0.015, 0.02], [0.4, 0.05, 0.34, 0, 1.69, 0.27]]), dark, 0, 0, 0);
  place(boxes([[0.34, 0.05, 0.36, 0, 0.895, -0.08]]), dark, 0, 0, 0);
  place(boxes([[0.88, 0.05, 0.26, 0, TABLE - 0.025, -0.1]]), steel, 0, 0, 0);
  // (Its grooves, and a wheel at either end and one in front.)
  place(boxes([-0.05, 0.05].map((z): Box => [0.88, 0.004, 0.016, 0, TABLE, -0.1 + z * 1.7])), dark, 0, 0, 0);
  for (const s of [-1, 1]) {
    place(mergeGeometries([new THREE.TorusGeometry(0.05, 0.007, 8, 22), new THREE.BoxGeometry(0.1, 0.008, 0.008), new THREE.CylinderGeometry(0.012, 0.012, 0.05, 10).rotateX(Math.PI / 2)]).rotateY(Math.PI / 2), steel, s * 0.468, TABLE - 0.03, -0.1);
  }
  place(mergeGeometries([new THREE.TorusGeometry(0.06, 0.008, 8, 24), new THREE.BoxGeometry(0.12, 0.008, 0.008), new THREE.CylinderGeometry(0.014, 0.014, 0.05, 12).rotateX(Math.PI / 2)]), steel, 0, 0.72, -0.26);
  // The vise.
  const [half, deep] = [(WIDE * CELL) / 2, (HIGH * CELL) / 2];
  place(boxes([
    [half * 2 + 0.05, AT.y - TABLE, deep * 2 + 0.09, 0, (AT.y + TABLE) / 2, AT.z], [half * 2 + 0.03, 0.028, 0.034, 0, AT.y + 0.014, AT.z + deep + 0.02], [half * 2 + 0.03, 0.028, 0.034, 0, AT.y + 0.014, AT.z - deep - 0.02],
  ]), m(0x2f6f9f, 0.5, 0.45), 0, 0, 0);
  place(new THREE.CylinderGeometry(0.01, 0.01, 0.1, 10).rotateX(Math.PI / 2), steel, 0.02, AT.y - 0.03, AT.z - deep - 0.08);
  // A box with switches at the column's side, and its lamp.
  place(boxes([[0.05, 0.3, 0.2, 0.205, 1.4, 0.24]]), cream, 0, 0, 0);
  place(boxes([[0.014, 0.03, 0.03, 0.236, 1.48, 0.2]]), m(0xc23b2e, 0.4, 0.1), 0, 0, 0);
  const lamp = place(new THREE.BoxGeometry(0.012, 0.024, 0.024), flat(0x7be495), 0.234, 1.42, 0.2);

  // The head, which is out of the way of who is at work.
  const head = new THREE.Group();
  attach(head);
  const add = (to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.raycast = () => undefined;
    to.add(mesh);
    return mesh;
  };
  add(head, mergeGeometries([new THREE.BoxGeometry(0.22, 0.18, 0.5).translate(0, 1.6, 0.06), upright(0.095, 0.34, 0, 1.52, AT.z), upright(0.075, 0.16, 0, 1.77, AT.z)]), green);
  add(head, mergeGeometries([upright(0.1, 0.02, 0, 1.69, AT.z), upright(0.08, 0.02, 0, 1.86, AT.z)]), dark);
  add(head, mergeGeometries([upright(0.042, 0.1, 0, 1.31, AT.z), upright(0.024, 0.05, 0, 1.24, AT.z)]), steel);
  add(head, mergeGeometries([0, 1, 2].map((i) => new THREE.CylinderGeometry(0.006, 0.006, 0.16, 8).rotateZ(Math.PI / 2).translate(0.17, 0, 0).rotateX((i * 2 * Math.PI) / 3).translate(0, 1.46, AT.z))), steel);

  // What turns: a wide cutter for the top, a slim one, and a drill. The tip of each is at the middle, and it goes up from there.
  const spindle = new THREE.Group();
  attach(spindle);
  const bits = {} as Record<MillingKind, THREE.Group>;
  for (const kind of ['face', 'around', 'ports'] as const) {
    bits[kind] = new THREE.Group();
    spindle.add(bits[kind]);
  }
  const reach = (kind: MillingKind): number => CUTTER[kind] * CELL;
  add(bits.face, mergeGeometries([upright(reach('face') * 0.92, 0.014, 0, 0.012, 0), upright(0.009, 0.05, 0, 0.04, 0)]), m(0x3a4450, 0.45, 0.5));
  add(bits.face, mergeGeometries([0, 1, 2, 3, 4].map((i) => new THREE.BoxGeometry(0.007, 0.01, 0.006).translate(reach('face') - 0.004, 0.006, 0).rotateY((i * 2 * Math.PI) / 5))), amber);
  add(bits.around, upright(reach('around'), 0.05, 0, 0.025, 0, 16), steel);
  add(bits.around, mergeGeometries([0, 1].map((i) => new THREE.BoxGeometry(reach('around') * 2.04, 0.03, 0.0018).translate(0, 0.015, 0).rotateY((i * Math.PI) / 2))), dark);
  add(bits.ports, mergeGeometries([new THREE.ConeGeometry(0.0055, 0.008, 14).rotateX(Math.PI).translate(0, 0.004, 0), upright(0.0055, 0.06, 0, 0.038, 0, 14)]), amber);

  // The block, cell by cell.
  const metal = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL * 1.015, 1, CELL * 1.015).translate(0, 0.5, 0), m(0xffffff, 0.36, 0.5), CELLS);
  metal.setColorAt(0, new THREE.Color());
  metal.position.set(AT.x, AT.y, AT.z);
  metal.frustumCulled = false;
  metal.raycast = () => undefined;
  const inside = apart(attach, metal);
  const [matrix, color] = [new THREE.Matrix4(), new THREE.Color()];
  const drawn = new Uint8Array(CELLS).fill(255);
  const groove = new Uint8Array(CELLS);
  for (const cell of grooveCells()) groove[cell] = 1;
  /** Which look a cell has: as it is, and, where somebody cuts around, whether it has to go, or is too deep. */
  const drawCells = (cells: Uint8Array, around: boolean): void => {
    let any = false;
    for (let cell = 0; cell < CELLS; cell++) {
      const at: Spot = [(cell % WIDE) + 0.5, Math.floor(cell / WIDE) + 0.5];
      const deep = around && cells[cell] === GONE && fromLine(at) < -WITHIN;
      const is = cells[cell] + (deep ? 8 : 0) + (around && groove[cell] ? 16 : 0);
      if (is === drawn[cell]) continue;
      any = true;
      drawn[cell] = is;
      // (As it was cast it is uneven.)
      const uneven = ((cell * 7919) % 13) / 13;
      const high = cells[cell] === GONE ? HEIGHTS.gone : cells[cell] === FLAT ? HEIGHTS.flat : HEIGHTS.rough + uneven * 0.0022;
      const [x, z] = onBlock(at);
      metal.setMatrixAt(cell, matrix.makeScale(1, high, 1).setPosition(x, 0, z));
      color.setHex(deep ? METAL.deep : cells[cell] === GONE ? 0x5a4a3a : cells[cell] === FLAT ? METAL.bright : METAL.rough);
      if (cells[cell] === 0) color.multiplyScalar(0.85 + uneven * 0.25);
      else if (around && groove[cell] && cells[cell] === FLAT) color.multiplyScalar(0.72);
      metal.setColorAt(cell, color);
    }
    if (!any) return;
    metal.instanceMatrix.needsUpdate = true;
    metal.instanceColor!.needsUpdate = true;
  };
  // Its ports, as holes, and as marks for who is to drill them.
  const top = AT.y + HEIGHTS.flat;
  const holes = PORTS.map(({ at, wide }) => {
    const [x, z] = onBlock(at);
    const hole = place(new THREE.CylinderGeometry(wide * CELL, wide * CELL, 0.001, 20), flat(0x11151b), x, top + 0.0008, AT.z + z);
    hole.raycast = () => undefined;
    return apart(attach, hole);
  });
  const overlay = (lines: THREE.Vector3[][], wide: number, tint = 0xffc24d): THREE.Group => {
    const mesh = place(lineOver(lines, wide, new THREE.Vector3(0, 1, 0)), asOverlay(flat(tint)), AT.x, top + 0.001, AT.z);
    mesh.raycast = () => undefined;
    mesh.renderOrder = 5;
    return apart(attach, mesh);
  };
  const line = overlay(outlines(), 0.0016);
  const marks = PORTS.map((port) => overlay(markLines(port), 0.0014));

  const chips = createChips(m(0xdfe6ec, 0.3, 0.7));
  attach(chips.mesh);
  const hit = place(new THREE.BoxGeometry(0.4, 0.3, 0.32), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), AT.x, AT.y + 0.05, AT.z);

  let [live, pointed]: [LiveWork | null, number] = [null, 0];
  let shown = '';
  let [runs, turn] = [0, 0];
  const [plane, spot, normal] = [new THREE.Plane(), new THREE.Vector3(), new THREE.Vector3()];
  const toWorld = (x: number, y: number, z: number): THREE.Vector3 => {
    hit.updateWorldMatrix(true, false);
    return hit.parent!.localToWorld(new THREE.Vector3(x, y, z));
  };

  const handle: MetalTop = {
    itemId,
    spotAt(ray) {
      if (!hit.parent) return null;
      hit.updateWorldMatrix(true, false);
      plane.setFromNormalAndCoplanarPoint(normal.set(0, 1, 0).transformDirection(hit.matrixWorld), toWorld(0, top, 0));
      if (!ray.intersectPlane(plane, spot)) return null;
      const { x, z } = hit.parent.worldToLocal(spot);
      return [WIDE / 2 - (x - AT.x) / CELL, HIGH / 2 - (z - AT.z) / CELL];
    },
    setLive(to) {
      live = to;
      shown = '';
    },
    view(aspect, fov) {
      const half = Math.tan((fov / 2 / 180) * Math.PI);
      const far = Math.max((HIGH * CELL + 0.09) / 2 / half, (WIDE * CELL + 0.07) / 2 / half / Math.max(0.2, aspect)) * 1.12;
      const z = AT.z + far * 0.04;
      return { eye: toWorld(AT.x, top + far, z - far * 0.22), look: toWorld(AT.x, top, z) };
    },
    pick: (ray) => ray.intersectObject(hit, false).length > 0,
    point(units) { pointed = units; },
    update(dt) {
      const on = metalAt(itemId);
      const is = on ? [on.stage.step, on.stage.metal] as const : unitsOf(inMachine(itemId), 'block') + pointed > 0 ? [0, null] as const : null;
      const does = live && on ? MILLING[live.no].does : null;
      const hand = does ? live!.hand as MillingHand : null;
      const key = JSON.stringify([is, does]);
      if (hand || key !== shown) {
        if (key !== shown && shown !== '') runs = RUNS_S;
        shown = key;
        inside.visible = is !== null;
        const now: Milled = hand?.milled ?? (!is ? newBillet() : is[1] === null ? newBillet() : is[1] === '' ? milledTo(is[0]) : readMilled(is[1], is[0]));
        if (is) drawCells(now.cells, does === 'around');
        holes.forEach((hole, i) => { hole.visible = is !== null && now.ports[i]; });
        line.visible = does === 'around';
        marks.forEach((mark, i) => { mark.visible = does === 'ports' && !now.ports[i]; });
      }
      runs = Math.max(0, runs - dt);
      const works = (live?.down ?? false) || (!live && runs > 0 && on !== null);
      if (works) turn += dt * 26;
      lamp.scale.setScalar(works ? 1 : NONE);
      head.visible = !live;
      const kind = does ?? MILLING[Math.min(MILLING.length - 1, on?.stage.step ?? 0)].does;
      for (const [one, bit] of Object.entries(bits)) bit.visible = one === kind;
      const at = hand?.tool.at;
      const [x, z] = at ? onBlock(at) : [0, 0];
      // In the metal, over it, or up at the head.
      const low = live?.down ? (kind === 'around' ? AT.y + HEIGHTS.gone : kind === 'ports' ? top + 0.004 - 0.03 * (hand?.deep ?? 0) : top - 0.001) : top + 0.012;
      spindle.position.set(AT.x + x, at ? low : 1.18, AT.z + z);
      spindle.rotation.y = turn % (2 * Math.PI);
      const cuts = hand?.tool.cuts ?? 0;
      chips.step(dt, cuts > 0.02 ? spot.set(AT.x + x, top + 0.004, AT.z + z) : null, 0.3 + 0.7 * cuts);
    },
  };
  handle.update(0);
  hit.userData.propAnim = handle;
}
