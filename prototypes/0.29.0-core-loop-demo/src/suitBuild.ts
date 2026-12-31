/**
 * 👩‍🚀 What a space suit looks like (suit.ts), after the pictures that Dorkmo sent on 2026-12-31: white fabric with gold bands, dark ribbed
 * knees and elbows, a round helmet with a gold visor and lamps, and on its back an open steel frame with a red and a blue cylinder, brown
 * hoses, copper pipes, eight nozzles, and two arms with a hand control each.
 *
 * All of it moves with the joints of the fox: the rig wears it (voxelCharacter.ts wearSuit), and it hangs on the SUIT STAND
 * (suitStandBuild.ts), as far as there are parts of it. The fabric is what the players cut and sewed.
 *
 * The fox looks along +z, and stands 1.03 m under the middle of its torso. Pinned by suitBuild.test.ts.
 */

import * as THREE from 'three';
import type { Garment } from './garment';
import { turnedShape } from './gadgetShapes';
import { countsOf } from './knit';
import { knitCloth, type KnitCloth } from './knitCloth';
import { looksOf } from './knitPaint';
import { LIGHTS, type Light } from './radio';
import type { SuitPart } from './suit';
import { SUIT_LAYERS, type SuitLayer } from './suitCut';
import { THICK, armDown, downTo, legDown, onArm, onLeg, onTorso, slab, suitCloth, type Surface } from './suitShape';
import { Kit, around, fromCloth, type At } from './suitKit';

/** What hangs together: each part, and the garment that a layer is. */
export type SuitOn = ReadonlyMap<SuitPart, Garment | null>;

export const JOINTS = ['torso', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const;
export type Joint = (typeof JOINTS)[number];
/** Where they are, from the torso, and how the arms hang (voxelCharacter.ts). */
export const JOINT_AT: Readonly<Record<Joint, At>> = { torso: [0, 0, 0], head: [0, 0.46, 0], leftArm: [-0.42, 0.26, 0], rightArm: [0.42, 0.26, 0], leftLeg: [-0.17, -0.3, 0], rightLeg: [0.17, -0.3, 0] };
/** How the arms are turned while the paws are at the controls of the thrusters. */
export const AT_CONTROLS = { x: -0.72, z: 0.12 } as const;

const WHITE = 0xe9e5da;
const STEEL = 0x8b939b;
const DARK = 0x4a5057;
const BLACK = 0x2b2f34;
const GOLD = 0xd9a93a;
const BRASS = 0xc39a4e;
const COPPER = 0xb8643c;
const HOSE = 0x6b5446;
const STRAP = 0x4d4a44;
const RED = 0xb8402f;
const BLUE = 0x2f7f93;
const AMBER = 0xffb23e;
const LAMP = 0xfff0b8;

const turned = (x: number, y: number, z: number): THREE.Euler => new THREE.Euler(x, y, z);
const ACROSS = turned(0, 0, Math.PI / 2);
const AHEAD = turned(Math.PI / 2, 0, 0);
/** Where the front of an arm or a leg is, around it. */
const frontOf = (side: -1 | 1): number => (-side * Math.PI) / 2;
const ALL = [-Math.PI, Math.PI] as const;

/** A round gauge that looks to `turn` from its face, which is at +y. */
function gauge(kit: Kit, r: number, at: At, turn: THREE.Euler, needle: number): void {
  const q = new THREE.Quaternion().setFromEuler(turn);
  const on = (x: number, y: number, z: number): At => new THREE.Vector3(x, y, z).applyQuaternion(q).add(new THREE.Vector3(...at)).toArray();
  kit.rod(r, 0.05, BRASS, at, turn, { sides: 22 }).rod(r * 0.8, 0.054, 0xf4efe0, at, turn, { sides: 22, line: 0 });
  const point = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), needle).premultiply(q);
  kit.add(new THREE.BoxGeometry(r * 0.08, 0.006, r * 0.62).translate(0, 0, -r * 0.24), BLACK, on(0, 0.029, 0), point, { line: 0 });
  kit.add(new THREE.BoxGeometry(r * 0.3, 0.004, r * 0.12).translate(r * 0.4, 0, -r * 0.5), RED, on(0, 0.028, 0), q, { line: 0 });
}
/** A wheel to turn a valve with, on its stem, up along +y. */
function wheel(kit: Kit, r: number, [x, y, z]: At): void {
  kit.rod(0.016, 0.07, BRASS, [x, y + 0.03, z], undefined, { sides: 10 });
  kit.add(new THREE.TorusGeometry(r, r * 0.2, 8, 20).rotateX(Math.PI / 2), RED, [x, y + 0.07, z], undefined, { round: true });
  kit.box(r * 1.9, r * 0.24, r * 0.26, RED, [x, y + 0.07, z]).box(r * 0.26, r * 0.24, r * 1.9, RED, [x, y + 0.07, z]);
}

// ── The helmet ───────────────────────────────────────────────────────────────

const SHELL = { r: 0.67, y: 0.46, flat: 0.96 } as const;
/** A spot on its shell, so far off it: `x` to the right as one sees it from the front, and `y` up, both in radians. */
const onShell = (x: number, y: number, off = 0): At => {
  const r = SHELL.r + off;
  return [r * Math.sin(x) * Math.cos(y), SHELL.y + r * SHELL.flat * Math.sin(y), r * Math.cos(x) * Math.cos(y)];
};
/** The edge of the visor, a little squarish: `k` goes around it, and `part` from its middle to that. */
function visorAt(k: number, part: number): readonly [x: number, y: number] {
  const [c, s] = [Math.cos(k), Math.sin(k)];
  const r = 1 / (Math.abs(c) ** 2.7 + Math.abs(s) ** 2.7) ** (1 / 2.7);
  return [0.98 * r * c * part, 0.02 + (s > 0 ? 0.56 : 0.6) * r * s * part];
}

