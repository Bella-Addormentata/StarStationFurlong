/**
 * 📜 The SHEET ROLLER: a long bed with a bridge over it, that runs from one end to the other and has a heavy roll under it. The hull plates on the
 * bed are as whoever rolls them has left them (machiningDoc.ts), for everybody to see: dark where they are too thick, and green where they are
 * right. While the player is at work themselves, they are as their own hand has them (rolling.ts), and the bridge is out of their way: they look
 * down on the metal, and see only the roll, or the shear.
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildCtx } from './furniture';
import { inMachine } from './loads';
import { partInfo, type Spot } from './machining';
import { metalAt } from './machiningDoc';
import { unitsOf } from './cargo';
import { METAL, NONE, apart, asOverlay, lineOver, type Box, type LiveWork, type MetalTop } from './metalLook';
import { CELLS, HIGH, MARKS, RIGHT, ROLL, ROLLING, TOO_THIN, WIDE, newPlates, readRolled, rolledTo, type Rolled, type RollingHand } from './rolling';

/** The bed's top, a cell of the metal on it, and how high that is where it is as thick as it comes, and where it is right, m. */
const BED = 0.86;
const CELL = 0.0245;
const HEIGHTS = { thick: 0.034, right: 0.012 } as const;
/** How thick the roll is, and the rails that the bridge runs on. */
const ROLL_R = 0.05;
const RAIL_Z = 0.4;
const RUNS_S = 4;

const boxes = (list: readonly Box[]): THREE.BufferGeometry => mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));
/** Where a place of the metal is: across is to the player's right, and down towards them. */
const onBed = ([x, y]: Spot): [x: number, z: number] => [(WIDE / 2 - x) * CELL, (HIGH / 2 - y) * CELL];

