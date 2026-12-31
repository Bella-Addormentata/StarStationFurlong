/**
 * ↪️ The PIPE BENDER: a table with a die at the player's left, that metal is pulled through, and a wheel in the middle, that it is bent around, four
 * of them one on the other. They are as whoever bends them has left them (machiningDoc.ts), for everybody to see; while the player is at work
 * themselves, they are as their own hand has them (bending.ts), and they look down on the table.
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AHEAD, BENDING, BENDS, LONG, WHEEL, bendAt, greenFor, readTube, tubeLine, tubeTo, type BendingHand, type OnTube, type Tube, type TubePart } from './bending';
import type { BuildCtx } from './furniture';
import { inMachine } from './loads';
import { partInfo, type MetalPart, type Spot } from './machining';
import { metalAt, setUpFor } from './machiningDoc';
import { unitsOf } from './cargo';
import { METAL, NONE, apart, asOverlay, lineOver, type Box, type LiveWork, type MetalTop } from './metalLook';

/** The table's top, and how large a cell is on it, m. */
const TABLE = 0.86;
const CELL = 0.02;
/** Where the mouth of the die is, and where a bend begins at the wheel. */
const DIE = { x: 0.6, z: 0.02 } as const;
const AT = { x: 0.33, z: 0.3 } as const;
/** How thick a tube is, and how far its color is from the others'. */
const THICK = 0.036;
const LOOKS: Readonly<Record<TubePart, { sides: number; color: number; raw: number }>> = {
  squaretube: { sides: 4, color: 0xb9c7d6, raw: 0x7e8b98 }, roundtube: { sides: 10, color: 0xe09a74, raw: 0xa65f3c },
};
const RUNS_S = 4;

const boxes = (list: readonly Box[]): THREE.BufferGeometry => mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));
const upright = (radius: number, high: number, x: number, y: number, z: number, sides = 32): THREE.BufferGeometry => new THREE.CylinderGeometry(radius, radius, high, sides).translate(x, y, z);
const isTube = (part: MetalPart | null): part is TubePart => part === 'squaretube' || part === 'roundtube';

