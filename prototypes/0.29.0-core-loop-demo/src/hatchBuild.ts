/**
 * 🚪 The AIRLOCK HATCH (airlock.ts), after Dorkmo's picture: a door in a heavy frame with its corners cut off, a round window in it, and
 * a screen beside it, inside and outside (hatchScreen.ts). Inside there is a gauge for the air, too, and a light that turns while the pumps
 * run. Outside there are a step to hold on to, and two reels: one with the rope that a spacewalker is tied to, and one with the hose for air.
 *
 * Local frame of both: the hull is at z = 0, one looks at it from +z, and stands on y = 0. Pinned by hatchBuild.test.ts.
 */

import * as THREE from 'three';
import type { DeviceTarget } from './devices';
import type { BuildCtx } from './furniture';
import { HATCH_SCREEN, tendDesk, type HatchDesk } from './hatchScreen';
import { hatchNow, type HatchNow } from './hatchState';
import { screenGlass } from './machineScreen';
import { Kit, type At } from './suitKit';

/** So wide is all of it, m. */
export const HATCH_W = 2;
const [STEEL, PALE, DARK, BLACK, HAZARD, COPPER, BRASS, RUSTY] = [0x8b939b, 0xb9bfc3, 0x3d444c, 0x1d2126, 0xe0b23a, 0xb8643c, 0xc39a4e, 0x7d6149];
/** The door: where its middle is, how wide and high it is, and how much of each corner is cut off. */
const DOOR = { x: -0.28, y: 1.17, w: 1.06, h: 1.94, cut: 0.27 } as const;
const WINDOW = { y: 1.62, r: 0.19 } as const;
const UPRIGHT = HATCH_SCREEN.h / HATCH_SCREEN.w;
/** The screens: the middle of the glass and how wide it is, inside, where the player looks `aside` of it, and on the hull. */
export const HATCH_DESK = { x: 0.71, y: 1.55, z: 0.131, w: 0.44, aside: 0.26 } as const;
export const OUTER_DESK = { x: 0.71, y: 1.57, z: 0.105, w: 0.37 } as const;

/** One of them, with what is painted on it. */
function deskAt({ x, y, z, w }: { x: number; y: number; z: number; w: number }): { mesh: THREE.Mesh; desk: HatchDesk } {
  const { glass, on } = screenGlass(HATCH_SCREEN);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w * UPRIGHT), glass);
  mesh.position.set(x, y, z);
  const desk: HatchDesk = { screen: on(mesh), isUsed: false };
  mesh.userData.hatchDesk = desk;
  return { mesh, desk };
}
export function hatchDeskOf(hatch: THREE.Object3D | undefined): HatchDesk | null {
  let found: HatchDesk | null = null;
  hatch?.traverse((part) => { found ??= (part.userData.hatchDesk as HatchDesk | undefined) ?? null; });
  return found;
}

/** How far off one sees all of a screen that is so wide, m, by the angle of the camera, and how much of the window's height it gets. */
export const farOff = (w: number, fov: number, aspect: number, share: number): number => Math.max((w * UPRIGHT) / share, w / (0.94 * aspect)) / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
/** The view of the one inside: on a phone that is held upright there is room for the screen alone. */
export function seenWhole<T extends Pick<DeviceTarget, 'eye' | 'anchor'>>(device: T, aspect: number): T {
  const { w, aside } = HATCH_DESK;
  const out = device.eye.clone().sub(device.anchor);
  const off = farOff(w, 50, aspect, 0.72);
  // (Half as wide as the window shows, less the half of the screen.)
  const room = off * Math.tan(THREE.MathUtils.degToRad(25)) * aspect - w * 0.53;
  const over = new THREE.Vector3(out.z, 0, -out.x).normalize().multiplyScalar(aside - Math.max(0, Math.min(aside, room)));
  const anchor = device.anchor.clone().add(over);
  return { ...device, anchor, eye: anchor.clone().add(out.setLength(off)) };
}

