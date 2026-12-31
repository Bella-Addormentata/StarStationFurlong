/**
 * 🌀 The LATHE: a headstock with its chuck at the player's left, a long bed, a carriage with the tool on it, and a tailstock at the other end.
 * The metal in the chuck is as whoever cuts it has left it (machiningDoc.ts), for everybody to see; while the player is at work themselves, it
 * is as their own hand has it (turning.ts).
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { unitsOf } from './cargo';
import type { BuildCtx } from './furniture';
import { inMachine } from './loads';
import { partInfo } from './machining';
import { metalAt, setUpFor } from './machiningDoc';
import { NONE, apart, asOverlay, createChips, lineOver, type Box, type LiveWork, type MetalTop } from './metalLook';
import { LONG, PLACES, TURNING, newBlock, placeAt, readTurned, turnedTo, type TurnedPart, type TurningHand, type TurningKind } from './turning';
import { createTurnedShape } from './turnedLook';

/** The bed's top, the axis that the work turns about, and the face of the chuck, m. */
const BED = 0.9;
const AXIS = { y: 1.1, z: -0.05 } as const;
const CHUCK = 0.4;
/** Half the thickness of a block that something is made of, m: an engine bell is larger. */
const SIZE: Readonly<Record<TurnedPart, number>> = { nozzle: 0.085, cylinder: 0.085, bell: 0.128, ring: 0.1 };
/** How long the chuck goes on turning for those who look on. */
const RUNS_S = 4;

const boxes = (list: readonly Box[]): THREE.BufferGeometry => mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));
const along = (radius: number, long: number, x: number, sides = 28): THREE.BufferGeometry => new THREE.CylinderGeometry(radius, radius, long, sides).rotateZ(Math.PI / 2).translate(x, 0, 0);
const isTurned = (part: unknown): part is TurnedPart => part === 'nozzle' || part === 'bell' || part === 'cylinder' || part === 'ring';

