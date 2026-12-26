/**
 * 🗄️ The station's machines (stationMachines.ts) as they are seen in a rack (racks.ts), a small,
 * a medium or a full one: a heavy frame as high as the slots that it takes, a screen beside what
 * it works with, and a light in the colour of what it is for.
 *
 * The electrolysis machine has a row of cells with the water in them bubbling, and a red bar for
 * the hydrogen in this module's tanks. The air scrubber has its fans, and the filters under the
 * screen, and the fuel cell stacks of plates that glow while it makes power.
 *
 * On the floor a small and a full one stand on a foot of their own, with the same front. The
 * medium ones have a look of their own there: airMachinesBuild.ts and fuelCellBuild.ts.
 *
 * Local frame (rot 0): the front is at −z, as at every machine. Pinned by rackMachineBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintWords } from './airMachinesBuild';
import type { PropAnimHandle } from './devices';
import { PLATE_IDLE, PLATE_WORKS, paintFuelCell } from './fuelCellBuild';
import type { BuildCtx } from './furniture';
import { HYDROGEN, OXYGEN, WATER } from './machineRackBuild';
import { SCREEN_H, SCREEN_W } from './machineScreen';
import { boxPart, inColors, painted, tubePart } from './paintedParts';
import type { Painted } from './paintedParts';
import { hydrogenSays } from './powerPanel';
import type { HydrogenSays } from './powerPanel';
import { gridHere } from './powerState';
import { SLOT } from './racks';
import { PLAYERS_A_SLOT, machineOf } from './stationMachines';
import type { Machine, MachineJob } from './stationMachines';

const FRAME = 0x55606f;
const BODY = 0x313b48;
const DARK = 0x1a212b;
const HOLLOW = 0x0c1016;
const STEEL = 0xa9b5c2;
const AMBER = 0xd4a84b;
const FILTER = 0x5fa777;
const ACCENT: Readonly<Record<MachineJob, number>> = { oxygen: 0x4fd0ff, scrubs: 0x57e08a, power: 0xffa14a };

/** The frame, m: a hand less than the slot is high, and as far out as the front may go. */
const WIDE = 0.86;
const FRONT = -0.455;
const FACE = -0.3;
const BACK = 0.42;
const EDGE = 0.045;
/** What it works with is behind this window, and beside that, to the left as one stands before
 *  it, are the screen and the rest. */
const WINDOW = { from: -0.385, to: 0.085 } as const;
const PANEL = { from: 0.115, to: 0.385 } as const;
const across = ({ from, to }: { from: number; to: number }): readonly [mid: number, wide: number] => [(from + to) / 2, to - from];
const [WINDOW_X, WINDOW_WIDE] = across(WINDOW);
const [PANEL_X, PANEL_WIDE] = across(PANEL);
const PANEL_Z = -0.42;
const SCREEN = { wide: 0.25, tall: (0.25 * SCREEN_H) / SCREEN_W } as const;
/** On the floor its foot is that high. */
const FOOT = 0.08;

const ENDS = [-1, 1] as const;

/** See-through, for as long as the room shows it. */
function clear<M extends THREE.Material>(material: M, opacity: number): M {
  material.userData.baseOpacity = opacity;
  material.depthWrite = false;
  return material;
}

/** What the screens show is the same on all of a kind, so they have one picture together. */
const pictures = new Map<string, { map: THREE.CanvasTexture; paint(draw: (c2d: CanvasRenderingContext2D) => void): void }>();
function pictureOf(what: string) {
  const known = pictures.get(what);
  if (known) return known;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [SCREEN_W, SCREEN_H];
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  map.userData.sharedCache = true; // (disposeItemGroup leaves it be)
  const c2d = canvas.getContext('2d')!;
  const picture = {
    map,
    paint(draw: (c2d: CanvasRenderingContext2D) => void): void {
      c2d.setTransform(1, 0, 0, 1, 0, 0);
      draw(c2d);
      map.needsUpdate = true;
    },
  };
  pictures.set(what, picture);
  return picture;
}

/** The part of one that is all its own: what stands still of it, and what lights up of itself. */
interface Inside {
  parts: Painted[];
  lights?: Painted[];
  /** Has it move, or change: once a frame. */
  update?: (dt: number) => void;
}

/** From where to where it is, m over the floor of the slot. */
interface Space {
  from: number;
  to: number;
}