function visor(): THREE.BufferGeometry {
  const [rings, round] = [14, 48];
  const [at, color, faces]: [number[], number[], number[]] = [[], [], []];
  const [top, mid, low, one] = [new THREE.Color(0xf6c65a), new THREE.Color(0xc98722), new THREE.Color(0x5f3a14), new THREE.Color()];
  for (let j = 0; j <= rings; j++) {
    for (let i = 0; i <= round; i++) {
      const [x, y] = visorAt((i / round) * 2 * Math.PI, j / rings);
      at.push(...onShell(x, y, 0.012 + 0.03 * (1 - (j / rings) ** 2)));
      // Bright above and dark below, and the light of a window across it.
      const up = Math.min(1, Math.max(0, (y + 0.55) / 1.1));
      if (up > 0.5) one.copy(mid).lerp(top, up * 2 - 1); else one.copy(low).lerp(mid, up * 2);
      const shine = Math.max(0, 1 - Math.abs(x + 0.42 + 0.35 * (y - 0.2)) / 0.1) * Math.min(1, Math.max(0, (y + 0.1) * 5)) * Math.min(1, Math.max(0, (0.46 - y) * 9));
      one.lerp(new THREE.Color(0xfff2cf), 0.8 * Math.min(1, shine * 1.6));
      color.push(one.r, one.g, one.b);
      if (i === round || j === rings) continue;
      const a = j * (round + 1) + i;
      faces.push(a, a + round + 1, a + 1, a + 1, a + round + 1, a + round + 2);
    }
  }
  const made = new THREE.BufferGeometry();
  made.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  made.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  made.setIndex(faces);
  made.computeVertexNormals();
  return made;
}

function helmet(kit: Kit): void {
  kit.add(new THREE.SphereGeometry(SHELL.r, 48, 34).scale(1, SHELL.flat, 1), WHITE, [0, SHELL.y, 0], undefined, { round: true, rust: 0.35, line: 0.011 });
  // Its seams: two over the top, and one around the back; with rivets along them.
  for (const s of [-1, 1]) {
    kit.pipe(Array.from({ length: 15 }, (_, i): At => { const a = -0.62 + (i / 14) * 3.4; const r = Math.sqrt(SHELL.r ** 2 - 0.22 ** 2) + 0.002; return [s * 0.22, SHELL.y + r * SHELL.flat * Math.cos(a - 0.2), r * -Math.sin(a - 0.2)]; }), 0.009, STEEL);
  }
  kit.pipe(Array.from({ length: 19 }, (_, i): At => onShell(1.35 + (i / 18) * (2 * Math.PI - 2.7), -0.03, 0.002)), 0.009, STEEL);
  for (let i = 0; i < 9; i++) {
    for (const s of [-1, 1]) {
      const at = onShell(s * (1.55 + i * 0.19), 0.04, 0.004);
      kit.add(new THREE.SphereGeometry(0.014, 8, 6), DARK, at, undefined, { line: 0 });
    }
  }
  // The visor in its rim.
  const rim = Array.from({ length: 48 }, (_, i): THREE.Vector3 => new THREE.Vector3(...onShell(...visorAt((i / 48) * 2 * Math.PI, 1.02), 0.016)));
  kit.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 64, 0.036, 8, true), 0x9aa1a7, [0, 0, 0], undefined, { round: true, rust: 0.2 });
  kit.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim.map((at) => at.clone().sub(new THREE.Vector3(0, SHELL.y, 0)).multiplyScalar(1.035).add(new THREE.Vector3(0, SHELL.y, -0.045))), true), 64, 0.03, 6, true), WHITE, [0, 0, 0], undefined, { round: true });
  for (const s of [-1, 1] as const) {
    // A cap over each ear, and a box with two lamps above it, that shine ahead and back.
    const x = s * SHELL.r;
    kit.rod(0.17, 0.12, 0xc4c8c8, [x * 0.985, SHELL.y - 0.05, -0.04], ACROSS, { sides: 28 }).rod(0.125, 0.15, WHITE, [x * 0.985, SHELL.y - 0.05, -0.04], ACROSS, { sides: 28, rust: 0.4 });
    for (let i = 0; i < 6; i++) kit.add(new THREE.SphereGeometry(0.012, 8, 6), DARK, [x * 0.985 + s * 0.076, SHELL.y - 0.05 + 0.098 * Math.sin(i * 1.047), -0.04 + 0.098 * Math.cos(i * 1.047)], undefined, { line: 0 });
    const at: At = [s * 0.63, SHELL.y + 0.31, 0.03];
    kit.box(0.1, 0.09, 0.14, DARK, [s * 0.575, at[1] - 0.05, at[2]]);
    kit.box(0.13, 0.2, 0.26, 0xb9bdbd, at, undefined, 0.6).box(0.145, 0.03, 0.27, STEEL, [at[0], at[1] + 0.09, at[2]]);
    for (const [y, z] of [[0.045, 0.131], [-0.048, 0.131], [0.02, -0.131]] as const) {
      const way = Math.sign(z);
      kit.rod(0.046, 0.02, BLACK, [at[0], at[1] + y, at[2] + z], AHEAD, { sides: 18, line: 0 });
      kit.light(new THREE.SphereGeometry(0.037, 14, 8).scale(1, 1, 0.45), LAMP, [at[0], at[1] + y, at[2] + z + way * 0.01]);
    }
    kit.rod(0.02, 0.05, DARK, [at[0], at[1] + 0.13, at[2] - 0.06]).rod(0.0065, s > 0 ? 0.42 : 0.3, DARK, [at[0], at[1] + (s > 0 ? 0.36 : 0.3), at[2] - 0.06], undefined, { sides: 6, line: 0.004 }).rod(0.012, 0.03, DARK, [at[0], at[1] + (s > 0 ? 0.575 : 0.455), at[2] - 0.06], undefined, { sides: 8 });
    // What it hears and speaks with, beside the chin.
    kit.rod(0.055, 0.05, STEEL, onShell(s * 1.18, -0.62, 0.006), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...onShell(s * 1.18, -0.62)).sub(new THREE.Vector3(0, SHELL.y, 0)).normalize()));
  }
  // A plate at its back.
  kit.box(0.34, 0.22, 0.05, 0xc4c8c8, [0, SHELL.y + 0.12, -0.665], turned(-0.18, 0, 0), 0.5);
  for (const x of [-1, 1]) for (const y of [-1, 1]) kit.add(new THREE.SphereGeometry(0.014, 8, 6), DARK, [x * 0.14, SHELL.y + 0.12 + y * 0.08, -0.693 + y * 0.014], undefined, { line: 0 });
  // The ring that locks it onto the suit.
  kit.add(new THREE.TorusGeometry(0.375, 0.05, 12, 44).rotateX(Math.PI / 2).scale(1, 1, 0.94), STEEL, [0, -0.13, 0.01], undefined, { round: true, rust: 0.4 });
  kit.add(new THREE.TorusGeometry(0.4, 0.024, 8, 44).rotateX(Math.PI / 2).scale(1, 1, 0.94), BRASS, [0, -0.17, 0.01], undefined, { round: true });
}

