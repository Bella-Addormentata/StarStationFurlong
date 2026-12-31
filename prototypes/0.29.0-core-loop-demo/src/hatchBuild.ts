/**
 * 🚪 The AIRLOCK HATCH (airlock.ts), after Dorkmo's picture: a door in a heavy frame with its corners cut off, a round window in it, and a
 * screen beside it, inside and outside (hatchScreen.ts). A lever on the frame opens it, a valve below the screen sets the pumps, and the
 * ends of the tether and of the air hose hang on a pole in the doorway (hatchParts.ts). Inside there is a light that turns while the pumps
 * run, too. Outside there are a step to hold on to, and the two reels that the lines come from.
 *
 * Local frame of both: the hull is at z = 0, one looks at it from +z, and stands on y = 0. Pinned by hatchParts.test.ts and airlockHere.test.ts.
 */

import * as THREE from 'three';
import type { BuildCtx } from './furniture';
import { DOOR, HATCH_DESK, LEVER, OUTER_DESK, WHEEL, partAt, sideOf, type HatchPart } from './hatchParts';
import { HATCH_SCREEN, tendDesk, type HatchDesk } from './hatchScreen';
import { CLOSED, hatchNow, type HatchNow } from './hatchState';
import { screenGlass } from './machineScreen';
import { Kit, type At } from './suitKit';

/** So wide is all of it, m. */
export const HATCH_W = 2;
/** …and to each side of its middle on the hull. */
export const OUT_THERE = 1.7;
const [STEEL, PALE, DARK, BLACK, HAZARD, COPPER, BRASS, RUSTY] = [0x8b939b, 0xb9bfc3, 0x3d444c, 0x1d2126, 0xe0b23a, 0xb8643c, 0xc39a4e, 0x7d6149];
const WINDOW = { y: 1.62, r: 0.19 } as const;
const UPRIGHT = HATCH_SCREEN.h / HATCH_SCREEN.w;
const [RED, BLUE] = [0xb8402f, 0x3f86b5];
const FACING = new THREE.Euler(Math.PI / 2, 0, 0);

export function hatchDeskOf(hatch: THREE.Object3D | undefined): HatchDesk | null {
  let found: HatchDesk | null = null;
  hatch?.traverse((part) => { found ??= (part.userData.hatchDesk as HatchDesk | undefined) ?? null; });
  return found;
}

/** What it is drawn with on that side: a new skin for whatever lights up by itself, a color that shines, and where it goes. */
interface Paint {
  skin(): THREE.MeshStandardMaterial;
  flat(color: number): THREE.Material;
  put(thing: THREE.Object3D): void;
  /** What is on glass comes up with the rest of it. */
  glass(look: THREE.Material): void;
}
/** One of the ends that hang on the pole, down from where it hangs, and the line that it is on, once somebody has it, to them. */
const ENDS: Readonly<Record<'rope' | 'hose', { color: number; r: number; draw(kit: Kit): void }>> = {
  rope: { color: 0xb9a283, r: 0.014, draw: (kit) => kit.rod(0.02, 0.09, 0xb9a283, [0, -0.045, 0]).add(new THREE.TorusGeometry(0.05, 0.013, 8, 22).scale(1, 1.55, 1), BRASS, [0, -0.16, 0]).rod(0.02, 0.05, RED, [0.05, -0.16, 0]) },
  hose: { color: 0x4d8fae, r: 0.028, draw: (kit) => kit.rod(0.03, 0.09, 0x4d8fae, [0, -0.045, 0]).rod(0.045, 0.05, DARK, [0, -0.1, 0]).rod(0.038, 0.09, BRASS, [0, -0.17, 0]).rod(0.05, 0.022, BRASS, [0, -0.215, 0]) },
};
/** What the lever and the valve say beside them. */
function sign(text: string, w: number, [x, y, z]: At, paint: Paint): void {
  const size = { w: 26 * text.length + 16, h: 44 };
  const { glass, on } = screenGlass(size);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * size.h) / size.w), glass);
  mesh.position.set(x, y, z);
  on(mesh).paint((c2d) => {
    c2d.fillStyle = '#1d2126';
    c2d.fillRect(0, 0, size.w, size.h);
    c2d.fillStyle = '#e8e2d2';
    c2d.textAlign = 'center';
    c2d.textBaseline = 'middle';
    c2d.font = 'bold 34px monospace';
    c2d.fillText(text, size.w / 2, size.h / 2 + 2, size.w - 8);
  });
  paint.glass(glass);
  paint.put(mesh);
}

