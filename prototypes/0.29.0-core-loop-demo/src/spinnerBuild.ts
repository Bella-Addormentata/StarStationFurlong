/**
 * 🧵 The SPINNING MACHINE, after a picture that Dorkmo sent (2026-12-31: "maybe something like this but smaller?"): a gray
 * cabinet with the gears at one end and a cream one at the other, with a CRT in it, and between them a frame of steel. Four
 * bobbins of raw fiber hang at the top of that, the threads run down over rollers of brass and copper, and onto four cones.
 *
 * What is in it is to be seen on it: raw materials lie in the hopper on the gray cabinet, the bobbins are as thick as there is
 * something to spin, and the cones fill up in the colour of the yarn. The rollers and the cones turn while it is at work.
 * What the CRT shows is spinScreen.ts's.
 *
 * Local frame (rot 0): the player stands at −z, so their left is +x. (World shows every part of a piece anew in each
 * frame: what is not to be seen is as good as nothing in size.)
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildCone, wound } from './coneBuild';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { placeScreen, type MachineScreen } from './machineScreen';
import { oreInfo } from './ore';
import { partSpun } from './spinning';
import { spinnerState, type SpinnerState } from './spinnerState';
import { paintSpin, type SpinView } from './spinScreen';
import { MOST_SPOOLS, STUFFS, has, isGas, spoolsOf, spun, yarnLook, type YarnKind } from './yarn';
import { isKnownYarn } from './yarnsFound';

const NONE = 1e-4;
type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));
/** A bar from one point to another. */
function bar(from: readonly [number, number, number], to: readonly [number, number, number], thick: number, round = false): THREE.BufferGeometry {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const long = a.distanceTo(b);
  const geometry = round ? new THREE.CylinderGeometry(thick / 2, thick / 2, long, 10) : new THREE.BoxGeometry(thick, long, thick);
  return geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())).translate(...a.add(b).multiplyScalar(0.5).toArray());
}
/** A cabinet whose front leans back over a height: seen from the side, and as wide as it is. */
function leaning(wide: number, x: number, [low, bend, high]: readonly [number, number, number], [front, back, top]: readonly [number, number, number]): THREE.BufferGeometry {
  const side = new THREE.Shape([new THREE.Vector2(front, low), new THREE.Vector2(back, low), new THREE.Vector2(back, high), new THREE.Vector2(top, high), new THREE.Vector2(front, bend)]);
  // (Its shape is in z and y: turned, so that it goes along x.)
  return new THREE.ExtrudeGeometry(side, { depth: wide, bevelEnabled: false }).applyMatrix4(new THREE.Matrix4().set(0, 0, -1, x + wide / 2, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)).toNonIndexed();
}
const flatSided = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const all = mergeGeometries(list.map((one) => {
    const plain = one.index ? one.toNonIndexed() : one;
    plain.deleteAttribute('uv');
    return plain;
  }));
  all.computeVertexNormals();
  return all;
};

/** Where the four threads are. */
const AT = [0.36, 0.12, -0.12, -0.36] as const;
const GRAY_X = 0.72;
const CREAM_X = -0.73;

/** Somebody is at it, on this game: what they do paints its screen. */
export interface SpinnerHandle {
  readonly screen: MachineScreen;
  isUsed: boolean;
}
export function spinnerOf(item: THREE.Object3D | undefined): SpinnerHandle | null {
  let found: SpinnerHandle | null = null;
  item?.traverse((part) => { found ??= (part.userData.spinner as SpinnerHandle | undefined) ?? null; });
  return found;
}

/** What its screen shows with nobody at it. */
export const nobodysView = (state: SpinnerState, now: number): SpinView => ({
  state, now, tab: null, page: 0, found: [], knows: isKnownYarn, isNew: false, here: () => 0, isAt: false, mayStart: false, mayTake: false, hover: null, focus: null, flash: null,
});