export function buildRackMachine(ctx: BuildCtx): void {
  const machine = machineOf(ctx.kind)!;
  const { m, flat, place, racked } = ctx;
  const foot = racked ? 0.013 : FOOT;
  const tall = machine.slots * SLOT.each - 0.03;
  const [top, mid] = [foot + tall, foot + tall / 2];
  const deep = BACK - FACE;
  const accent = ACCENT[machine.job];
  const space: Space = { from: foot + EDGE, to: top - EDGE };
  const inside = { oxygen: cells, scrubs: fans, power: plates }[machine.job](ctx, machine, space);
  const screenY = space.to - SCREEN.tall / 2 - 0.012;
  const across_ = (y: number): Painted => [boxPart(WIDE, EDGE, FACE - FRONT, 0, y, (FRONT + FACE) / 2), FRAME];
  place(painted([
    [boxPart(WIDE, tall, deep, 0, mid, (FACE + BACK) / 2), BODY],
    [boxPart(WIDE - 0.05, tall - 0.05, 0.006, 0, mid, FACE - 0.003), HOLLOW],
    across_(top - EDGE / 2), across_(foot + EDGE / 2),
    ...ENDS.map((x): Painted => [boxPart(EDGE, tall, FACE - FRONT, x * (WIDE - EDGE) / 2, mid, (FRONT + FACE) / 2), FRAME]),
    [boxPart(0.03, tall - 2 * EDGE, FACE - FRONT - 0.01, 0.1, mid, (FRONT + FACE) / 2 + 0.005), FRAME],
    [boxPart(PANEL_WIDE, tall - 2 * EDGE, 0.1, PANEL_X, mid, PANEL_Z + 0.05), DARK],
    // Handles, one at either end, and the screws by them.
    ...ENDS.flatMap((x): Painted[] => [
      [boxPart(0.016, 0.15, 0.012, x * 0.41, mid, FRONT - 0.026), STEEL],
      ...ENDS.map((y): Painted => [boxPart(0.016, 0.014, 0.024, x * 0.41, mid + y * 0.068, FRONT - 0.01), STEEL]),
      ...ENDS.map((y): Painted => [tubePart(0.009, 0.006, 0, 0, 0, false, 8).rotateX(Math.PI / 2).translate(x * 0.41, mid + y * (tall / 2 - 0.028), FRONT - 0.002), DARK]),
    ]),
    ...(racked ? [] : [
      [boxPart(0.94, FOOT, 0.88, 0, FOOT / 2, 0), DARK] as const,
      [boxPart(WIDE + 0.03, 0.03, BACK - FRONT + 0.02, 0, top + 0.012, (FRONT + BACK) / 2), AMBER] as const,
      ...ENDS.flatMap((x) => Array.from({ length: Math.round(tall / 0.12) - 1 }, (_, i): Painted => (
        [boxPart(0.006, 0.02, 0.44, x * (WIDE / 2), foot + 0.12 + i * 0.12, 0.06), HOLLOW]))),
    ]),
    ...inside.parts,
  ]), inColors(m(0xffffff, 0.5, 0.45)), 0, 0, 0);
  place(painted([
    [boxPart(WIDE - 0.2, 0.012, 0.006, 0, foot + EDGE / 2, FRONT - 0.002), accent],
    ...Array.from({ length: 4 }, (_, i): Painted => [boxPart(0.018, 0.018, 0.006, PANEL.to - 0.03 - i * 0.035, screenY - SCREEN.tall / 2 - 0.03, PANEL_Z - 0.002), i === 0 ? 0x57e08a : accent]),
    ...inside.lights ?? [],
  ]), inColors(flat(0xffffff)), 0, 0, 0);

  // The screen, and the light that flickers under it.
  const picture = pictureOf(machine.kind);
  const { job } = machine;
  if (job !== 'power') picture.paint((c2d) => paintWords(c2d, ...SAYS[job], `FOR ${machine.slots * PLAYERS_A_SLOT} PLAYERS`));
  const screen = place(
    new THREE.PlaneGeometry(SCREEN.wide, SCREEN.tall), new THREE.MeshBasicMaterial({ map: picture.map, transparent: true, opacity: 0 }), PANEL_X, screenY, PANEL_Z - 0.004,
  );
  screen.rotation.y = Math.PI;
  const busy = flat(0xffd27a);
  place(boxPart(0.05, 0.012, 0.006, PANEL.from + 0.04, screenY - SCREEN.tall / 2 - 0.03, PANEL_Z - 0.002), busy, 0, 0, 0);

  let wait = Math.random();
  const anim: PropAnimHandle = {
    update(dt) {
      inside.update?.(dt);
      wait -= dt;
      if (wait > 0) return;
      busy.color.setHex(busy.color.r > 0.5 ? 0x3a2c12 : 0xffd27a);
      wait = 0.08 + Math.random() * 0.5;
    },
  };
  anim.update(0);
  screen.userData.propAnim = anim;
}