/** Its outline, so much bigger. */
function outline(more: number): THREE.Vector2[] {
  const [w, h, c] = [DOOR.w / 2 + more, DOOR.h / 2 + more, DOOR.cut + more * 0.42];
  return ([[-w + c, -h], [w - c, -h], [w, -h + c], [w, h - c], [w - c, h], [-w + c, h], [-w, h - c], [-w, -h + c]] as const).map(([x, y]) => new THREE.Vector2(DOOR.x + x, DOOR.y + y));
}
const plate = (from: THREE.Vector2[], deep: number, hole?: THREE.Vector2[] | THREE.Path): THREE.BufferGeometry => {
  const shape = new THREE.Shape(from);
  if (hole) shape.holes.push(Array.isArray(hole) ? new THREE.Path(hole) : hole);
  return new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: false });
};
const pane = (): THREE.Path => new THREE.Path().absarc(DOOR.x, WINDOW.y, WINDOW.r, 0, Math.PI * 2, true);
const bolt = (kit: Kit, [x, y, z]: At): void => { kit.add(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 8).rotateX(Math.PI / 2), DARK, [x, y, z]); };

/** The frame around it, and the door itself, which both sides have. */
function frame(kit: Kit, deep: number): void {
  kit.add(plate(outline(0.17), deep, outline(0)), STEEL).add(plate(outline(0.19), deep * 0.55, outline(0.02)), PALE);
  for (const at of outline(0.095)) bolt(kit, [at.x, at.y, deep + 0.005]);
  const [a, b] = [outline(0.095), outline(0.095)];
  a.forEach((at, i) => { const to = b[(i + 1) % 8]; bolt(kit, [(at.x + to.x) / 2, (at.y + to.y) / 2, deep + 0.005]); });
}
function door(kit: Kit): void {
  kit.add(plate(outline(-0.015), 0.05, pane()), PALE);
  kit.add(new THREE.TorusGeometry(WINDOW.r + 0.018, 0.034, 10, 32), STEEL, [DOOR.x, WINDOW.y, 0.052]);
  for (let i = 0; i < 8; i++) bolt(kit, [DOOR.x + (WINDOW.r + 0.02) * Math.cos((i * Math.PI) / 4), WINDOW.y + (WINDOW.r + 0.02) * Math.sin((i * Math.PI) / 4), 0.084]);
  // A seam down its middle, and two ribs across.
  kit.box(0.012, 0.98, 0.008, DARK, [DOOR.x, 0.78, 0.053]);
  for (const y of [0.42, 1.28]) kit.box(DOOR.w - 0.1, 0.07, 0.035, STEEL, [DOOR.x, y, 0.06]);
}

const SKY = 0x070b16;
const STARS: ReadonlyArray<readonly [number, number, number]> = [[-0.34, 0.62, 3], [0.3, 0.75, 2], [0.12, 0.3, 4], [-0.2, 0.02, 2], [0.36, -0.1, 3], [-0.4, -0.35, 4], [0.05, -0.55, 2], [0.28, -0.7, 3], [-0.12, 0.5, 2], [0.1, 0.5, 3], [-0.06, 0.38, 2]];