// ── What is on the layers ────────────────────────────────────────────────────

/** A bag with a flap on a surface: from the outside, `mid` around it and so far down. */
function pocket(kit: Kit, on: Surface, mid: number, down: number, [wide, high]: readonly [number, number], off: number, color: number): void {
  kit.cloth(slab(on, [mid - wide / 2, mid + wide / 2], [down, down + high], [off - 0.01, off + 0.05], [6, 4]), color, 0.7);
  kit.cloth(slab(on, [mid - wide * 0.56, mid + wide * 0.56], [down - 0.012, down + high * 0.42], [off, off + 0.063], [6, 2]), color);
  kit.cloth(slab(on, [mid - wide * 0.1, mid + wide * 0.1], [down + high * 0.32, down + high * 0.5], [off + 0.05, off + 0.074], [2, 2]), DARK, 0, 0.004);
}

type Kits = Readonly<Record<Joint, Kit>>;

function outerParts(kits: Kits, color: number): void {
  const T = THICK.outer;
  for (const [side, arm, leg] of [[-1, kits.leftArm, kits.leftLeg], [1, kits.rightArm, kits.rightLeg]] as const) {
    const [onA, onL] = [onArm(side), onLeg(side)];
    const front = frontOf(side);
    const band = (kit: Kit, on: Surface, down: number, high: number, tint: number, off = T): void => { kit.cloth(slab(on, ALL, [down, down + high], [off - 0.02, off + 0.013], [28, 2]), tint, 0.2); };
    // Its arm: a small screen or a pocket at the shoulder, gold bands, and a ribbed pad behind the elbow.
    band(arm, onA, armDown(0.115), 0.03, GOLD);
    arm.cloth(slab(onA, [-front - 1.15, -front + 1.15], [armDown(0.165), armDown(0.27)], [T - 0.02, T + 0.034], [12, 24], 5), DARK);
    band(arm, onA, armDown(0.3), 0.03, GOLD);
    if (side > 0) {
      arm.cloth(slab(onA, [-0.42, 0.42], [armDown(0.01), armDown(0.09)], [T - 0.02, T + 0.028], [6, 3]), DARK);
      for (const [a, wide, y] of [[-0.12, 0.34, 0.028], [0.2, 0.14, 0.028], [-0.18, 0.22, 0.05], [0.1, 0.22, 0.05], [-0.08, 0.42, 0.071]] as const) arm.light(fromCloth(slab(onA, [a - wide / 2, a + wide / 2], [armDown(y - 0.006), armDown(y + 0.006)], [T, T + 0.031], [3, 2])), AMBER);
    } else pocket(arm, onA, 0, armDown(0.005), [0.8, 0.095], T, color);
    // The glove, with a dark cuff.
    arm.cloth(slab(onA, ALL, [armDown(0.37), armDown(0.425)], [T - 0.03, T - 0.002], [24, 2]), DARK);
    const paw: At = [side * -0.022, -0.48, 0.012];
    arm.add(new THREE.SphereGeometry(0.152, 20, 14).scale(1.02, 1.06, 1.06), WHITE, paw, undefined, { round: true, rust: 0.2 });
    arm.add(new THREE.SphereGeometry(0.062, 14, 10).scale(1, 1.35, 1), WHITE, [paw[0] - side * 0.09, paw[1] + 0.02, paw[2] + 0.1], turned(0.4, 0, side * 0.4), { round: true });
    for (const x of [-0.05, 0, 0.05]) arm.add(new THREE.BoxGeometry(0.008, 0.075, 0.012), DARK, [paw[0] + x, paw[1] - 0.1, paw[2] + 0.115], turned(0.75, 0, 0), { line: 0 });
    if (side < 0) {
      // The computer at its wrist.
      const c = front * 0.55;
      arm.cloth(slab(onA, [c - 0.52, c + 0.52], [armDown(0.29), armDown(0.385)], [T - 0.02, T + 0.05], [6, 4]), STEEL, 0.4);
      arm.light(fromCloth(slab(onA, [c - 0.38, c + 0.02], [armDown(0.308), armDown(0.368)], [T, T + 0.054], [4, 3])), AMBER);
      for (const a of [0.16, 0.34]) for (const y of [0.312, 0.332, 0.352]) arm.cloth(slab(onA, [c + a - 0.055, c + a + 0.055], [armDown(y), armDown(y + 0.013)], [T, T + 0.056], [2, 2]), BLACK, 0, 0);
    }

    // Its leg: a bag at the thigh, a pad in front of the knee and a ribbed one behind it, and gold bands.
    // (The legs are close to one another: what is on them is a little to the outside.)
    const knee = front * 0.8;
    band(leg, onL, legDown(0.16), 0.03, GOLD);
    pocket(leg, onL, 0.1, legDown(0.0), [0.85, 0.13], T, color);
    leg.cloth(slab(onL, [knee - 0.72, knee + 0.72], [legDown(0.225), legDown(0.375)], [T - 0.02, T + 0.036], [12, 4]), 0x8c9091, 0.6);
    leg.cloth(slab(onL, [knee - 0.5, knee + 0.5], [legDown(0.25), legDown(0.35)], [T, T + 0.052], [10, 4]), 0x9da1a0, 0.6);
    leg.cloth(slab(onL, [-knee - 0.8, -knee + 0.8], [legDown(0.235), legDown(0.36)], [T - 0.02, T + 0.026], [14, 28], 6), DARK);
    band(leg, onL, legDown(0.425), 0.026, GOLD);
    boot(leg, side, 0xb7bab6, 1);
  }
  // A gold band around the hips would be hidden by the belt: only a seam down its front, and one across the chest.
  kits.torso.cloth(slab(onTorso, [-0.02, 0.02], [0.05, downTo(-0.34)], [T - 0.01, T + 0.006], [2, 20]), 0xb9b4a6, 0, 0.003);
}