export function buildSheetRoller({ itemId, m, flat, place, attach }: BuildCtx): void {
  const blue = m(0x35608f, 0.5, 0.25);
  const dark = m(0x1f2733, 0.6, 0.45);
  const steel = m(0xaab4bf, 0.28, 0.8);
  const cream = m(0xd9cfb4, 0.55, 0.12);
  const amber = m(0xd4a84b, 0.45, 0.45);

  // Its legs, with a shelf between them, the bed, and a rail along the front and the back.
  place(boxes([
    ...[-1, 1].map((s): Box => [0.34, BED - 0.12, 0.8, s * 0.72, (BED - 0.12) / 2 + 0.04, 0]), [1.86, 0.09, 0.84, 0, BED - 0.055, 0],
  ]), blue, 0, 0, 0);
  place(boxes([
    ...[-1, 1].map((s): Box => [0.38, 0.04, 0.84, s * 0.72, 0.02, 0]), [1.12, 0.04, 0.6, 0, 0.24, 0.02],
    ...[-1, 1].map((s): Box => [1.88, 0.02, 0.05, 0, BED + 0.004, s * RAIL_Z]),
  ]), dark, 0, 0, 0);
  place(boxes([[1.5, 0.012, 0.68, 0, BED - 0.006, 0]]), m(0x59646f, 0.5, 0.5), 0, 0, 0);
  // (Drawers in one leg, a door in the other, and plates on the shelf.)
  place(boxes([...[0, 1, 2].map((i): Box => [0.28, 0.17, 0.014, 0.72, 0.2 + i * 0.2, -0.407]), [0.28, 0.56, 0.014, -0.72, 0.4, -0.407]]), cream, 0, 0, 0);
  place(boxes([...[0, 1, 2].map((i): Box => [0.13, 0.016, 0.018, 0.72, 0.25 + i * 0.2, -0.418]), [0.016, 0.13, 0.018, -0.62, 0.42, -0.418]]), amber, 0, 0, 0);
  place(boxes([0, 1, 2].map((i): Box => [0.8 - i * 0.05, 0.018, 0.46, 0.02 * i, 0.27 + i * 0.022, 0])), steel, 0, 0, 0);
  const lamp = place(new THREE.BoxGeometry(0.03, 0.022, 0.012), flat(0x7be495), 0.84, BED - 0.055, -0.425);

  // The bridge: a post on either rail, a beam from one to the other, and a wheel to turn.
  const add = (to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.raycast = () => undefined;
    to.add(mesh);
    return mesh;
  };
  const bridge = new THREE.Group();
  attach(bridge);
  const post = 0.36;
  add(bridge, boxes([...[-1, 1].map((s): Box => [0.17, post, 0.07, 0, BED + 0.02 + post / 2, s * RAIL_Z]), [0.19, 0.12, 0.87, 0, BED + 0.02 + post, 0]]), blue);
  add(bridge, boxes([...[-1, 1].map((s): Box => [0.22, 0.05, 0.09, 0, BED + 0.035, s * RAIL_Z]), [0.12, 0.012, 0.8, 0, BED + 0.086 + post, 0]]), dark);
  add(bridge, boxes([-3, -1, 1, 3].map((i): Box => [0.195, 0.03, 0.05, 0, BED + 0.02 + post, i * 0.11])), amber);
  const wheel = add(bridge, mergeGeometries([
    new THREE.TorusGeometry(0.13, 0.011, 10, 30), new THREE.BoxGeometry(0.25, 0.014, 0.012), new THREE.BoxGeometry(0.014, 0.25, 0.012), new THREE.CylinderGeometry(0.028, 0.028, 0.04, 16).rotateX(Math.PI / 2),
    new THREE.CylinderGeometry(0.012, 0.012, 0.05, 10).rotateX(Math.PI / 2).translate(0.13, 0, -0.025),
  ]), steel);
  wheel.position.set(0, BED + post * 0.62, -RAIL_Z - 0.047);

  // The carriage under it, that goes to and fro along the beam: with the roll, or with the shear.
  const across = 2 * ROLL.across * CELL;
  const heads = { roll: new THREE.Group(), cut: new THREE.Group() };
  const forks = new THREE.Group();
  attach(forks);
  add(forks, boxes([[0.12, 0.05, across + 0.07, 0, BED + post - 0.05, 0], ...[-1, 1].map((s): Box => [0.05, post - 0.13, 0.022, 0, BED + (post - 0.13) / 2 + 0.07, s * (across / 2 + 0.02)])]), dark);
  attach(heads.roll);
  attach(heads.cut);
  const [rolls, blade] = [new THREE.Group(), new THREE.Group()];
  heads.roll.add(rolls);
  heads.cut.add(blade);
  add(rolls, new THREE.CylinderGeometry(ROLL_R, ROLL_R, across, 32).rotateX(Math.PI / 2), steel);
  add(rolls, mergeGeometries([-1, 1].map((s) => new THREE.CylinderGeometry(ROLL_R * 1.04, ROLL_R * 1.04, 0.012, 32).rotateX(Math.PI / 2).translate(0, 0, s * (across / 2 - 0.02)))), amber);
  // (Marks on it, by which one sees it turn.)
  add(rolls, boxes([0, 1, 2, 3].map((i): Box => { const turn = (i * Math.PI) / 2; return [0.01 + 0.002, 0.01 + 0.002, across * 0.72, ROLL_R * Math.cos(turn) * 0.99, ROLL_R * Math.sin(turn) * 0.99, 0]; })), dark);
  add(heads.roll, new THREE.CylinderGeometry(0.014, 0.014, across + 0.08, 12).rotateX(Math.PI / 2), dark);
  add(blade, new THREE.CylinderGeometry(0.042, 0.042, 0.004, 30).rotateZ(Math.PI / 2), steel);
  add(blade, boxes([[0.009, 0.05, 0.008, 0, 0, 0], [0.009, 0.008, 0.05, 0, 0, 0]]), amber);
  add(heads.cut, new THREE.CylinderGeometry(0.01, 0.01, 0.05, 12).rotateZ(Math.PI / 2), dark);
  add(heads.cut, boxes([-1, 1].map((s): Box => [0.012, 0.035, 0.1, s * 0.026, 0.02, 0])), blue);

  // The metal, cell by cell.
  // (Its sides take the light as its top does, or every little step from one cell to the next is a dark scratch.)
  const cellShape = new THREE.BoxGeometry(CELL, 1, CELL).translate(0, 0.5, 0);
  const up = cellShape.getAttribute('normal');
  for (let i = 0; i < up.count; i++) up.setXYZ(i, 0, 1, 0);
  const metal = new THREE.InstancedMesh(cellShape, m(0xffffff, 0.32, 0.5), CELLS);
  metal.setColorAt(0, new THREE.Color());
  metal.position.set(0, BED, 0);
  metal.frustumCulled = false;
  metal.raycast = () => undefined;
  const inside = apart(attach, metal);
  const [matrix, color, other] = [new THREE.Matrix4(), new THREE.Color(), new THREE.Color()];
  const drawn = new Float32Array(CELLS).fill(NaN);
  /** `share`: how much of it lies there; `shows`: with the colors that tell whoever rolls it where it is right. */
  const drawCells = ({ thick }: Rolled, share: number, shows: boolean): void => {
    let any = false;
    for (let cell = 0; cell < CELLS; cell++) {
      const x = cell % WIDE;
      const there = x < share * WIDE;
      const is = there ? Math.round(thick[cell] * 60) + (shows ? 1000 : 0) : -9999;
      if (is === drawn[cell]) continue;
      any = true;
      drawn[cell] = is;
      const by = thick[cell];
      // (As they come there is a gap from one plate to the next.)
      const high = there ? HEIGHTS.right + (HEIGHTS.thick - HEIGHTS.right) * Math.max(-0.5, by) : NONE;
      const [px, pz] = onBed([x + 0.5, Math.floor(cell / WIDE) + 0.5]);
      metal.setMatrixAt(cell, matrix.makeScale(there ? 1 : NONE, high, there ? 1 : NONE).setPosition(px, 0, pz));
      if (by > RIGHT) color.setHex(METAL.bright).lerp(other.setHex(0x4a5663), Math.min(1, 0.35 + 0.75 * by));
      else if (!shows) color.setHex(METAL.bright);
      else if (by < TOO_THIN) color.setHex(METAL.deep);
      else color.setHex(METAL.good).lerp(other.setHex(0xffe08a), Math.min(1, Math.max(0, -by / -TOO_THIN)));
      metal.setColorAt(cell, color);
    }
    if (!any) return;
    metal.instanceMatrix.needsUpdate = true;
    metal.instanceColor!.needsUpdate = true;
  };

  // Where it is cut: a seam for as far as it is, and a mark for the rest.
  const top = BED + HEIGHTS.right;
  const long = HIGH * CELL;
  const seams = MARKS.map((mark) => {
    const seam = place(new THREE.BoxGeometry(0.014, 0.002, 1), flat(0x11151b), onBed([mark, 0])[0], top + 0.0006, 0);
    seam.raycast = () => undefined;
    return seam;
  });
  const cuts = apart(attach, ...seams);
  const light = asOverlay(flat(0xffc24d));
  const marks = MARKS.map((mark) => {
    const line = place(lineOver([[0, HIGH].map((y) => { const [x, z] = onBed([mark, y]); return new THREE.Vector3(x, 0, z); })], 0.006, new THREE.Vector3(0, 1, 0)), light, 0, top + 0.001, 0);
    line.raycast = () => undefined;
    line.renderOrder = 5;
    return apart(attach, line);
  });
  const showCuts = (cut: Rolled['cut']): void => seams.forEach((seam, i) => {
    // (From the first cell of it that is cut to the last.)
    const [from, to] = [cut[i].indexOf(1), cut[i].lastIndexOf(1) + 1];
    seam.scale.z = from < 0 ? NONE : ((to - from) / HIGH) * long;
    seam.position.z = from < 0 ? 0 : onBed([0, (from + to) / 2])[1];
  });

  const hit = place(new THREE.BoxGeometry(1.5, 0.3, 0.72), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, BED + 0.14, 0);

  let [live, pointed]: [LiveWork | null, number] = [null, 0];
  let shown = '';
  let [runs, goes, was] = [0, 0, null as Spot | null];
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
      return [WIDE / 2 - x / CELL, HIGH / 2 - z / CELL];
    },
    setLive(to) {
      live = to;
      shown = '';
      was = null;
    },
    view(aspect, fov) {
      const half = Math.tan((fov / 2 / 180) * Math.PI);
      const far = Math.max((long + 0.3) / 2 / half, (WIDE * CELL + 0.2) / 2 / half / Math.max(0.2, aspect)) * 1.1;
      return { eye: toWorld(0, top + far, -far * 0.2), look: toWorld(0, top, far * 0.02) };
    },
    pick: (ray) => ray.intersectObject(hit, false).length > 0,
    point(units) { pointed = units; },
    update(dt) {
      const on = metalAt(itemId);
      const { takes } = partInfo('panel');
      const units = on ? takes : Math.min(takes, unitsOf(inMachine(itemId), 'plate') + pointed);
      const does = live && on ? ROLLING[live.no].does : null;
      const hand = does ? live!.hand as RollingHand : null;
      const key = JSON.stringify([units, on && [on.stage.step, on.stage.metal], does]);
      if (hand || key !== shown) {
        if (key !== shown && shown !== '') runs = RUNS_S;
        shown = key;
        inside.visible = units > 0;
        const now = hand?.rolled ?? (!on ? newPlates() : on.stage.metal === '' ? rolledTo(on.stage.step) : readRolled(on.stage.metal, on.stage.step));
        if (units > 0) drawCells(now, units / takes, on !== null && on.stage.step === 0);
        cuts.visible = on !== null && on.stage.step > 0;
        if (cuts.visible) showCuts(now.cut);
        // (One that is cut is no mark any more.)
        marks.forEach((mark, i) => { mark.visible = does === 'cut' && now.cut[i].includes(0); });
      }
      runs = Math.max(0, runs - dt);
      const works = (live?.down ?? false) || (!live && runs > 0 && on !== null);
      lamp.scale.setScalar(works ? 1 : NONE);
      bridge.visible = !live;
      forks.visible = !live;
      const kind = does ?? (on && on.stage.step > 0 ? 'cut' : 'roll');
      for (const [one, head] of Object.entries(heads)) head.visible = one === kind;
      const at = hand?.tool.at;
      // Over the metal, or on it; with nobody there the bridge is at the end of the bed.
      const [x, z] = at ? onBed(at) : [(WIDE / 2) * CELL + 0.09, 0];
      const low = live?.down ? 0 : 0.02;
      if (at && was) goes += kind === 'roll' ? (at[0] - was[0]) * CELL / ROLL_R : (at[1] - was[1]) * CELL / 0.042;
      was = at ?? null;
      bridge.position.x = x;
      forks.position.set(x, 0, z);
      heads.roll.position.set(x, top + ROLL_R + low, z);
      heads.cut.position.set(x, top + 0.036 + low, z);
      rolls.rotation.z = goes % (2 * Math.PI);
      blade.rotation.x = goes % (2 * Math.PI);
      wheel.rotation.z = goes % (2 * Math.PI);
    },
  };
  handle.update(0);
  hit.userData.propAnim = handle;
}