export function buildSpinningMachine(ctx: BuildCtx): void {
  const { itemId, m, flat, place, attach } = ctx;
  const steel = (): THREE.MeshStandardMaterial => m(0x4a4d63, 0.6, 0.45);
  const gray = (): THREE.MeshStandardMaterial => m(0x6b7078, 0.65, 0.35);
  const cream = (): THREE.MeshStandardMaterial => m(0xd9cfb4, 0.62, 0.1);
  const dark = (): THREE.MeshStandardMaterial => m(0x1f2229, 0.7, 0.35);
  const amber = (): THREE.MeshStandardMaterial => m(0xd99a2b, 0.55, 0.2);
  const copper = (): THREE.MeshStandardMaterial => m(0xb8653a, 0.35, 0.75);
  const brass = (): THREE.MeshStandardMaterial => m(0xb69a63, 0.38, 0.7);
  const rust = (): THREE.MeshStandardMaterial => m(0x6b3a22, 0.7, 0.2);

  // The bed: two rails on feet.
  place(boxes([
    [1.92, 0.06, 0.07, 0, 0.09, -0.36], [1.92, 0.06, 0.07, 0, 0.09, 0.36], ...[-0.94, 0, 0.94].map((x): Box => [0.06, 0.05, 0.74, x, 0.085, 0]),
    ...[-0.88, -0.32, 0.32, 0.88].flatMap((x): Box[] => [[0.13, 0.03, 0.12, x, 0.015, -0.4], [0.13, 0.03, 0.12, x, 0.015, 0.4], [0.05, 0.06, 0.05, x, 0.05, -0.38], [0.05, 0.06, 0.05, x, 0.05, 0.38]]),
  ]), steel(), 0, 0, 0);

  // The gray cabinet, with the hopper on it, its gears in a slot, and a hand wheel behind.
  place(flatSided([leaning(0.42, GRAY_X, [0.12, 0.74, 0.92], [-0.34, 0.34, -0.2]), leaning(0.36, GRAY_X, [0.92, 1.16, 1.24], [-0.16, 0.32, -0.08])]), gray(), 0, 0, 0);
  place(boxes([[0.425, 0.05, 0.69, GRAY_X, 0.66, 0]]), amber(), 0, 0, 0);
  place(boxes([[0.24, 0.13, 0.02, GRAY_X, 0.42, -0.335], [0.008, 0.44, 0.012, GRAY_X, 0.36, -0.338]]), dark(), 0, 0, 0);
  const cogs = [-0.07, 0.0, 0.07].map((x, i) => {
    const cog = new THREE.Mesh(mergeGeometries([new THREE.CylinderGeometry(0.036, 0.036, 0.03, 14).rotateZ(Math.PI / 2), ...Array.from({ length: 9 }, (_, k) => new THREE.BoxGeometry(0.028, 0.018, 0.014).translate(0, 0.04, 0).rotateX((k * 2 * Math.PI) / 9))]), brass());
    cog.position.set(GRAY_X + x, 0.42, -0.325 + (i % 2) * 0.008);
    attach(cog);
    return cog;
  });
  place(mergeGeometries([new THREE.TorusGeometry(0.12, 0.013, 8, 26), ...[0, 1, 2].map((k) => new THREE.CylinderGeometry(0.008, 0.008, 0.23, 6).rotateZ((k * Math.PI) / 3))]), steel(), GRAY_X, 1.05, 0.36);
  // …the hopper: four walls and a floor, and what lies in it.
  place(boxes([
    [0.36, 0.13, 0.02, GRAY_X, 1.3, -0.06], [0.36, 0.13, 0.02, GRAY_X, 1.3, 0.3], [0.02, 0.13, 0.36, GRAY_X - 0.17, 1.3, 0.12], [0.02, 0.13, 0.36, GRAY_X + 0.17, 1.3, 0.12],
  ]), steel(), 0, 0, 0);
  place(boxes([[0.32, 0.01, 0.34, GRAY_X, 1.246, 0.12]]), dark(), 0, 0, 0);
  const lumps = Array.from({ length: 12 }, (_, i) => {
    const lump = place(new THREE.IcosahedronGeometry(1, 1), m(0xf3ecdc, 0.95, 0), GRAY_X + ((i % 3) - 1) * 0.095, 1.29 + Math.floor(i / 9) * 0.05 + (i % 2) * 0.012, 0.02 + (Math.floor(i / 3) % 3) * 0.095);
    lump.rotation.set(i * 1.3, i * 2.1, 0);
    return lump;
  });

  // The cream cabinet: the CRT in its head, and a copper pipe down its front.
  place(flatSided([leaning(0.46, CREAM_X, [0.12, 0.7, 0.86], [-0.34, 0.34, -0.22])]), cream(), 0, 0, 0);
  place(boxes([[0.465, 0.05, 0.69, CREAM_X, 0.62, 0]]), amber(), 0, 0, 0);
  place(boxes([[0.46, 0.44, 0.46, CREAM_X, 1.08, 0.1], [0.5, 0.05, 0.05, CREAM_X, 1.285, -0.135], [0.5, 0.05, 0.05, CREAM_X, 0.885, -0.135], [0.04, 0.4, 0.05, CREAM_X - 0.23, 1.085, -0.135], [0.04, 0.4, 0.05, CREAM_X + 0.23, 1.085, -0.135]]), cream(), 0, 0, 0);
  place(boxes([[0.43, 0.36, 0.02, CREAM_X, 1.085, -0.128], [0.2, 0.13, 0.012, CREAM_X - 0.06, 0.32, -0.34], [0.2, 0.012, 0.03, CREAM_X, 1.312, 0.02]]), dark(), 0, 0, 0);
  place(boxes([0, 1, 2, 3].map((i): Box => [0.16, 0.01, 0.012, CREAM_X - 0.06, 0.277 + i * 0.028, -0.348])), gray(), 0, 0, 0);
  place(boxes([[0.018, 0.018, 0.02, CREAM_X - 0.2, 0.885, -0.165], [0.018, 0.018, 0.02, CREAM_X - 0.165, 0.885, -0.165]]), amber(), 0, 0, 0);
  const pipeX = CREAM_X + 0.18;
  place(mergeGeometries([bar([pipeX, 0.8, -0.28], [pipeX, 0.62, -0.375], 0.034, true), bar([pipeX, 0.62, -0.375], [pipeX, 0.2, -0.375], 0.034, true), bar([pipeX, 0.2, -0.375], [pipeX + 0.12, 0.2, -0.375], 0.034, true), ...[0.62, 0.2].map((y) => new THREE.SphereGeometry(0.021, 10, 8).translate(pipeX, y, -0.375))]), copper(), 0, 0, 0);
  place(boxes([[0.05, 0.02, 0.05, pipeX, 0.5, -0.37], [0.05, 0.02, 0.05, pipeX, 0.3, -0.37]]), dark(), 0, 0, 0);

  // The frame between them: four posts, and bars along the top…
  place(mergeGeometries([
    boxes([
      ...[-0.47, 0.47].flatMap((x): Box[] => [[0.045, 1.0, 0.045, x, 1.33, 0.02], [0.045, 1.72, 0.045, x, 0.97, 0.3], [0.045, 0.045, 0.3, x, 1.83, 0.16], [0.06, 0.06, 0.06, x, 1.83, 0.02], [0.06, 0.06, 0.06, x, 1.83, 0.3], [0.04, 0.72, 0.045, x, 0.48, -0.3]]),
      [0.94, 0.04, 0.04, 0, 1.83, 0.02], [0.94, 0.04, 0.04, 0, 1.83, 0.3], [0.94, 0.05, 0.045, 0, 0.8, -0.3], [0.94, 0.04, 0.1, 0, 0.24, -0.14],
      ...AT.map((x): Box => [0.012, 0.012, 0.28, x, 1.845, 0.16]),
    ]),
    // …the sides of the rollers, that lean back, and two braces in front.
    ...[-0.47, 0.47].map((x) => bar([x, 0.8, -0.3], [x, 1.2, 0.0], 0.045)),
    bar([0.44, 0.76, -0.33], [0.05, 0.16, -0.36], 0.03), bar([-0.44, 0.76, -0.33], [-0.05, 0.16, -0.36], 0.03), boxes([[0.13, 0.05, 0.02, 0, 0.15, -0.37]]),
  ].map((one) => (one.index ? one.toNonIndexed() : one))), steel(), 0, 0, 0);

  // The rollers, of steel, brass and copper, between arms of steel.
  const along = (r: number, long: number, x = 0): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, long, 16).rotateZ(Math.PI / 2).translate(x, 0, 0);
  /** (Round ones alone don't seem to turn: each has a ridge along it.) */
  const ridge = (r: number, long: number, x: number): THREE.BufferGeometry => new THREE.BoxGeometry(long, 0.008, 0.008).translate(x, r, 0);
  const rollers = ([
    [1.16, 0.0, 0.016, brass(), AT.map((x) => [0.024, 0.1, x])], [1.06, -0.07, 0.014, brass(), AT.map((x) => [0.03, 0.13, x])],
    [0.96, -0.17, 0.014, copper(), AT.map((x) => [0.036, 0.19, x])], [0.86, -0.25, 0.011, brass(), []],
  ] as const).map(([y, z, core, material, thick]) => {
    const roller = new THREE.Mesh(mergeGeometries([along(core, 0.9), ...thick.flatMap(([r, long, x]) => [along(r, long, x), ridge(r, long * 0.9, x)])]), material);
    roller.position.set(0, y, z);
    attach(roller);
    return roller;
  });
  place(mergeGeometries([-0.24, 0, 0.24].flatMap((x) => [bar([x, 1.19, 0.02], [x, 0.93, -0.18], 0.022), new THREE.BoxGeometry(0.035, 0.03, 0.05).translate(x, 1.21, 0.02)])), gray(), 0, 0, 0);

  // Four bobbins of raw fiber at the top, as thick as there is something to spin…
  place(mergeGeometries(AT.map((x) => new THREE.CylinderGeometry(0.007, 0.007, 0.14, 6).translate(x, 1.77, 0.02))), gray(), 0, 0, 0);
  place(mergeGeometries(AT.flatMap((x) => [new THREE.CylinderGeometry(0.022, 0.022, 0.03, 12).translate(x, 1.7, 0.02), new THREE.CylinderGeometry(0.022, 0.018, 0.03, 12).translate(x, 1.4, 0.02), new THREE.CylinderGeometry(0.014, 0.014, 0.28, 8).translate(x, 1.55, 0.02)])), rust(), 0, 0, 0);
  const fiber = AT.map((x) => place(wound((t) => 0.055 + 0.034 * Math.min(1, Math.sin(t * Math.PI) * 3.2), 0.25, 9, 0.002), m(0xf0e6cf, 0.95, 0), x, 1.55, 0.02));
  // …and four cones at the foot, on their spindles.
  place(mergeGeometries(AT.flatMap((x) => [new THREE.CylinderGeometry(0.1, 0.1, 0.014, 22).translate(x, 0.268, -0.14), new THREE.CylinderGeometry(0.006, 0.006, 0.36, 6).translate(x, 0.44, -0.14)])), dark(), 0, 0, 0);
  const cones = AT.map((x) => {
    const cone = buildCone(m);
    cone.group.position.set(x, 0.395, -0.14);
    attach(cone.group);
    return cone;
  });
  // The threads: from the bobbins over the rollers down to the cones.
  const fibers = AT.map((x) => place(mergeGeometries([bar([x, 1.4, 0.02], [x, 1.19, 0.0], 0.006, true), bar([x, 1.19, 0.0], [x, 0.995, -0.18], 0.006, true)]), m(0xf0e6cf, 0.95, 0), 0, 0, 0));
  const yarns = AT.map((x) => place(mergeGeometries([bar([x, 0.995, -0.18], [x, 0.87, -0.262], 0.006, true), bar([x, 0.87, -0.262], [x, 0.52, -0.16], 0.006, true)]), m(0xf0e6cf, 0.95, 0), 0, 0, 0));
  // A lamp that is on while it works.
  const lamp = place(new THREE.BoxGeometry(0.03, 0.03, 0.02), flat(0x7be495), CREAM_X + 0.19, 0.885, -0.165);

  const screen = placeScreen(ctx, 0.4, CREAM_X, 1.085, -0.142, 0);
  const handle: SpinnerHandle = { screen, isUsed: false };
  lamp.userData.spinner = handle;

  let [painted, turn] = ['', 0];
  const colored = (part: THREE.Mesh, yarn: YarnKind): void => { (part.material as THREE.MeshStandardMaterial).color.setHex(yarnLook(yarn).color); };
  const anim: PropAnimHandle = {
    update(dt) {
      const now = Date.now();
      const state = spinnerState(itemId);
      const { run, made, mix } = state;
      const part = run ? partSpun(run, now) : 0;
      const works = run !== null && part < 1;
      const comes = run ? spun(run.mix) : made;
      const spools = comes?.spools ?? 0;
      // Raw materials in the hopper, each in its colour, until the last of them is spun.
      const solids = STUFFS.flatMap(({ stuff }) => (isGas(stuff) || made ? [] : Array.from({ length: has(mix, stuff) }, () => stuff)));
      const seen = solids.length > lumps.length ? lumps.map((_, i) => solids[Math.floor((i * solids.length) / lumps.length)]) : solids;
      lumps.forEach((lump, i) => {
        const [stuff, left] = [seen[i], Math.ceil(seen.length * (1 - part))];
        lump.scale.setScalar(stuff && i < left ? (stuff === 'cotton' ? 0.062 : 0.046) : NONE);
        if (stuff) (lump.material as THREE.MeshStandardMaterial).color.setHex(oreInfo(stuff)!.color);
      });
      const full = made ? 0 : (Math.min(MOST_SPOOLS, spoolsOf(mix)) / MOST_SPOOLS) * (1 - part);
      AT.forEach((_, i) => {
        const thick = full > 0 ? 0.4 + 0.6 * Math.sqrt(full) : NONE;
        fiber[i].scale.set(thick, full > 0 ? 1 : NONE, thick);
        fibers[i].scale.setScalar(works ? 1 : NONE);
        yarns[i].scale.setScalar(works ? 1 : NONE);
        // They fill up all together. Of fewer than four spools some have nothing.
        const own = i < spools ? (made ? 1 : part) * Math.min(1, spools / MOST_SPOOLS + 0.5) : 0;
        cones[i].show(comes && own > 0 ? comes.yarn : null, own);
        if (comes) colored(yarns[i], comes.yarn);
      });
      if (works) {
        turn += dt;
        rollers.forEach((roller, i) => { roller.rotation.x = -turn * (3 + i * 1.4); });
        cogs.forEach((cog, i) => { cog.rotation.x = (i % 2 ? -1 : 1) * turn * 2.4; });
        cones.forEach(({ group }) => { group.rotation.y = turn * 11; });
        fiber.forEach((bobbin) => { bobbin.rotation.y = turn * 1.6; });
      }
      lamp.scale.setScalar(works && Math.floor(now / 500) % 2 === 0 ? NONE : 1);
      // With nobody at it here the screen says how it stands, for everybody.
      if (handle.isUsed) {
        painted = '';
        return;
      }
      const says = JSON.stringify([state.needs, mix, made, run && [run.at, Math.floor(now / 1000)]]);
      if (says === painted) return;
      painted = says;
      screen.paint((c2d) => paintSpin(c2d, nobodysView(state, now)));
    },
  };
  lamp.userData.propAnim = anim;
  anim.update(0);
}