/** A boot, with a thick sole that is cut in, and a strap over it. It stands where the fox's foot does. */
function boot(kit: Kit, side: -1 | 1, color: number, big: number): void {
  const turn = turned(0, side * 0.09, 0);
  const on = (x: number, y: number, z: number): At => [x + Math.sin(side * 0.09) * z, y, 0.04 + z];
  kit.add(new THREE.CylinderGeometry(0.2 * big, 0.205 * big, 0.17, 26), color, [0, -0.545, 0.0], undefined, { rust: 0.5 });
  const foot = new THREE.SphereGeometry(0.2 * big, 28, 18, 0, 2 * Math.PI, 0, Math.PI / 2).scale(1.05, 0.95, 1.4);
  kit.add(foot, color, on(0, -0.675, 0.045), turn, { round: true, rust: 0.7 });
  const sole = (grow: number): THREE.BufferGeometry => new THREE.CylinderGeometry(0.21 * big + grow, 0.205 * big + grow, 0.075, 30).scale(1.05, 1, 1.4);
  kit.add(sole(0), BLACK, on(0, -0.695, 0.045), turn);
  for (let i = 0; i < 5; i++) kit.box(0.44 * big * Math.sqrt(Math.max(0.1, 1 - ((i - 2) * 0.42) ** 2)), 0.03, 0.035, 0x3b4046, on(0, -0.722, 0.045 + (i - 2) * 0.115), turn);
  // (The strap goes over the instep, and its buckle is outside.)
  kit.add(new THREE.TorusGeometry(0.205 * big, 0.022, 8, 30, Math.PI).scale(1.03, 0.95, 2.2), DARK, on(0, -0.675, 0.09), turn, { round: true });
  kit.box(0.03, 0.06, 0.07, STEEL, on(side * 0.215 * big, -0.62, 0.09), turn);
}

function pressureParts(kits: Kits): void {
  const T = THICK.pressure;
  for (const [side, arm, leg] of [[-1, kits.leftArm, kits.leftLeg], [1, kits.rightArm, kits.rightLeg]] as const) {
    const [onA, onL] = [onArm(side), onLeg(side)];
    // Bellows at its joints, and straps along it that keep it from blowing up.
    arm.cloth(slab(onA, ALL, [armDown(0.14), armDown(0.27)], [T - 0.02, T + 0.024], [26, 30], 5), 0x5a6068);
    leg.cloth(slab(onL, ALL, [legDown(0.23), legDown(0.37)], [T - 0.02, T + 0.024], [28, 30], 5), 0x5a6068);
    for (const a of [-0.9, 0.9]) {
      arm.cloth(slab(onA, [a - 0.09, a + 0.09], [armDown(-0.02), armDown(0.36)], [T - 0.01, T + 0.01], [2, 16]), STRAP, 0, 0.003);
      leg.cloth(slab(onL, [a - 0.08, a + 0.08], [legDown(-0.02), legDown(0.46)], [T - 0.01, T + 0.01], [2, 16]), STRAP, 0, 0.003);
    }
    arm.cloth(slab(onA, ALL, [armDown(0.345), armDown(0.39)], [T - 0.02, T + 0.02], [26, 2]), STEEL);
    arm.add(new THREE.SphereGeometry(0.146, 24, 18).scale(1, 1.06, 1.03), 0x5a6068, [side * -0.022, -0.475, 0.012], undefined, { round: true });
    boot(leg, side, 0x5a6068, 0.9);
  }
  for (const a of [-0.62, 0.62, Math.PI - 0.62, Math.PI + 0.62]) kits.torso.cloth(slab(onTorso, [a - 0.05, a + 0.05], [0.04, downTo(-0.3)], [T - 0.01, T + 0.01], [2, 22]), STRAP, 0, 0.003);
  kits.torso.cloth(slab(onTorso, [-Math.PI, Math.PI], [downTo(-0.1), downTo(-0.16)], [T - 0.01, T + 0.012], [40, 2]), STRAP);
  collar(kits.torso);
}
/** The ring at the neck that a helmet locks onto. */
const collar = (kit: Kit): void => { kit.add(new THREE.TorusGeometry(0.3, 0.035, 10, 40).rotateX(Math.PI / 2).scale(1, 1, 0.92), STEEL, [0, 0.35, 0.01], undefined, { round: true }); };

/** The tubes that cool whoever is in it, in snakes over all of it. */
function coolingParts(kits: Kits): void {
  const off = THICK.cooling + 0.007;
  const snake = (kit: Kit, on: Surface, [a0, a1]: readonly [number, number], [d0, d1]: readonly [number, number], turns: number): void => {
    const steps = turns * 12;
    kit.pipe(Array.from({ length: steps + 1 }, (_, i): At => {
      const k = (i / steps) * turns;
      const way = Math.floor(k) % 2 === 0 ? k % 1 : 1 - (k % 1);
      return on(a0 + (a1 - a0) * (0.5 - 0.5 * Math.cos(Math.PI * way)), d0 + ((d1 - d0) * i) / steps, off);
    }), 0.0085, 0x4fa3c7);
  };
  for (const [from, to] of [[-1.25, -0.12], [0.12, 1.25], [Math.PI - 1.25, Math.PI - 0.12], [Math.PI + 0.12, Math.PI + 1.25]] as const) snake(kits.torso, onTorso, [from, to], [0.1, downTo(-0.3)], 9);
  for (const [side, arm, leg] of [[-1, kits.leftArm, kits.leftLeg], [1, kits.rightArm, kits.rightLeg]] as const) {
    snake(arm, onArm(side), [-1.4, 1.4], [armDown(0), armDown(0.36)], 7);
    snake(leg, onLeg(side), [-1.4, 1.4], [legDown(0.02), legDown(0.48)], 7);
  }
  kits.torso.add(new THREE.TorusGeometry(0.27, 0.02, 8, 36).rotateX(Math.PI / 2).scale(1, 1, 0.92), 0x3b4046, [0, 0.35, 0.01], undefined, { round: true });
  // Where the water goes in and out.
  for (const x of [-0.05, 0.05]) kits.torso.rod(0.022, 0.05, x < 0 ? BLUE : RED, [x, 0.03, 0.4], AHEAD);
}