/** A tube along that line, from where it is held: each place of it in the color that `tint` has for it. */
function sweep(line: readonly OnTube[], sides: number, tint: (i: number) => THREE.Color): THREE.BufferGeometry {
  const [at, colors, index]: [number[], number[], number[]] = [[], [], []];
  const r = (THICK / 2) * (sides === 4 ? Math.SQRT2 * 0.94 : 1);
  line.forEach(({ at: [x, y], way }, i) => {
    const { r: cr, g, b } = tint(i);
    const [nx, nz] = [Math.sin((way / 180) * Math.PI), -Math.cos((way / 180) * Math.PI)];
    for (let n = 0; n < sides; n++) {
      const turn = ((n + 0.5) / sides) * 2 * Math.PI;
      const [out, up] = [r * Math.cos(turn), r * Math.sin(turn)];
      // (Down on the table is towards the player, who is at −z, and to their right is −x.)
      at.push(-(x * CELL + nx * out), THICK / 2 + up, -(y * CELL + nz * out));
      colors.push(cr, g, b);
      const next = (n + 1) % sides;
      if (i > 0) index.push((i - 1) * sides + n, (i - 1) * sides + next, i * sides + n, i * sides + n, (i - 1) * sides + next, i * sides + next);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(index);
  // (Edges are to be seen on a square one.)
  const own = sides === 4 ? geometry.toNonIndexed() : geometry;
  own.computeVertexNormals();
  return own;
}

export function buildPipeBender({ itemId, m, flat, place, attach }: BuildCtx): void {
  const red = m(0x9c3f35, 0.5, 0.25);
  const dark = m(0x1f2733, 0.6, 0.45);
  const steel = m(0xaab4bf, 0.28, 0.8);
  const cream = m(0xd9cfb4, 0.55, 0.12);
  const amber = m(0xd4a84b, 0.45, 0.45);

  // The table on its two feet, with a shelf, and a rim around it.
  place(boxes([...[-1, 1].map((s): Box => [0.3, TABLE - 0.1, 0.76, s * 0.74, (TABLE - 0.1) / 2 + 0.03, 0.02]), [1.88, 0.08, 0.92, 0, TABLE - 0.05, 0]]), red, 0, 0, 0);
  place(boxes([
    ...[-1, 1].map((s): Box => [0.34, 0.04, 0.82, s * 0.74, 0.02, 0.02]), [1.2, 0.04, 0.56, 0, 0.26, 0.04],
    ...[-1, 1].map((s): Box => [1.9, 0.03, 0.02, 0, TABLE - 0.02, s * 0.465]), ...[-1, 1].map((s): Box => [0.02, 0.03, 0.94, s * 0.945, TABLE - 0.02, 0]),
  ]), dark, 0, 0, 0);
  place(boxes([[1.84, 0.012, 0.88, 0, TABLE - 0.006, 0]]), m(0x4c5864, 0.55, 0.45), 0, 0, 0);
  place(boxes([[0.24, 0.5, 0.014, 0.74, 0.42, -0.367], [0.24, 0.5, 0.014, -0.74, 0.42, -0.367]]), cream, 0, 0, 0);
  place(boxes([[0.016, 0.12, 0.018, 0.66, 0.44, -0.378], [0.016, 0.12, 0.018, -0.66, 0.44, -0.378]]), amber, 0, 0, 0);
  // (Tubes on the shelf, as many as fit.)
  place(mergeGeometries([0, 1, 2, 3, 4].map((i) => new THREE.CylinderGeometry(0.03, 0.03, 0.98, 12).rotateZ(Math.PI / 2).translate(0.02 * (i % 2), 0.31 + (i > 2 ? 0.054 : 0), -0.1 + (i % 3) * 0.066 + (i > 2 ? 0.033 : 0)))), steel, 0, 0, 0);
  const lamp = place(new THREE.BoxGeometry(0.03, 0.022, 0.012), flat(0x7be495), 0.84, TABLE - 0.05, -0.466);

  // The die: a block with a hole in it, bolted to the table.
  const pile = 4 * THICK;
  const die = new THREE.Group().add(
    ...[
      [boxes([[0.1, pile + 0.05, 0.05, DIE.x + 0.05, TABLE + (pile + 0.05) / 2, DIE.z + 0.052], [0.1, pile + 0.05, 0.05, DIE.x + 0.05, TABLE + (pile + 0.05) / 2, DIE.z - 0.052], [0.1, 0.05, 0.16, DIE.x + 0.05, TABLE + pile + 0.03, DIE.z]]), steel] as const,
      [boxes([[0.14, 0.02, 0.24, DIE.x + 0.05, TABLE + 0.01, DIE.z]]), dark] as const,
      [mergeGeometries([-1, 1].flatMap((s) => [0, 1].map((i) => upright(0.012, 0.03, DIE.x + 0.02 + i * 0.06, TABLE + 0.03, DIE.z + s * 0.1, 6)))), amber] as const,
    ].map(([geometry, material]) => new THREE.Mesh(geometry, material)),
  );
  attach(die);
  // The wheel, with an arm that goes round with the tube, and a stop that holds the other side of it.
  const [wx, wz] = [AT.x, AT.z - WHEEL * CELL];
  const wheel = new THREE.Group();
  wheel.position.set(wx, 0, wz);
  const rim = WHEEL * CELL - THICK / 2;
  const add = (to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.raycast = () => undefined;
    to.add(mesh);
    return mesh;
  };
  add(wheel, upright(rim, pile, 0, TABLE + pile / 2, 0), steel);
  add(wheel, mergeGeometries([upright(rim + 0.012, 0.01, 0, TABLE + pile + 0.005, 0), upright(rim + 0.012, 0.008, 0, TABLE + 0.004, 0)]), dark);
  add(wheel, mergeGeometries([upright(0.022, 0.05, 0, TABLE + pile + 0.03, 0, 6), ...[0, 1, 2].map((i) => upright(0.01, 0.012, 0.045 * Math.cos(i * 2.09), TABLE + pile + 0.012, 0.045 * Math.sin(i * 2.09), 10))]), amber);
  attach(wheel);
  const arm = new THREE.Group();
  arm.position.set(wx, 0, wz);
  // (Its roller is on the outside of the tube, beyond the wheel.)
  const outer = WHEEL * CELL + THICK / 2;
  add(arm, boxes([[0.05, 0.022, outer + 0.09, 0, TABLE + pile + 0.05, (outer + 0.05) / 2]]), dark);
  add(arm, upright(0.024, pile + 0.05, -0.035, TABLE + (pile + 0.05) / 2, outer + 0.026, 20), amber);
  attach(arm);
  const stop = new THREE.Group().add(
    new THREE.Mesh(boxes([[0.15, pile, 0.035, AT.x + 0.1, TABLE + pile / 2, AT.z + THICK / 2 + 0.019], [0.15, 0.03, 0.09, AT.x + 0.1, TABLE + pile + 0.014, AT.z + 0.02]]), dark),
  );
  attach(stop);

  // The metal: four on one another.
  const skin = m(0xffffff, 0.34, 0.55);
  skin.vertexColors = true;
  const layers = [0, 1, 2, 3].map((i) => {
    const mesh = place(new THREE.BufferGeometry(), skin, 0, TABLE + i * THICK, 0);
    mesh.raycast = () => undefined;
    mesh.frustumCulled = false;
    return apart(attach, mesh);
  });
  const each = layers.map((group) => group.children[0] as THREE.Mesh);
  const color = new THREE.Color();
  const draw = (geometry: THREE.BufferGeometry, x: number, z: number): void => {
    each[0].geometry.dispose();
    for (const mesh of each) {
      mesh.geometry = geometry;
      [mesh.position.x, mesh.position.z] = [x, z];
    }
  };
  /** As it is pulled: through the die, thin in places, and as it came on the other side of it. */
  const drawPulled = (part: TubePart, { out, thin }: Tube): void => {
    const { sides, color: clean, raw } = LOOKS[part];
    const line: OnTube[] = [];
    // (Two at each place where the color changes.)
    const rest = ((LONG - out) / LONG) * 14;
    const tints: number[] = [];
    if (rest > 0.2) for (const x of [-rest, -0.01]) { line.push({ at: [x, 0], way: 0 }); tints.push(raw); }
    for (let cell = 0; cell < out; cell++) {
      const tint = thin[cell] > 1 ? METAL.deep : thin[cell] > 0.5 ? 0xffe08a : clean;
      for (const x of [cell, Math.min(out, cell + 0.98)]) { line.push({ at: [x, 0], way: 0 }); tints.push(tint); }
    }
    draw(sweep(line, sides, (i) => color.setHex(tints[i])), DIE.x, DIE.z);
  };
  /** As it is bent, and red where it is folded. */
  const drawBent = (part: TubePart, tube: Tube, at: number, held: number): void => {
    const { sides, color: clean } = LOOKS[part];
    const line = tubeLine(part, tube, at, held);
    const far = (one: OnTube): number => Math.hypot(one.at[0], one.at[1] - WHEEL);
    const folded = tube.bent[at] > BENDS[part][at].to + 3.01;
    draw(sweep(line, sides, (i) => color.setHex(folded && far(line[i]) < WHEEL + 0.6 ? METAL.deep : clean)), AT.x, AT.z);
  };

  // What there is to follow: the line that the end is to be on, and from where to where it has to be swung.
  const up = new THREE.Vector3(0, 1, 0);
  const guide = (tint: number, order: number): THREE.Mesh => {
    const mesh = place(new THREE.BufferGeometry(), asOverlay(flat(tint)), 0, TABLE + pile + 0.002, 0);
    mesh.raycast = () => undefined;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    return mesh;
  };
  const [line, green] = [guide(0xffc24d, 5), guide(0x39e08a, 5)];
  const lit = apart(attach, line, green);
  let guided = '';
  const onTable = ([x, y]: Spot, from: { x: number; z: number }): THREE.Vector3 => new THREE.Vector3(from.x - x * CELL, 0, from.z - y * CELL);
  /** The end, bent so far: from the wheel to `far` along it. */
  const ray = (way: number, far: number): THREE.Vector3 => {
    const turn = (way / 180) * Math.PI;
    return onTable([WHEEL * Math.sin(turn) + far * Math.cos(turn), WHEEL * (1 - Math.cos(turn)) + far * Math.sin(turn)], AT);
  };
  const showGuide = (is: string, part: TubePart, at: number | null): void => {
    if (is === guided) return;
    guided = is;
    for (const mesh of [line, green]) mesh.geometry.dispose();
    if (at === null) {
      // Along the table, to where the end has to get.
      line.geometry = lineOver([[onTable([LONG, -4], DIE), onTable([LONG, 4], DIE)]], 0.01, up);
      // (The green goes along with the end: that is how far ahead of it the hand may be.)
      green.geometry = lineOver([-3, 3].map((y) => [onTable([0, y], DIE), onTable([AHEAD, y], DIE)]).concat([[onTable([AHEAD, -3], DIE), onTable([AHEAD, 3], DIE)]]), 0.012, up);
      return;
    }
    const [{ to }, wide] = [BENDS[part][at], greenFor(part, at)];
    const long = LONG - BENDS[part][at].at - (to / 180) * Math.PI * WHEEL;
    line.geometry = lineOver([[ray(to, 0), ray(to, long + 3)]], 0.005, up);
    const steps = Array.from({ length: 9 }, (_, i) => wide.from + ((wide.to - wide.from) * i) / 8);
    green.geometry = lineOver([steps.map((way) => ray(way, long - 1)), [ray(wide.from, long * 0.3), ray(wide.from, long - 1)], [ray(wide.to, long * 0.3), ray(wide.to, long - 1)]], 0.012, up);
  };

  const hit = place(new THREE.BoxGeometry(1.5, 0.28, 0.8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, TABLE + 0.13, 0);

  let [live, pointed]: [LiveWork | null, number] = [null, 0];
  let shown = '';
  let runs = 0;
  const [plane, spot, normal] = [new THREE.Plane(), new THREE.Vector3(), new THREE.Vector3()];
  const toWorld = (x: number, y: number, z: number): THREE.Vector3 => {
    hit.updateWorldMatrix(true, false);
    return hit.parent!.localToWorld(new THREE.Vector3(x, y, z));
  };
  const top = TABLE + pile;
  /** What it is set up for. */
  const partNow = (): TubePart => {
    const part = metalAt(itemId)?.job.part ?? setUpFor(itemId);
    return isTube(part) ? part : 'squaretube';
  };

  const handle: MetalTop = {
    itemId,
    spotAt(from) {
      if (!hit.parent) return null;
      hit.updateWorldMatrix(true, false);
      plane.setFromNormalAndCoplanarPoint(normal.set(0, 1, 0).transformDirection(hit.matrixWorld), toWorld(0, top, 0));
      if (!from.intersectPlane(plane, spot)) return null;
      const { x, z } = hit.parent.worldToLocal(spot);
      const zero = (live?.no ?? metalAt(itemId)?.stage.step ?? 0) > 0 ? AT : DIE;
      return [(zero.x - x) / CELL, (zero.z - z) / CELL];
    },
    setLive(to) {
      live = to;
      shown = '';
    },
    view(aspect, fov) {
      const half = Math.tan((fov / 2 / 180) * Math.PI);
      const far = Math.max(1.0 / 2 / half, 1.75 / 2 / half / Math.max(0.2, aspect)) * 1.08;
      return { eye: toWorld(0, top + far, -far * 0.2), look: toWorld(0, top, 0) };
    },
    pick: (from) => from.intersectObject(hit, false).length > 0,
    point(units) { pointed = units; },
    update(dt) {
      const on = metalAt(itemId);
      const part = partNow();
      const { of, takes } = partInfo(part);
      const units = on ? takes : Math.min(takes, unitsOf(inMachine(itemId), of) + pointed);
      const does = live && on ? BENDING[live.no].does : null;
      const hand = does ? live!.hand as BendingHand : null;
      const step = does ? live!.no : on?.stage.step ?? 0;
      const key = JSON.stringify([part, units, on && [on.stage.step, on.stage.metal], does, hand && [hand.held, hand.bend, hand.part, hand.flaws]]);
      if (key !== shown) {
        if (!hand && shown !== '') runs = RUNS_S;
        shown = key;
        layers.forEach((layer, i) => { layer.visible = i < units; });
        const tube = hand?.tube ?? (on ? readTube(on.stage.metal, part, on.stage.step) : tubeTo(part, 0));
        const at = hand?.bend ?? bendAt(part, tube);
        if (step > 0) drawBent(part, tube, at, hand?.held ?? tube.bent[at]);
        else if (units > 0) drawPulled(part, tube);
        const held = step > 0 ? hand?.held ?? tube.bent[at] : 0;
        arm.rotation.y = (-held / 180) * Math.PI;
        wheel.rotation.y = (-held / 180) * Math.PI;
        lit.visible = hand !== null;
        if (hand) showGuide(`${part} ${does === 'pull' ? null : at}`, part, does === 'pull' ? null : at);
        green.position.x = does === 'pull' ? -tube.out * CELL : 0;
      }
      runs = Math.max(0, runs - dt);
      const works = (live?.down ?? false) || (!live && runs > 0 && on !== null);
      lamp.scale.setScalar(works ? 1 : NONE);
      arm.visible = !live || does === 'bend';
    },
  };
  handle.update(0);
  hit.userData.propAnim = handle;
}