/** All that moves of what one works it by, and the screen: `show` how it is, a moment later, and whether one sees the pole (`clear`). */
function hands(isOutside: boolean, paint: Paint): { desk: HatchDesk; show(now: HatchNow, dt: number, clear: boolean): void } {
  const { lever, valve, hooks } = sideOf(isOutside);
  const { put } = paint;
  const lights = new Map<HatchPart, THREE.MeshStandardMaterial>();
  /** A part in a group of its own, that lights up when it is pointed at. */
  const part = (name: HatchPart, at: At, draw: (kit: Kit) => void): THREE.Group => {
    const [group, kit, look] = [new THREE.Group(), new Kit(false), lights.get(name) ?? paint.skin()];
    lights.set(name, look);
    draw(kit);
    group.position.set(...at);
    group.add(...kit.meshes(look, look, look));
    put(group);
    return group;
  };
  // The lever stands up while the hatch is shut, and swings around to its foot.
  const arm = part('lever', [lever[0], lever[1], lever[2] + 0.035], (kit) => {
    kit.box(0.036, LEVER, 0.026, STEEL, [0, LEVER / 2 - 0.02, 0.02]).rod(0.034, 0.05, BRASS, [0, 0, 0.015], FACING).rod(0.028, 0.16, RED, [0, LEVER, 0.03], new THREE.Euler(0, 0, Math.PI / 2));
  });
  for (const [text, y] of [['SHUT', LEVER + 0.085], ['OPEN', -LEVER - 0.085]] as const) sign(text, 0.13, [lever[0], lever[1] + y, lever[2] + 0.014], paint);
  const wheel = part('valve', valve, (kit) => {
    kit.add(new THREE.TorusGeometry(WHEEL - 0.02, 0.02, 9, 30), BLUE).rod(0.036, 0.06, BRASS, [0, 0, -0.005], FACING).rod(0.013, 0.012, PALE, [0, WHEEL - 0.02, 0.018], FACING);
    for (let i = 0; i < 4; i++) kit.box(WHEEL - 0.02, 0.026, 0.02, BLUE, [((WHEEL - 0.02) / 2) * Math.cos((i * Math.PI) / 2), ((WHEEL - 0.02) / 2) * Math.sin((i * Math.PI) / 2), 0], new THREE.Euler(0, 0, (i * Math.PI) / 2));
  });
  sign('AIR', 0.12, [valve[0], valve[1] - WHEEL - 0.065, 0.1], paint);

  // The pole with the two ends, and what goes from there to whoever has one of them.
  const pole = new Kit(false);
  const [px, , pz] = hooks.rope;
  const jamb: At = isOutside ? [DOOR.x - DOOR.w / 2 - 0.09, 0, 0.19] : [DOOR.x + DOOR.w / 2 + 0.02, 0, 0.07];
  const [foot, top] = [hooks.hose[1] - 0.3, hooks.rope[1] + 0.17];
  pole.rod(0.016, top - foot, PALE, [px, (foot + top) / 2, pz]).add(new THREE.SphereGeometry(0.026, 12, 8), HAZARD, [px, top, pz]).add(new THREE.SphereGeometry(0.026, 12, 8), HAZARD, [px, foot, pz]);
  for (const y of [foot + 0.07, top - 0.06]) pole.beam([jamb[0], y, jamb[2]], [px, y, pz], 0.024, STEEL);
  const stands = new THREE.Group();
  const [own, ends] = [paint.skin(), (['rope', 'hose'] as const).map((line) => {
    const { color, r, draw } = ENDS[line];
    const [x, y, z] = hooks[line];
    // (It hangs in front of the pole.)
    const at: At = [x, y, z + (isOutside ? 0.045 : 0.03)];
    pole.add(new THREE.TorusGeometry(0.03, 0.008, 7, 16).rotateY(Math.PI / 2), DARK, at);
    pole.pipe(isOutside ? [line === 'rope' ? REEL_AT : HOSE_AT, [-1.12, y - 0.16, 0.42], at] : [[jamb[0], y + 0.07, 0.05], [(jamb[0] + x) / 2, y + 0.045, 0.07], at], r, color);
    const end = part(line, at, (kit) => draw(kit));
    const lead = part(line, at, (kit) => kit.pipe([[0, 0, 0], [0.02, -0.36, 0.32], [0.01, -0.78, 0.95], [0, -1.05, 2.4]], r, color));
    return { line, end, lead };
  })];
  stands.add(...pole.meshes(own, own, own));
  put(stands);

  // Around the doorway, while they point at that.
  const rim = new THREE.Group();
  const edge = new THREE.Mesh(plate(outline(0.012), 0.012, outline(-0.022)), paint.flat(0xffb454));
  edge.position.z = isOutside ? 0.2 : 0.13;
  rim.add(edge);
  rim.visible = false;
  put(rim);

  const { x, y, z, w } = isOutside ? OUTER_DESK : HATCH_DESK;
  const { glass, on } = screenGlass(HATCH_SCREEN);
  const shows = new THREE.Mesh(new THREE.PlaneGeometry(w, w * UPRIGHT), glass);
  shows.position.set(x, y, z);
  paint.glass(glass);
  put(shows);
  let now = CLOSED;
  /** (From inside one gets to the pole through the open door.) */
  const reaches = (): readonly HatchPart[] => (isOutside || now.open ? ['lever', 'valve', 'rope', 'hose', 'door'] : ['lever', 'valve', 'door']);
  const desk: HatchDesk = {
    screen: on(shows), isUsed: false, line: 'free',
    pick: (ray) => partAt(ray.ray, shows.parent ?? shows, isOutside, reaches()),
    point(at) {
      for (const [name, look] of lights) look.color.setScalar(name === at ? 2.4 : 1);
      rim.visible = at === 'door';
    },
  };
  shows.userData.hatchDesk = desk;
  let [pulled, turned] = [0, 0];
  return {
    desk,
    show(says, dt, clear) {
      now = says;
      tendDesk(desk, says, isOutside);
      const step = Math.min(1, dt * 7);
      pulled += ((says.open ? 1 : 0) - pulled) * step;
      turned += ((says.phase === 'pumping' || says.phase === 'space' ? 1 : 0) - turned) * Math.min(1, dt * 3);
      arm.rotation.z = -Math.PI * pulled;
      wheel.rotation.z = -Math.PI * 1.5 * turned;
      stands.visible = clear;
      for (const { line, end, lead } of ends) {
        end.visible = clear && desk.line !== line;
        lead.visible = clear && desk.line === line && desk.isUsed;
      }
    },
  };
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

/** What the lever is on, on the post of the frame. */
function leverPlate(kit: Kit, deep: number): void {
  const [x, y] = sideOf(false).lever;
  kit.box(0.15, 2 * LEVER + 0.24, 0.012, DARK, [x, y, deep + 0.005]);
}

/** Inside. */
export function buildHatch({ itemId, m, flat, place, attach }: BuildCtx): void {
  const skin = m(0xffffff, 0.5, 0.35);
  skin.vertexColors = true;
  const kit = new Kit(false);
  frame(kit, 0.13);
  // A striped sill.
  for (let i = 0; i < 9; i++) kit.box(0.12, 0.05, 0.05, i % 2 ? BLACK : HAZARD, [DOOR.x - 0.48 + i * 0.12, 0.035, 0.15]);
  // The screen in its box, and the valve below that, on the pipe to the pumps.
  const [[cx, vy], sy] = [sideOf(false).valve, HATCH_DESK.y];
  kit.box(0.54, 0.7, 0.1, STEEL, [cx, sy, 0.05]).box(0.5, 0.66, 0.02, PALE, [cx, sy, 0.105]).box(HATCH_DESK.w + 0.03, HATCH_DESK.w * UPRIGHT + 0.03, 0.02, BLACK, [cx, sy, 0.118]);
  leverPlate(kit, 0.13);
  kit.pipe([[cx, 1.24, 0.05], [cx, vy, 0.05], [cx, 0.5, 0.06], [cx, 0.05, 0.05]], 0.046, STEEL).pipe([[cx - 0.2, 1.24, 0.05], [cx - 0.2, 0.7, 0.06], [cx - 0.16, 0.05, 0.05]], 0.03, COPPER);
  kit.rod(0.075, 0.09, BRASS, [cx, vy, 0.06], FACING).rod(0.062, 0.05, DARK, [cx, 0.42, 0.06]).rod(0.045, 0.05, BRASS, [cx - 0.19, 0.6, 0.06]).box(0.14, 0.06, 0.05, STEEL, [cx, vy - WHEEL - 0.065, 0.073]);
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

  // What moves: what one works it by, and the lamps.
  const own = (): THREE.MeshStandardMaterial => Object.assign(m(0xffffff, 0.5, 0.35), { vertexColors: true });
  const works = hands(false, { skin: own, flat, put: attach, glass: (look) => { Object.assign(look, { transparent: true, opacity: 0 }); } });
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

  let [open, time] = [0, 0];
  window.userData.propAnim = {
    update(dt: number): void {
      time += dt;
      const now = hatchNow(itemId);
      const shown = now.phase === 'filling' ? 'pumping' : now.phase;
      for (const { is, group, beam } of lamps) {
        group.visible = is === shown;
        beam.visible = is === 'pumping';
        beam.scale.x = is === 'pumping' ? 1 : 1e-4;
        beam.rotation.y = time * 5;
      }
      const to = now.open ? 1 : 0;
      open += (to - open) * Math.min(1, dt * 2.4);
      if (Math.abs(to - open) < 1e-3) open = to;
      // (The pole comes in sight as the door is out of its way.)
      works.show(now, dt, open > 0.5);
      // (First the wheel, then the door.)
      wheel.rotation.z = Math.min(1, open * 3) * 2.4;
      hinge.rotation.y = -Math.max(0, open - 0.25) * 1.33 * 1.75;
    },
  };
  // One clicks anywhere on it.
  place(new THREE.BoxGeometry(HATCH_W, 2.3, 0.2), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, 1.2, 0.1);
}

// ── Outside ──────────────────────────────────────────────────────────────────

/** Where the rope and the hose come off their reels. */
const REEL_AT: At = [-1.42, 0.95, 0.3];
const HOSE_AT: At = [-1.42, 0.42, 0.26];
/** The middle of the door, where one goes in and out. */
export const DOOR_AT: At = [DOOR.x, DOOR.y - 0.1, 0.1];

/** What it looks like from outside, with a lamp and a screen that say how it is (`tend`). */
export function buildHatchOutside(): { group: THREE.Group; tend: (now: HatchNow) => void } {
  const kit = new Kit(false);
  frame(kit, 0.2);
  // A step, which is a rail to hold on to as well, and one at each side.
  const [w, low] = [DOOR.w / 2, DOOR.y - DOOR.h / 2 - 0.2];
  kit.beam([DOOR.x - w * 0.8, low + 0.05, 0.1], [DOOR.x - w * 0.8, low - 0.08, 0.42], 0.045, STEEL).beam([DOOR.x + w * 0.8, low + 0.05, 0.1], [DOOR.x + w * 0.8, low - 0.08, 0.42], 0.045, STEEL).beam([DOOR.x - w * 0.8, low - 0.08, 0.42], [DOOR.x + w * 0.8, low - 0.08, 0.42], 0.05, PALE);
  // The screen, in a box with a hood against the sun, and the valve on its pipe below that.
  const [dx, dy, dh] = [OUTER_DESK.x, OUTER_DESK.y, OUTER_DESK.w * UPRIGHT];
  kit.box(0.48, dh + 0.12, 0.05, STEEL, [dx, dy, 0.025], undefined, 0.6).box(0.43, dh + 0.06, 0.08, PALE, [dx, dy, 0.05], undefined, 0.6).box(0.39, dh + 0.02, 0.01, BLACK, [dx, dy, 0.096]);
  kit.box(0.48, 0.02, 0.17, PALE, [dx, dy + dh / 2 + 0.055, 0.1], new THREE.Euler(0.16, 0, 0), 0.6);
  for (const s of [-1, 1]) kit.box(0.02, dh * 0.5, 0.09, PALE, [dx + s * 0.225, dy + dh * 0.24, 0.1], undefined, 0.6);
  leverPlate(kit, 0.2);
  const [vx, vy] = sideOf(true).valve;
  kit.rod(0.075, 0.09, BRASS, [vx, vy, 0.06], FACING).pipe([[vx, dy - dh / 2 - 0.05, 0.05], [vx, vy, 0.05], [vx, 0.55, 0.06], [vx, 0.3, 0.02]], 0.046, STEEL).box(0.14, 0.06, 0.05, STEEL, [vx, vy - WHEEL - 0.065, 0.073]);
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
  const works = hands(true, {
    skin: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 }), flat: (color) => new THREE.MeshBasicMaterial({ color }),
    put: (thing) => { group.add(thing); }, glass: () => {},
  });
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
  let last = -Infinity;
  const tend = (now: HatchNow): void => {
    leaf.visible = !now.open;
    inside.visible = now.open;
    [lamps[0].visible, lamps[1].visible] = [now.open, !now.open];
    const at = performance.now() / 1000;
    works.show(now, at - last, true);
    last = at;
  };
  return { group, tend };
}