// ── The packs ────────────────────────────────────────────────────────────────

/** The frame on its back, m: half as wide, and its outline from the side, z and y, from its top at the fox's back around. */
const FRAME = { x: 0.47, side: [[-0.5, 0.5], [-0.84, 0.5], [-1, 0.3], [-1, -0.3], [-0.84, -0.48], [-0.5, -0.48]] } as const;
const BOTTLE = { r: 0.165, x: 0.19, z: -0.745, y: 0.0, long: 0.42 } as const;
/** Letters of small bars, as wide and high as 1: H, O and 2. */
const LETTERS: Readonly<Record<'H' | 'O' | '2', ReadonlyArray<readonly [x: number, y: number, w: number, h: number]>>> = {
  H: [[-0.4, 0, 0.24, 1], [0.4, 0, 0.24, 1], [0, 0, 0.8, 0.2]],
  O: [[-0.4, 0, 0.24, 1], [0.4, 0, 0.24, 1], [0, 0.4, 0.8, 0.2], [0, -0.4, 0.8, 0.2]],
  2: [[0, 0.4, 1, 0.2], [0.4, 0.2, 0.24, 0.5], [0, 0, 1, 0.2], [-0.4, -0.2, 0.24, 0.5], [0, -0.4, 1, 0.2]],
};

function lifePack(kit: Kit): void {
  const { x: X, side } = FRAME;
  const RUSTY = 0.8;
  for (const s of [-1, 1]) {
    side.forEach(([z, y], i) => {
      const [z1, y1] = side[(i + 1) % side.length];
      kit.beam([s * X, y, z], [s * X, y1, z1], 0.046, STEEL, RUSTY);
      kit.box(0.06, 0.075, 0.075, 0x7d6149, [s * X, y, z], turned(i * 0.52, 0, 0), 0.8);
    });
    kit.beam([s * X, 0.2, -0.5], [s * X, 0.2, -1], 0.04, STEEL, RUSTY).beam([s * X, -0.24, -0.5], [s * X, -0.24, -1], 0.04, STEEL, RUSTY);
  }
  for (const [z, y] of [...side, [-1, 0.2], [-1, -0.24]] as const) kit.beam([-X, y, z], [X, y, z], 0.046, STEEL, RUSTY);
  for (const y of [0.2, -0.24]) for (const x of [-0.4, -0.2, 0, 0.2, 0.4]) kit.add(new THREE.SphereGeometry(0.011, 8, 6), DARK, [x, y, -1.026], undefined, { line: 0 });
  // The plate at its back, with what is bolted to it.
  kit.box(0.86, 0.9, 0.04, DARK, [0, 0.01, -0.5]).box(0.5, 0.5, 0.09, 0x6b727a, [0, 0.02, -0.545], undefined, 0.6);

  // One cylinder for each gas. (From behind, hydrogen is at the left.)
  for (const [s, tint, letter] of [[1, RED, 'H'], [-1, BLUE, 'O']] as const) {
    const [x, z, r, half] = [s * BOTTLE.x, BOTTLE.z, BOTTLE.r, BOTTLE.long / 2];
    kit.add(new THREE.LatheGeometry([[0.0001, -half - 0.12], [0.07, -half - 0.112], [0.125, -half - 0.075], [r - 0.012, -half - 0.03], [r, -half + 0.02], [r, half - 0.02], [r - 0.014, half + 0.035], [0.12, half + 0.082], [0.075, half + 0.115], [0.05, half + 0.13], [0.05, half + 0.165], [0.0001, half + 0.165]].map(([a, b]) => new THREE.Vector2(a, b)), 30), 0xa3a9ae, [x, BOTTLE.y, z], undefined, { round: true, rust: 0.9 });
    kit.add(new THREE.CylinderGeometry(r + 0.005, r + 0.005, 0.2, 30, 1, true), tint, [x, 0.06, z], undefined, { line: 0, rust: 0.25 });
    for (const y of [-0.13, 0.18]) kit.add(new THREE.CylinderGeometry(r + 0.006, r + 0.006, 0.026, 30, 1, true), BRASS, [x, y, z], undefined, { line: 0 });
    // (Seen from behind, +x is at the left.)
    const write = (what: 'H' | 'O' | '2', left: number, y: number, high: number): void => {
      for (const [a, b, w, h] of LETTERS[what]) {
        const at = left - a * high * 0.62;
        kit.add(new THREE.BoxGeometry(w * high * 0.62, h * high, 0.008), 0xf1ead8, [x + at, y + b * high, z - Math.sqrt((r + 0.008) ** 2 - at ** 2)], turned(0, -Math.asin(at / (r + 0.008)), 0), { line: 0 });
      }
    };
    write(letter, 0.035, 0.07, 0.115);
    write('2', -0.056, 0.04, 0.058);
    // Its valve on top, and where it is filled.
    kit.box(0.075, 0.06, 0.075, BRASS, [x, half + 0.195, z]);
    wheel(kit, 0.062, [x, half + 0.21, z]);
    kit.rod(0.026, 0.07, BRASS, [x, -half - 0.14, z]).pipe([[x, -half - 0.17, z], [x * 0.9, -half - 0.19, z - 0.03], [x * 0.45, -half - 0.16, z - 0.1], [x * 0.25, -half - 0.05, z - 0.13]], 0.014, COPPER);
    kit.pipe([[x - s * 0.04, half + 0.195, z], [x * 0.55, half + 0.195, z - 0.02], [x * 0.25, half + 0.175, z - 0.05]], 0.02, BRASS);
  }
  // Between them: gauges, a box with a switch, and a valve.
  gauge(kit, 0.082, [0, 0.385, -0.86], turned(-Math.PI / 2, 0, 0), 0.7);
  kit.pipe([[0, 0.31, -0.84], [0.01, 0.24, -0.83], [0, 0.17, -0.85]], 0.016, COPPER);
  gauge(kit, 0.07, [0, 0.1, -0.9], turned(-Math.PI / 2, 0, 0), -0.6);
  kit.rod(0.028, 0.08, BRASS, [0, 0.03, -0.88]).box(0.13, 0.12, 0.09, 0xb7ad97, [0, -0.045, -0.89], undefined, 0.5).box(0.05, 0.045, 0.02, RED, [0, -0.045, -0.94]);
  kit.rod(0.042, 0.09, BRASS, [0, -0.15, -0.89]).rod(0.05, 0.09, BRASS, [0.02, -0.15, -0.93], AHEAD).rod(0.032, 0.094, BLACK, [0.02, -0.15, -0.932], AHEAD, { line: 0 });
  kit.pipe([[0, -0.19, -0.88], [0.02, -0.3, -0.87], [0.09, -0.4, -0.78], [0.12, -0.42, -0.6]], 0.036, HOSE, 9);
  // Pipes up its sides, and a small screen on each.
  for (const s of [-1, 1]) {
    kit.box(0.05, 0.62, 0.17, 0x6b727a, [s * 0.44, 0.02, -0.57], undefined, 0.6);
    kit.light(new THREE.BoxGeometry(0.012, 0.09, 0.055), AMBER, [s * 0.469, 0.14, -0.57]);
    kit.pipe([[s * 0.48, -0.2, -0.63], [s * 0.485, -0.02, -0.63], [s * 0.485, 0.16, -0.63], [s * 0.45, 0.2, -0.63]], 0.014, COPPER);
  }

  // Hoses: from its sides around to the chest, and up to the helmet.
  for (const s of [-1, 1]) {
    kit.rod(0.045, 0.04, BRASS, [s * 0.45, -0.17, -0.49], AHEAD);
    kit.pipe([[s * 0.45, -0.17, -0.46], [s * 0.5, -0.24, -0.36], [s * 0.53, -0.3, -0.12], [s * 0.51, -0.27, 0.12], [s * 0.42, -0.17, 0.32], [s * 0.3, -0.07, 0.42], [s * 0.2, -0.03, 0.46]], 0.034, HOSE, 24);
    kit.pipe([[s * 0.2, 0.42, -0.5], [s * 0.2, 0.52, -0.55], [s * 0.15, 0.6, -0.62], [s * 0.06, 0.64, -0.655]], 0.028, HOSE, 8);
  }
  // The box on its chest.
  const T = THICK.outer;
  const tip = turned(-0.24, 0, 0);
  const on = (x: number, y: number, z: number): At => new THREE.Vector3(x, y, z).applyEuler(tip).add(new THREE.Vector3(0, -0.02, 0.5)).toArray();
  kit.box(0.4, 0.25, 0.13, 0xa9adab, on(0, 0, 0), tip, 0.5).box(0.35, 0.2, 0.015, DARK, on(0, 0, 0.066), tip);
  gauge(kit, 0.048, on(-0.105, 0.035, 0.06), turned(Math.PI / 2 - 0.24, 0, 0), 0.4);
  kit.light(new THREE.BoxGeometry(0.12, 0.07, 0.008), AMBER, on(0.04, 0.04, 0.076), tip);
  // (The amber panel is the dock for a phone: SuitLook.showRadio.)
  for (const x of [0.12, 0.152]) kit.box(0.014, 0.034, 0.02, 0xdfe3e0, on(x, 0.045, 0.078), tip);
  for (const [i, x] of [-0.12, -0.05, 0.02].entries()) kit.rod(0.02, 0.03, [RED, 0xdfe3e0, BRASS][i], on(x, -0.052, 0.08), turned(Math.PI / 2 - 0.24, 0, 0), { sides: 14 });
  kit.box(0.09, 0.022, 0.014, GOLD, on(0.11, -0.052, 0.076), tip);

  // Its harness: over the shoulders, around the hips and under the legs.
  for (const s of [-1, 1]) {
    const line = new THREE.CatmullRomCurve3(([[0.2, 0.26, -0.48], [0.235, 0.36, -0.34], [0.26, 0.425, -0.12], [0.275, 0.4, 0.06], [0.275, 0.29, 0.24], [0.255, 0.15, 0.39], [0.22, 0.05, 0.45]] as const).map(([x, y, z]) => new THREE.Vector3(s * x, y, z)));
    kit.add(ribbon(line, 0.075, 0.022), 0x6d4d36, [0, 0, 0], undefined, { round: true });
    kit.box(0.1, 0.055, 0.03, BRASS, [s * 0.275, 0.29, 0.268], turned(-0.9, 0, 0));
  }
  kit.cloth(slab(onTorso, ALL, [downTo(-0.215), downTo(-0.285)], [T - 0.01, T + 0.02], [44, 2]), STRAP);
  kit.box(0.12, 0.085, 0.03, STEEL, onTorso(0, downTo(-0.25), T + 0.03), turned(0.35, 0, 0));
}