export function buildLathe({ itemId, m, flat, place, attach }: BuildCtx): void {
  const green = m(0x3f6f62, 0.5, 0.25);
  const dark = m(0x1f2733, 0.6, 0.45);
  const steel = m(0xaab4bf, 0.32, 0.75);
  const cream = m(0xd9cfb4, 0.55, 0.12);
  const amber = m(0xd4a84b, 0.45, 0.45);

  // Two cabinets under it, a tray for the chips, and the bed with its rails.
  place(boxes([[0.46, 0.74, 0.66, 0.72, 0.4, 0.06], [0.4, 0.74, 0.62, -0.74, 0.4, 0.06]]), green, 0, 0, 0);
  place(boxes([[0.48, 0.05, 0.68, 0.72, 0.025, 0.06], [0.42, 0.05, 0.64, -0.74, 0.025, 0.06], [1.92, 0.03, 0.74, 0, 0.775, 0.0], [1.92, 0.05, 0.015, 0, 0.8, -0.37], ...[-1, 1].map((s): Box => [0.015, 0.05, 0.74, s * 0.955, 0.8, 0])]), dark, 0, 0, 0);
  place(boxes([[1.86, 0.1, 0.26, 0, BED - 0.06, 0.02]]), green, 0, 0, 0);
  place(boxes([[1.86, 0.022, 0.05, 0, BED, -0.09], [1.86, 0.022, 0.05, 0, BED, 0.13]]), steel, 0, 0, 0);
  // Drawers in the left one, and a door in the other.
  place(boxes([...[0, 1, 2].map((i): Box => [0.38, 0.19, 0.015, 0.72, 0.2 + i * 0.21, -0.276]), [0.32, 0.6, 0.015, -0.74, 0.4, -0.256]]), cream, 0, 0, 0);
  place(boxes([...[0, 1, 2].map((i): Box => [0.16, 0.018, 0.02, 0.72, 0.26 + i * 0.21, -0.288]), [0.018, 0.14, 0.02, -0.62, 0.42, -0.268]]), amber, 0, 0, 0);

  // The headstock, with its levers, its plate and a lamp.
  place(boxes([[0.42, 0.42, 0.44, 0.72, BED + 0.21, 0.04]]), green, 0, 0, 0);
  place(boxes([[0.43, 0.02, 0.45, 0.72, BED + 0.425, 0.04]]), dark, 0, 0, 0);
  place(boxes([[0.2, 0.12, 0.012, 0.76, BED + 0.3, -0.184]]), cream, 0, 0, 0);
  place(boxes([0, 1, 2].map((i): Box => [0.15, 0.012, 0.004, 0.76, BED + 0.335 - i * 0.032, -0.191])), dark, 0, 0, 0);
  for (const [x, turn] of [[0.84, 0.4], [0.74, -0.3], [0.64, 0.15]] as const) {
    place(mergeGeometries([new THREE.CylinderGeometry(0.026, 0.026, 0.03, 16).rotateX(Math.PI / 2), new THREE.CylinderGeometry(0.007, 0.007, 0.11, 8).translate(0, 0.055, -0.02)]).rotateZ(turn), steel, x, BED + 0.13, -0.19);
    place(new THREE.SphereGeometry(0.014, 12, 8).translate(0, 0.115, -0.02).rotateZ(turn), m(0xc23b2e, 0.4, 0.1), x, BED + 0.13, -0.19);
  }
  const lamp = place(new THREE.BoxGeometry(0.022, 0.022, 0.01), flat(0x7be495), 0.9, BED + 0.36, -0.186);

  // The chuck, that turns, with three jaws.
  const chuck = new THREE.Group();
  chuck.position.set(CHUCK, AXIS.y, AXIS.z);
  attach(chuck);
  const add = (to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.raycast = () => undefined;
    to.add(mesh);
    return mesh;
  };
  add(chuck, mergeGeometries([along(0.15, 0.07, 0.065), along(0.07, 0.06, 0.12)]), steel);
  add(chuck, along(0.153, 0.012, 0.06), dark);
  const jaws = [0, 1, 2].map((i) => {
    const jaw = new THREE.Group();
    jaw.rotation.x = (i * 2 * Math.PI) / 3 + Math.PI / 3;
    const mesh = add(jaw, boxes([[0.05, 0.075, 0.036, 0.01, 0.0375, 0], [0.026, 0.035, 0.036, 0.025, 0.09, 0]]), dark);
    chuck.add(jaw);
    return mesh;
  });

  // The metal.
  const look = m(0xffffff, 0.34, 0.55);
  look.vertexColors = true;
  look.side = THREE.DoubleSide;
  const shape = createTurnedShape();
  const work = place(shape.geometry, look, CHUCK, AXIS.y, AXIS.z);
  const inside = apart(attach, work);
  work.raycast = () => undefined;
  work.frustumCulled = false;

  // The carriage, with the cross slide on it, that has the tool; and the tailstock.
  const carriage = new THREE.Group();
  attach(carriage);
  add(carriage, boxes([[0.24, 0.05, 0.42, 0, BED + 0.035, 0.0], [0.24, 0.16, 0.04, 0, BED - 0.06, -0.2]]), green);
  add(carriage, mergeGeometries([new THREE.TorusGeometry(0.055, 0.008, 8, 24), new THREE.CylinderGeometry(0.014, 0.014, 0.03, 12).rotateX(Math.PI / 2), new THREE.BoxGeometry(0.11, 0.008, 0.008), new THREE.CylinderGeometry(0.006, 0.006, 0.04, 8).rotateX(Math.PI / 2).translate(0.055, 0, -0.02)]).translate(0.05, BED - 0.06, -0.24), steel);
  const slide = new THREE.Group();
  carriage.add(slide);
  add(slide, boxes([[0.13, 0.04, 0.2, 0, BED + 0.08, -0.12]]), dark);
  const holders = {} as Record<Exclude<TurningKind, 'drill'>, THREE.Group>;
  for (const kind of ['turn', 'bore', 'roll'] as const) {
    holders[kind] = new THREE.Group();
    slide.add(holders[kind]);
    add(holders[kind], boxes([[0.075, AXIS.y - BED - 0.075, 0.075, kind === 'bore' ? -0.25 : 0, (AXIS.y + BED + 0.125) / 2, -0.14]]), steel);
  }
  // (The tip of each is at the middle of the slide, at the height of the axis, and the rest of it lies towards the player.)
  add(holders.turn, boxes([[0.022, 0.018, 0.12, 0, AXIS.y - 0.012, -0.075]]), dark);
  add(holders.turn, new THREE.CylinderGeometry(0.0145, 0.0145, 0.008, 3).scale(0.75, 1, 1).translate(0, AXIS.y, -0.0145), amber);
  add(holders.bore, along(0.0075, 0.25, -0.125, 12).translate(0, AXIS.y, 0.009), dark);
  add(holders.bore, new THREE.CylinderGeometry(0.009, 0.009, 0.006, 3).scale(0.8, 1, 1).translate(0, AXIS.y, 0.004), amber);
  add(holders.roll, mergeGeometries([new THREE.TorusGeometry(0.022, 0.012, 10, 26).translate(0, AXIS.y, -0.034), new THREE.CylinderGeometry(0.022, 0.022, 0.016, 22).rotateX(Math.PI / 2).translate(0, AXIS.y, -0.034)]).translate(0, 0, 0), amber);
  add(holders.roll, boxes([[0.05, 0.02, 0.07, 0, AXIS.y - 0.03, -0.075]]), dark);

  const tail = new THREE.Group();
  attach(tail);
  add(tail, boxes([[0.2, 0.05, 0.3, -0.24, BED + 0.035, 0.02], [0.16, 0.2, 0.16, -0.24, BED + 0.15, AXIS.z + 0.02]]), green);
  add(tail, mergeGeometries([along(0.042, 0.22, -0.24, 20), along(0.03, 0.05, -0.12, 20)]).translate(0, AXIS.y, AXIS.z), steel);
  add(tail, mergeGeometries([new THREE.TorusGeometry(0.06, 0.008, 8, 24).rotateY(Math.PI / 2), new THREE.BoxGeometry(0.008, 0.12, 0.008)]).translate(-0.37, AXIS.y, AXIS.z), steel);
  // (Its tip is at 0. It is as thick as the hole is.)
  const drill = add(tail, mergeGeometries([along(1, 0.24, -0.13, 18), new THREE.ConeGeometry(1, 0.01, 18).rotateZ(-Math.PI / 2).translate(-0.005, 0, 0)]), m(0x6d7986, 0.35, 0.8));
  drill.position.set(0, AXIS.y, AXIS.z);

  // The line to follow, the chips that fly, and what there is to click on.
  const light = asOverlay(flat(0xffc24d));
  const line = place(new THREE.BufferGeometry(), light, CHUCK, AXIS.y, AXIS.z);
  line.raycast = () => undefined;
  line.frustumCulled = false;
  line.renderOrder = 5;
  const lit = apart(attach, line);
  const chips = createChips(m(0xdfe6ec, 0.3, 0.7));
  attach(chips.mesh);
  const hit = place(new THREE.BoxGeometry(0.62, 0.36, 0.4), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0.18, AXIS.y, AXIS.z);

  let [live, pointed]: [LiveWork | null, number] = [null, 0];
  let [shown, lined] = ['', ''];
  let runs = 0;
  let turn = 0;
  const [plane, spot, normal] = [new THREE.Plane(), new THREE.Vector3(), new THREE.Vector3()];

  /** What it is set up for, and how far that is. */
  const now = (): { part: TurnedPart; no: number; metal: string | null; share: number } | null => {
    const on = metalAt(itemId);
    if (on && isTurned(on.job.part)) return { part: on.job.part, no: on.stage.step, metal: on.stage.metal, share: 1 };
    const told = setUpFor(itemId);
    const part = isTurned(told) ? told : 'nozzle';
    const units = Math.min(partInfo(part).blocks, unitsOf(inMachine(itemId), 'block') + pointed);
    return units > 0 ? { part, no: 0, metal: null, share: units / partInfo(part).blocks } : null;
  };
  const toWorld = (x: number, y: number, z: number): THREE.Vector3 => {
    hit.updateWorldMatrix(true, false);
    return hit.parent!.localToWorld(new THREE.Vector3(x, y, z));
  };
  const sizeNow = (): number => SIZE[now()?.part ?? 'nozzle'];

  const showLine = (part: TurnedPart, no: number | null): void => {
    const is = `${part} ${no}`;
    if (is === lined) return;
    lined = is;
    lit.visible = no !== null;
    if (no === null) return;
    const [{ line: at, from }, size] = [TURNING[part][no], SIZE[part]];
    const sides = [-1, 1].map((side) => Array.from({ length: PLACES }, (_, i) => placeAt(i)).filter((x) => x >= from - 0.02).map((x) => new THREE.Vector3(-x * size, 0, side * at(x) * size)));
    line.geometry.dispose();
    line.geometry = lineOver(sides, 0.0028, new THREE.Vector3(0, 1, 0));
  };

  const handle: MetalTop = {
    itemId,
    spotAt(ray) {
      if (!hit.parent) return null;
      hit.updateWorldMatrix(true, false);
      plane.setFromNormalAndCoplanarPoint(normal.set(0, 1, 0).transformDirection(hit.matrixWorld), toWorld(0, AXIS.y, 0));
      if (!ray.intersectPlane(plane, spot)) return null;
      const { x, z } = hit.parent.worldToLocal(spot);
      // (On the far side of it the hand is as good as on this one.)
      return [(CHUCK - x) / sizeNow(), Math.abs(AXIS.z - z) / sizeNow()];
    },
    setLive(to) {
      live = to;
      shown = '';
    },
    view(aspect, fov) {
      const size = sizeNow();
      const half = Math.tan((fov / 2 / 180) * Math.PI);
      const [wide, high] = [LONG * size + 0.15, 2 * size + 0.11];
      const far = Math.max(high / 2 / half, wide / 2 / half / Math.max(0.2, aspect)) * 1.12;
      const [x, z] = [CHUCK - (LONG * size) / 2 - 0.02, AXIS.z + far * 0.04];
      return { eye: toWorld(x, AXIS.y + far, z - far * 0.16), look: toWorld(x, AXIS.y, z) };
    },
    pick: (ray) => ray.intersectObject(hit, false).length > 0,
    point(units) { pointed = units; },
    update(dt) {
      const is = now();
      const step = live && is ? TURNING[is.part][live.no] : null;
      const hand = step ? live!.hand as TurningHand : null;
      const size = sizeNow();
      // The metal: as the player's hand has it, or as the room does.
      const key = JSON.stringify([is, !!step]);
      if (step || key !== shown) {
        if (key !== shown && shown !== '') runs = RUNS_S;
        shown = key;
        inside.visible = is !== null;
        if (is) shape.show(hand?.turned ?? (is.metal === null ? newBlock() : is.metal === '' ? turnedTo(is.part, is.no) : readTurned(is.metal, is.part, is.no)), size, is.share, step);
        const grip = is ? (is.metal === null ? 1 : Math.min(1, (hand?.turned.out[0] ?? 1) + 0.02)) * size : 0.03;
        for (const jaw of jaws) jaw.position.y = grip;
        showLine(is?.part ?? 'nozzle', step ? live!.no : null);
      }
      runs = Math.max(0, runs - dt);
      const works = (live?.down ?? false) || (!live && runs > 0 && !!metalAt(itemId));
      if (works) turn += dt * 23;
      chuck.rotation.x = turn % (2 * Math.PI);
      lamp.scale.setScalar(works ? 1 : NONE);
      // The tools: where the hand has them, or out of the way.
      const at = hand?.tool.at;
      const does = step?.does ?? 'turn';
      const [x, z] = at && does !== 'drill' ? [CHUCK - at[0] * size, AXIS.z - at[1] * size] : [CHUCK - LONG * SIZE.bell - 0.14, AXIS.z - 0.13];
      carriage.position.x = x;
      slide.position.z = z;
      for (const [kind, one] of Object.entries(holders)) one.visible = kind === (does === 'drill' ? 'turn' : does);
      tail.position.x = at && does === 'drill' ? CHUCK - at[0] * size : CHUCK - LONG * SIZE.bell - 0.36;
      const thick = (step && does === 'drill' ? step.line(0) : 0.16) * size;
      drill.scale.set(1, thick, thick);
      const cuts = hand?.tool.cuts ?? 0;
      chips.step(dt, cuts > 0.02 && does !== 'roll' ? spot.set(CHUCK - at![0] * size, AXIS.y + 0.01, AXIS.z - (does === 'drill' ? thick : at![1] * size)) : null, 0.3 + 0.7 * cuts);
    },
  };
  handle.update(0);
  hit.userData.propAnim = handle;
}