const SAYS: Readonly<Record<Exclude<MachineJob, 'power'>, readonly [name: string, does: string]>> = {
  oxygen: ['ELECTROLYSIS', 'WATER → OXYGEN'],
  scrubs: ['AIR SCRUBBER', 'CARBON OUT'],
};

/** Under the screen there is room for something in a medium one, and more in a full one. */
const under = ({ from, to }: Space): Space => ({ from: from + 0.03, to: to - SCREEN.tall - 0.075 });

// ── The electrolysis machine: its cells ──────────────────────────────────────

/** Bubbles rise this fast, m/s, and are so far apart, m: no more than a cap on a cell hides. */
const RISE = 0.16;
const APART = 0.07;

function cells({ m, flat, place }: BuildCtx, _: Machine, space: Space): Inside {
  const at = [-1.5, -0.5, 0.5, 1.5].map((i) => WINDOW_X + i * 0.112);
  const [r, z, cap] = [0.045, -0.375, 0.05];
  const [from, to] = [space.from + 0.012, space.to - 0.012];
  const [mid, tall] = [(from + to) / 2, to - from];
  const count = Math.floor((tall - 2 * cap) / APART) + 1;
  const bubbles = place(mergeGeometries(at.flatMap((x, i) => Array.from({ length: count }, (_, n) => (
    new THREE.SphereGeometry(n % 3 ? 0.008 : 0.012, 6, 5).translate(x + ((n * 5 + i * 3) % 7 - 3) * 0.008, from + cap / 2 + n * APART + ((i * 3) % 4) * 0.012, z - 0.012)
  )))), flat(0xeafaff), 0, 0, 0);
  // (The water is drawn over them.)
  place(mergeGeometries(at.map((x) => tubePart(r, tall - cap, x, mid, z, false, 16))), clear(m(WATER, 0.12, 0.1, WATER, 0.55), 0.5), 0, 0, 0);
  // How much hydrogen there is. (What stands there is 1 m tall by its scale: world.ts
  // updateHydrogen sets that.)
  const gauge = { from: space.from + 0.02, tall: space.to - space.from - 0.04 };
  const level = place(boxPart(0.014, 1, 0.006, 0, 0.5, 0), flat(0xff6b4a), 0.1, gauge.from, FRONT - 0.001);
  level.scale.y = 0.001;
  level.userData.hydrogenLevel = true;
  level.userData.tall = gauge.tall;
  const pipes = under(space);
  let up = 0;
  return {
    parts: [
      ...at.flatMap((x): Painted[] => [[tubePart(r + 0.008, cap, x, from + cap / 2, z), DARK], [tubePart(r + 0.008, cap, x, to - cap / 2, z), DARK]]),
      [boxPart(0.02, gauge.tall + 0.01, 0.004, 0.1, gauge.from + gauge.tall / 2, FRONT + 0.006), HOLLOW],
      // The two gases go up beside each other.
      ...(pipes.to - pipes.from > 0.2 ? ([[OXYGEN, 0.05], [HYDROGEN, -0.05]] as const).flatMap(([color, x]): Painted[] => [
        [tubePart(0.032, pipes.to - pipes.from, PANEL_X + x, (pipes.from + pipes.to) / 2, PANEL_Z - 0.012), color],
        ...[0.1, 0.9].map((part): Painted => [tubePart(0.038, 0.03, PANEL_X + x, pipes.from + (pipes.to - pipes.from) * part, PANEL_Z - 0.012), DARK]),
      ]) : []),
    ],
    update(dt) {
      up = (up + dt * RISE) % APART;
      bubbles.position.y = up;
    },
  };
}

// ── The air scrubber: its fans ───────────────────────────────────────────────

/** They turn this fast, radians a second: small ones faster. */
const TURN = 1.1;