/** A flat strap along a line, that lies on what is under it. */
function ribbon(line: THREE.CatmullRomCurve3, wide: number, thick: number): THREE.BufferGeometry {
  const tube = new THREE.TubeGeometry(line, 40, 1, 8);
  const { position } = tube.attributes;
  const [mid, off] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < position.count; i++) {
    line.getPointAt(Math.min(1, Math.floor(i / 9) / 40), mid);
    off.fromBufferAttribute(position, i).sub(mid);
    // (Across is x, near enough: a strap goes over the shoulder, front to back.)
    const x = off.x;
    off.x = 0;
    off.multiplyScalar(thick / 2).x = (x * wide) / 2;
    position.setXYZ(i, mid.x + off.x, mid.y + off.y, mid.z + off.z);
  }
  tube.computeVertexNormals();
  return tube;
}

/** Straps from the frame around each thigh. */
function thighStraps(kits: Kits): void {
  for (const [side, leg] of [[-1, kits.leftLeg], [1, kits.rightLeg]] as const) {
    leg.add(new THREE.TorusGeometry(0.245, 0.02, 8, 40).scale(1, 1, 1.7).rotateX(Math.PI / 2), STRAP, [0, -0.09, 0], turned(0.2, 0, side * -0.32), { round: true });
  }
}

/** Where the eight thrusters are, from the torso, and which way each blows. (spacewalk.ts lights those that push where one goes.) */
export const THRUSTERS: ReadonlyArray<{ at: At; way: At }> = [-1, 1].flatMap((x) => [1, -1].flatMap((y) => [1, -1].map((z) => {
  const way = new THREE.Vector3(x * 0.85, y * 0.42, z * (z > 0 ? 0.62 : 0.8)).normalize();
  return { at: [x * 0.6, y > 0 ? 0.35 : -0.38, z > 0 ? -0.55 : -0.93] as const, way: way.toArray() as At };
})));