/** Inside. */
export function buildHatch({ itemId, m, flat, place, attach }: BuildCtx): void {
  const skin = m(0xffffff, 0.5, 0.35);
  skin.vertexColors = true;
  const kit = new Kit(false);
  frame(kit, 0.13);
  // A striped sill.
  for (let i = 0; i < 9; i++) kit.box(0.12, 0.05, 0.05, i % 2 ? BLACK : HAZARD, [DOOR.x - 0.48 + i * 0.12, 0.035, 0.15]);
  // The controls: a box with the screen, and below that a gauge for the air, and a lever.
  const [cx, cy, low] = [HATCH_DESK.x, 1.38, 1.03];
  kit.box(0.54, 1.06, 0.1, STEEL, [cx, cy, 0.05]).box(0.5, 1.02, 0.02, PALE, [cx, cy, 0.105]);
  kit.box(HATCH_DESK.w + 0.03, HATCH_DESK.w * UPRIGHT + 0.03, 0.02, BLACK, [cx, HATCH_DESK.y, 0.118]).box(0.09, 0.26, 0.02, BLACK, [cx - 0.12, low, 0.118]);
  kit.box(0.05, 0.24, 0.02, DARK, [cx + 0.09, low, 0.118]).rod(0.034, 0.05, BRASS, [cx + 0.09, low - 0.09, 0.13], new THREE.Euler(Math.PI / 2, 0, 0));
  for (const x of [-0.22, 0.22]) for (const y of [0.9, 1.17]) bolt(kit, [cx + x, y, 0.118]);
  // Pipes to the pumps, that are in the wall.
  kit.pipe([[cx - 0.14, 0.88, 0.06], [cx - 0.14, 0.55, 0.07], [cx - 0.12, 0.3, 0.06], [cx - 0.12, 0.05, 0.05]], 0.034, COPPER).pipe([[cx + 0.1, 0.88, 0.06], [cx + 0.1, 0.5, 0.075], [cx + 0.08, 0.05, 0.05]], 0.046, STEEL);
  kit.rod(0.05, 0.05, BRASS, [cx - 0.13, 0.62, 0.07]).rod(0.062, 0.05, DARK, [cx + 0.1, 0.42, 0.07]);
  // The lamp over the door stands on this.
  kit.rod(0.075, 0.04, DARK, [DOOR.x, 2.33, 0.12]);
  for (const mesh of kit.meshes(skin, skin, skin)) attach(mesh);

  // Behind it is space.
  place(new THREE.ShapeGeometry(new THREE.Shape(outline(0.01))), flat(SKY), 0, 0, 0.022);
  const star = flat(0xdfe9ff);
  const dots = STARS.map(([x, y, r]) => new THREE.CircleGeometry(r * 0.0025, 6).translate(DOOR.x + x, DOOR.y + y, 0));
  for (const dot of dots) place(dot, star, 0, 0, 0.026);

  // The door swings into the room, on hinges at its left.
  const hinge = new THREE.Group();
  const left = DOOR.x - DOOR.w / 2;
  hinge.position.set(left, 0, 0.05);
  const [leaf, wheels] = [new Kit(false), new Kit(false)];
  door(leaf);
  wheels.add(new THREE.TorusGeometry(0.17, 0.02, 8, 28), 0xb8402f, [0, 0, 0.1]).rod(0.03, 0.14, DARK, [0, 0, 0.05], new THREE.Euler(Math.PI / 2, 0, 0));
  for (let i = 0; i < 3; i++) wheels.box(0.33, 0.026, 0.02, 0xb8402f, [0, 0, 0.1], new THREE.Euler(0, 0, (i * Math.PI) / 3));
  const panel = new THREE.Group();
  panel.position.x = -left;
  for (const mesh of leaf.meshes(skin, skin, skin)) panel.add(mesh);
  const glass = m(0x6fb7d8, 0.1, 0.2, 0x3a7fa8, 0.35);
  glass.userData.baseOpacity = 0.35;
  const window = new THREE.Mesh(new THREE.CircleGeometry(WINDOW.r, 28), glass);
  window.position.set(DOOR.x, WINDOW.y, 0.03);
  panel.add(window);
  const wheel = new THREE.Group();
  wheel.position.set(DOOR.x, 0.86, 0.05);
  for (const mesh of wheels.meshes(skin, skin, skin)) wheel.add(mesh);
  panel.add(wheel);
  hinge.add(panel);
  attach(hinge);

  // What moves: how much air there is, and the lamps.
  const bar = place(new THREE.BoxGeometry(0.066, 0.23, 0.01).translate(0, 0.115, 0), flat(0x6fd3ff), cx - 0.12, low - 0.115, 0.132);
  const { mesh: screen3d, desk } = deskAt(HATCH_DESK);
  // (It comes up with the rest of it.)
  Object.assign(screen3d.material, { transparent: true, opacity: 0 });
  attach(screen3d);
  const lamps = ([['air', 0x7be495], ['pumping', 0xffb23e], ['space', 0xff5a3c]] as const).map(([is, color]) => {
    const group = new THREE.Group();
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 18, 12).scale(1, 1.25, 1), flat(color));
    lamp.position.set(DOOR.x, 2.4, 0.12);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.02), flat(color));
    beam.position.copy(lamp.position);
    group.add(lamp, beam);
    attach(group);
    return { is, group, beam };
  });
  const lever = new THREE.Group();
  lever.position.set(cx + 0.09, low - 0.02, 0.13);
  const arm = new Kit(false).box(0.026, 0.11, 0.026, STEEL, [0, 0.045, 0.03]).box(0.07, 0.045, 0.05, 0xb8402f, [0, 0.1, 0.04]);
  for (const mesh of arm.meshes(skin, skin, skin)) lever.add(mesh);
  attach(lever);

  let [open, time] = [0, 0];
  bar.userData.propAnim = {
    update(dt: number): void {
      time += dt;
      const now = hatchNow(itemId);
      const { phase, air, never } = now;
      tendDesk(desk, now, false);
      bar.scale.y = Math.max(1e-4, air);
      const shown = phase === 'filling' ? 'pumping' : phase;
      for (const { is, group, beam } of lamps) {
        group.visible = is === shown;
        beam.visible = is === 'pumping';
        beam.scale.x = is === 'pumping' ? 1 : 1e-4;
        beam.rotation.y = time * 5;
      }
      const to = phase === 'space' ? 1 : 0;
      open += (to - open) * Math.min(1, dt * 2.4);
      if (Math.abs(to - open) < 1e-3) open = to;
      // (First the wheel, then the door.)
      wheel.rotation.z = Math.min(1, open * 3) * 2.4;
      hinge.rotation.y = -Math.max(0, open - 0.25) * 1.33 * 1.75;
      lever.rotation.x = !never && (phase === 'pumping' || phase === 'space') ? 1.1 : -0.35;
    },
  };
  // One clicks anywhere on it.
  place(new THREE.BoxGeometry(HATCH_W, 2.3, 0.2), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, 1.2, 0.1);
}