function fans({ m, place }: BuildCtx, { size }: Machine, space: Space): Inside {
  const tall = space.to - space.from;
  const [r, at] = size === 'small'
    ? [0.108, ENDS.map((x) => [WINDOW_X + x * 0.117, space.from + tall / 2] as const)]
    : [Math.min(0.2, tall / (size === 'medium' ? 4 : 8) - 0.012), Array.from({ length: size === 'medium' ? 2 : 4 }, (_, i, n = size === 'medium' ? 2 : 4) => [WINDOW_X, space.from + (tall * (i + 0.5)) / n] as const)];
  const blades = (): THREE.BufferGeometry => mergeGeometries([
    ...Array.from({ length: 7 }, (_, i) => new THREE.BoxGeometry(r * 0.66, r * 0.42, 0.01).rotateX(0.55).translate(r * 0.56, 0, 0).rotateZ((i * Math.PI * 2) / 7)),
    new THREE.CylinderGeometry(r * 0.24, r * 0.24, 0.05, 14).rotateX(Math.PI / 2),
  ]);
  const turning = at.map(([x, y]) => place(blades(), m(0xc3ced9, 0.35, 0.5), x, y, -0.36));
  const filters = under(space);
  const room = filters.to - filters.from;
  const n = Math.floor(room / 0.38);
  return {
    parts: [
      ...at.flatMap(([x, y]): Painted[] => [
        [new THREE.TorusGeometry(r, 0.014, 8, 28).translate(x, y, FRONT + 0.022), FILTER],
        [new THREE.TorusGeometry(r * 0.55, 0.005, 5, 22).translate(x, y, FRONT + 0.018), STEEL],
        ...[0.25, 0.75].map((turn): Painted => [new THREE.BoxGeometry(r * 2, 0.008, 0.008).rotateZ(turn * Math.PI).translate(x, y, FRONT + 0.018), STEEL]),
      ]),
      ...Array.from({ length: n }, (_, i): Painted[] => {
        const [h, y] = [room / n - 0.03, filters.from + ((i + 0.5) * room) / n];
        return [
          [tubePart(0.085, h, PANEL_X, y, PANEL_Z + 0.03, false, 20), FILTER],
          ...[-1, 0, 1].map((k): Painted => [tubePart(0.09, 0.022, PANEL_X, y + k * (h / 2 - 0.011), PANEL_Z + 0.03, false, 20), DARK]),
        ];
      }).flat(),
    ],
    update(dt) {
      for (const fan of turning) fan.rotation.z = (fan.rotation.z - (dt * TURN) / r) % (Math.PI * 2);
    },
  };
}

// ── The fuel cell: its plates ────────────────────────────────────────────────

/** What its screen shows by now, on all of them together. */
const cellShown = new Map<string, string>();

function plates({ flat, place }: BuildCtx, { kind, slots }: Machine, space: Space): Inside {
  const n = 13;
  const each = (space.to - space.from) / slots;
  const rows = Array.from({ length: slots }, (_, i) => space.from + (i + 0.5) * each);
  const [high, deep, z] = [each - 0.05, 0.11, -0.365];
  const x = (i: number): number => WINDOW_X + (i - (n - 1) / 2) * 0.034;
  const glow = flat(PLATE_IDLE.getHex());
  place(mergeGeometries(rows.flatMap((y) => Array.from({ length: n - 1 }, (_, i) => boxPart(0.016, high - 0.035, deep - 0.02, (x(i) + x(i + 1)) / 2, y, z)))), glow, 0, 0, 0);
  const pipes = under(space);
  const picture = pictureOf(kind);
  let works = 0;
  const show = (says: HydrogenSays | null, on: boolean): void => {
    const now = JSON.stringify([says, on]);
    if (cellShown.get(kind) === now) return;
    cellShown.set(kind, now);
    picture.paint((c2d) => paintFuelCell(c2d, says, on));
  };
  return {
    parts: [
      ...rows.flatMap((y): Painted[] => [
        ...Array.from({ length: n }, (_, i): Painted => [boxPart(0.018, high, deep, x(i), y, z), i % (n - 1) ? DARK : STEEL]),
        ...ENDS.map((side): Painted => [tubePart(0.009, WINDOW_WIDE - 0.02, WINDOW_X, y + side * (high / 2 - 0.012), z - deep / 2 - 0.006, true, 8), AMBER]),
      ]),
      ...(pipes.to - pipes.from > 0.2 ? ([[OXYGEN, 0.05], [HYDROGEN, -0.05]] as const).flatMap(([color, at]): Painted[] => [
        [tubePart(0.032, pipes.to - pipes.from, PANEL_X + at, (pipes.from + pipes.to) / 2, PANEL_Z - 0.012), color],
        [tubePart(0.04, 0.05, PANEL_X + at, (pipes.from + pipes.to) / 2, PANEL_Z - 0.012), DARK],
      ]) : []),
    ],
    update(dt) {
      const grid = gridHere();
      const on = (grid?.hydrogen?.gives ?? 0) > 0;
      show(grid?.hydrogen ? hydrogenSays(grid.hydrogen, grid.short) : null, on);
      if (!on && works === 0) return;
      works = on ? Math.min(1, works + dt / 1.5) : Math.max(0, works - dt / 1.5);
      glow.color.copy(PLATE_IDLE).lerp(PLATE_WORKS, works);
    },
  };
}