function thrusterPack(kit: Kit): void {
  for (const { at, way } of THRUSTERS) {
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(...way));
    const [x, y, z] = at;
    kit.box(0.13, 0.14, 0.13, 0x767d85, [x - Math.sign(x) * 0.06, y, z], undefined, 0.6);
    kit.rod(0.05, 0.1, STEEL, [x + way[0] * 0.03, y + way[1] * 0.03, z + way[2] * 0.03], turn.clone().multiply(new THREE.Quaternion().setFromEuler(turned(0, 0, -Math.PI / 2))));
    const cone = turnedShape('nozzle', 0x9aa1a8, 0x3a3f45, 0.19, 0.2, 7, 14).translate(0, -0.1, 0);
    kit.add(cone, 0x9aa1a8, [x + way[0] * 0.14, y + way[1] * 0.14, z + way[2] * 0.14], turn, { round: true, rust: 0.25 });
    // (Black in it.)
    kit.add(new THREE.CircleGeometry(0.078, 20).rotateY(Math.PI / 2), 0x23262a, [x + way[0] * 0.215, y + way[1] * 0.215, z + way[2] * 0.215], turn, { line: 0 });
    for (const d of [-0.035, 0.035]) kit.pipe([[x - Math.sign(x) * 0.08, y + (y > 0 ? -0.06 : 0.06), z + d], [x - Math.sign(x) * 0.09, y + (y > 0 ? -0.12 : 0.12), z + d], [Math.sign(x) * 0.47, y + (y > 0 ? -0.15 : 0.15), z + d]], 0.011, COPPER);
  }
  // Two arms out of thin beams, with a hand control on each.
  for (const s of [-1, 1]) {
    const [x, y] = [s * 0.62, -0.27];
    const [from, to] = [-0.46, 0.2];
    kit.box(0.13, 0.15, 0.11, 0x767d85, [s * 0.575, y, -0.49], undefined, 0.6);
    for (const [dx, dy] of [[-0.035, -0.045], [0.035, -0.045], [-0.035, 0.045], [0.035, 0.045]] as const) kit.beam([x + dx, y + dy, from], [x + dx, y + dy, to], 0.018, STEEL, 0.6);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
      for (const dx of [-0.035, 0.035]) kit.beam([x + dx, y + (i % 2 ? 0.045 : -0.045), a], [x + dx, y + (i % 2 ? -0.045 : 0.045), b], 0.012, STEEL);
    }
    for (const z of [from + 0.1, (from + to) / 2, to]) kit.box(0.1, 0.12, 0.035, 0x767d85, [x, y, z], undefined, 0.6);
    kit.box(0.16, 0.1, 0.17, 0x767d85, [s * 0.585, y - 0.015, to + 0.1], undefined, 0.7);
    // A bar to hold on to, in front of the paw.
    kit.beam([s * 0.64, y - 0.01, to + 0.17], [s * 0.64, y + 0.17, to + 0.27], 0.03, STEEL, 0.5).beam([s * 0.64, y + 0.17, to + 0.27], [s * 0.45, y + 0.17, to + 0.27], 0.03, STEEL);
    // The stick, that the paw is at.
    kit.rod(0.045, 0.04, HOSE, [s * 0.54, y + 0.05, to + 0.12], undefined, { top: 0.028 }).rod(0.024, 0.26, BLACK, [s * 0.528, y + 0.18, to + 0.125]);
    kit.box(0.06, 0.05, 0.1, BLACK, [s * 0.52, y + 0.31, to + 0.13]).rod(0.018, 0.02, RED, [s * 0.52, y + 0.342, to + 0.12]);
    kit.pipe([[s * 0.6, y - 0.05, from + 0.05], [s * 0.6, y - 0.13, from + 0.25], [s * 0.6, y - 0.13, 0.05], [s * 0.585, y - 0.06, to + 0.08]], 0.011, HOSE);
  }
}

/** 📻 What the phone in the dock on its chest shows: the channel of the radio, or null while that is off, and the light beside it. */
export interface ChestRadio {
  channel: number | null;
  light: Light;
}
const CHEST_TILT = -0.24;
/** The phone lies in it on its side, over the amber panel. */
const PHONE_AT = new THREE.Vector3(0.055, 0.035, 0.088).applyEuler(turned(CHEST_TILT, 0, 0)).add(new THREE.Vector3(0, -0.02, 0.5));

class ChestPhone {
  readonly group = new THREE.Group();
  private readonly picture: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly looks: THREE.Material[];
  private shown = '';
  constructor(shades: THREE.Texture | null) {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [160, 80];
    this.picture = canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const [body, jaw, glass] = [new THREE.MeshToonMaterial({ color: 0x20242e, gradientMap: shades }), new THREE.MeshToonMaterial({ color: STEEL, gradientMap: shades }), new THREE.MeshBasicMaterial({ map: this.texture })];
    this.looks = [body, jaw, glass];
    const put = (geometry: THREE.BufferGeometry, look: THREE.Material, x: number, z: number): void => {
      const mesh = new THREE.Mesh(geometry, look);
      mesh.position.set(x, 0, z);
      mesh.raycast = () => undefined;
      this.group.add(mesh);
    };
    put(new THREE.BoxGeometry(0.215, 0.118, 0.022), body, 0, 0);
    put(new THREE.PlaneGeometry(0.19, 0.095), glass, 0, 0.0115);
    for (const s of [-1, 1]) put(new THREE.BoxGeometry(0.014, 0.075, 0.034), jaw, s * 0.112, 0.001);
    this.group.position.copy(PHONE_AT);
    this.group.rotation.x = CHEST_TILT;
  }
  show({ channel, light }: ChestRadio): void {
    const [g, key] = [this.picture, `${channel} ${light}`];
    if (!g || key === this.shown) return;
    this.shown = key;
    g.fillStyle = '#0a0d14';
    g.fillRect(0, 0, 160, 80);
    g.fillStyle = channel === null ? '#5b4a30' : '#ffb23e';
    g.textBaseline = 'middle';
    g.font = 'bold 26px monospace';
    g.fillText('CH', 12, 42);
    g.font = 'bold 66px monospace';
    g.fillText(channel === null ? '-' : `${channel}`, 58, 44);
    g.fillStyle = LIGHTS[light];
    g.beginPath();
    g.arc(130, 40, 15, 0, 2 * Math.PI);
    g.fill();
    this.texture.needsUpdate = true;
  }
  dispose(): void {
    this.texture.dispose();
    for (const look of this.looks) look.dispose();
  }
}