// ── Outside ──────────────────────────────────────────────────────────────────

/** Where the rope and the hose come off their reels. */
export const REEL_AT: At = [0.86, 0.95, 0.3];
export const HOSE_AT: At = [0.86, 0.42, 0.26];
/** The middle of the door, where one goes in and out. */
export const DOOR_AT: At = [DOOR.x, DOOR.y - 0.1, 0.1];

/** What it looks like from outside, with a lamp and a screen that say how it is (`tend`). */
export function buildHatchOutside(): { group: THREE.Group; desk: HatchDesk; tend: (now: HatchNow) => void } {
  const kit = new Kit(false);
  frame(kit, 0.2);
  // A step, which is a rail to hold on to as well, and one at each side.
  const [w, low] = [DOOR.w / 2, DOOR.y - DOOR.h / 2 - 0.2];
  kit.beam([DOOR.x - w * 0.8, low + 0.05, 0.1], [DOOR.x - w * 0.8, low - 0.08, 0.42], 0.045, STEEL).beam([DOOR.x + w * 0.8, low + 0.05, 0.1], [DOOR.x + w * 0.8, low - 0.08, 0.42], 0.045, STEEL).beam([DOOR.x - w * 0.8, low - 0.08, 0.42], [DOOR.x + w * 0.8, low - 0.08, 0.42], 0.05, PALE);
  kit.pipe([[-1.08, 0.75, 0.02], [-1.08, 0.78, 0.13], [-1.08, 1.4, 0.13], [-1.08, 1.43, 0.02]], 0.024, STEEL);
  // The screen, in a box with a hood against the sun, and a rail to hold on to below it.
  const [dx, dy, dh] = [OUTER_DESK.x, OUTER_DESK.y, OUTER_DESK.w * UPRIGHT];
  kit.box(0.48, dh + 0.12, 0.05, STEEL, [dx, dy, 0.025], undefined, 0.6).box(0.43, dh + 0.06, 0.08, PALE, [dx, dy, 0.05], undefined, 0.6).box(0.39, dh + 0.02, 0.01, BLACK, [dx, dy, 0.096]);
  kit.box(0.48, 0.02, 0.17, PALE, [dx, dy + dh / 2 + 0.055, 0.1], new THREE.Euler(0.16, 0, 0), 0.6);
  for (const s of [-1, 1]) kit.box(0.02, dh * 0.5, 0.09, PALE, [dx + s * 0.225, dy + dh * 0.24, 0.1], undefined, 0.6);
  // The reel with the rope, on a plate, and the smaller one with the hose for air.
  for (const [[x, y], r, rope, tint] of [[REEL_AT, 0.17, 0xa9957a, STEEL], [HOSE_AT, 0.14, 0x4d7f96, DARK]] as const) {
    kit.box(0.46, 0.42, 0.05, STEEL, [x, y, 0.025], undefined, 0.8);
    for (const s of [-1, 1]) kit.box(0.03, 0.3, 0.2, tint, [x + s * 0.15, y, 0.13]).add(new THREE.CylinderGeometry(r, r, 0.022, 26).rotateZ(Math.PI / 2), PALE, [x + s * 0.115, y, 0.19], undefined, { rust: 0.6 });
    for (let i = 0; i < 6; i++) kit.add(new THREE.TorusGeometry(r * 0.72, 0.02, 7, 24).rotateY(Math.PI / 2), rope, [x - 0.088 + i * 0.035, y, 0.19]);
    kit.rod(0.03, 0.36, DARK, [x, y, 0.19], new THREE.Euler(0, 0, Math.PI / 2));
    kit.box(0.09, 0.07, 0.07, RUSTY, [x, y - r * 0.4, 0.31]);
  }
  // Pipes into the hull below.
  kit.pipe([[0.4, 0.12, 0.02], [0.4, 0.13, 0.14], [0.4, -0.05, 0.16], [0.4, -0.2, 0.05]], 0.05, COPPER).pipe([[0.55, 0.18, 0.02], [0.55, 0.19, 0.16], [0.55, -0.05, 0.18], [0.55, -0.2, 0.05]], 0.045, PALE);
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  const group = new THREE.Group();
  for (const mesh of kit.meshes(skin, skin, glow)) group.add(mesh);
  const { mesh: glassy, desk } = deskAt(OUTER_DESK);
  group.add(glassy);
  // The door, shut: open one sees into the airlock, that is lit.
  const leaf = new THREE.Group();
  const shut = new Kit(false);
  door(shut);
  for (const mesh of shut.meshes(skin, skin, glow)) leaf.add(mesh);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(WINDOW.r, 28), new THREE.MeshStandardMaterial({ color: 0x9fdcf5, emissive: 0x4a9cc4, emissiveIntensity: 0.8, roughness: 0.2 }));
  glass.position.set(DOOR.x, WINDOW.y, 0.02);
  leaf.add(glass);
  leaf.position.z = 0.03;
  const inside = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(outline(0))), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  inside.position.z = 0.02;
  const lamps = [0x7be495, 0xff5a3c].map((color) => {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), new THREE.MeshBasicMaterial({ color }));
    lamp.position.set(DOOR.x, DOOR.y + DOOR.h / 2 + 0.26, 0.12);
    return lamp;
  });
  group.add(leaf, inside, ...lamps);
  const tend = (now: HatchNow): void => {
    const open = now.phase === 'space';
    leaf.visible = !open;
    inside.visible = open;
    [lamps[0].visible, lamps[1].visible] = [open, !open];
    tendDesk(desk, now, true);
  };
  return { group, desk, tend };
}