// ── All of it ────────────────────────────────────────────────────────────────

/** What most of its fabric is of: its bags are of that, too. */
function colorIn({ knit }: Garment): number {
  const many = countsOf(knit.stitches);
  return looksOf(knit)[many.indexOf(Math.max(...many))].color;
}

/** What a thruster blows out, 1 m of it along y: wider and fainter the further it is. */
function jet(): THREE.BufferGeometry {
  const jet = new THREE.CylinderGeometry(0.17, 0.06, 1, 14, 6, true).translate(0, 0.5, 0);
  const at = jet.getAttribute('position');
  const colors = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) colors.set([0.55, 0.8, 1].map((c) => c * 0.8 * (1 - at.getY(i)) ** 1.6), i * 3);
  return jet.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

export class SuitLook {
  /** What goes on each joint. */
  readonly on: Readonly<Record<Joint, THREE.Group>>;
  /** Only the outermost layer is to be seen, and gloves and boots are on that. */
  readonly layer: SuitLayer | null;
  private readonly cloth: KnitCloth | null = null;
  private readonly looks: THREE.Material[] = [];

  /** `shades`: how the fox itself is lit. */
  constructor(readonly parts: SuitOn, private readonly shades: THREE.Texture | null, edge?: THREE.Material) {
    this.on = Object.fromEntries(JOINTS.map((joint) => [joint, new THREE.Group()])) as Record<Joint, THREE.Group>;
    const kits = Object.fromEntries(JOINTS.map((joint) => [joint, new Kit()])) as Record<Joint, Kit>;
    this.layer = [...SUIT_LAYERS].reverse().find((layer) => parts.get(layer)) ?? null;
    const skin = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: shades, emissive: 0xffffff, emissiveIntensity: 0.03, side: THREE.DoubleSide });
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true });
    const line = edge ?? new THREE.MeshBasicMaterial({ color: 0x2c2a2e, side: THREE.BackSide });
    this.looks.push(skin, glow, ...(edge ? [] : [line]));

    const garment = this.layer && parts.get(this.layer);
    if (this.layer && garment) {
      const fabric = new THREE.MeshToonMaterial({ gradientMap: shades, side: THREE.DoubleSide });
      this.looks.push(fabric);
      this.cloth = knitCloth(fabric, 0.08, this.layer !== 'cooling');
      this.cloth.show(garment.knit);
      const { torso, arms, legs } = suitCloth(garment);
      for (const [joint, cloth] of [['torso', torso], ['leftArm', arms[0]], ['rightArm', arms[1]], ['leftLeg', legs[0]], ['rightLeg', legs[1]]] as const) {
        const made = fromCloth(cloth);
        const shell = new THREE.Mesh(around(made, 0.01), line);
        shell.renderOrder = -1;
        this.on[joint].add(new THREE.Mesh(made, fabric), shell);
      }
      if (this.layer === 'outer') outerParts(kits, colorIn(garment));
      else if (this.layer === 'pressure') pressureParts(kits);
      else coolingParts(kits);
      if (this.layer === 'outer' && !parts.has('helmet')) collar(kits.torso);
    }
    if (parts.has('helmet')) {
      helmet(kits.head);
      this.on.head.add(new THREE.Mesh(visor(), this.gold(shades)));
    }
    if (parts.has('life-pack')) {
      lifePack(kits.torso);
      if (this.layer === 'outer') thighStraps(kits);
    }
    if (parts.has('thruster-pack')) thrusterPack(kits.torso);
    for (const joint of JOINTS) for (const mesh of kits[joint].meshes(skin, line, glow)) this.on[joint].add(mesh);
    for (const joint of JOINTS) this.on[joint].traverse((part) => { part.raycast = () => undefined; });
  }

  /** What comes out of its thrusters, one flame for each, once they have burned. */
  private flames: THREE.Mesh[] | null = null;
  /** 🔥 Its thrusters push it that way, `x` to its right, `y` up and `z` ahead, or are off (null). */
  burn(push: { x: number; y: number; z: number } | null): void {
    if (!this.parts.has('thruster-pack') || (!push && !this.flames)) return;
    if (!this.flames) {
      const look = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      this.looks.push(look);
      this.flames = THRUSTERS.map(({ at, way }) => {
        const flame = new THREE.Mesh(jet(), look);
        flame.position.set(...at).addScaledVector(new THREE.Vector3(...way), 0.24);
        flame.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...way));
        flame.raycast = () => undefined;
        this.on.torso.add(flame);
        return flame;
      });
    }
    this.flames.forEach((flame, i) => {
      const [x, y, z] = THRUSTERS[i].way;
      // (Its right is at −x: it looks along +z.)
      const against = push ? x * push.x - y * push.y - z * push.z : 0;
      flame.visible = against > 0.25;
      flame.scale.set(1, Math.max(0.01, against * (0.5 + 0.18 * Math.random())), 1);
    });
  }

  /** 📻 The phone in the dock on its chest, once somebody is in it who has one. */
  private phone: ChestPhone | null = null;
  showRadio(radio: ChestRadio): void {
    if (!this.parts.has('life-pack')) return;
    if (!this.phone) this.on.torso.add((this.phone = new ChestPhone(this.shades)).group);
    this.phone.show(radio);
  }

  private gold(shades: THREE.Texture | null): THREE.Material {
    const look = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: shades, emissive: 0x7a4a10, emissiveIntensity: 0.5, side: THREE.DoubleSide });
    this.looks.push(look);
    return look;
  }

  dispose(): void {
    this.cloth?.dispose();
    this.phone?.dispose();
    for (const look of this.looks) look.dispose();
    for (const joint of JOINTS) {
      this.on[joint].removeFromParent();
      this.on[joint].traverse((part) => { if (part instanceof THREE.Mesh) part.geometry.dispose(); });
    }
  }
}
