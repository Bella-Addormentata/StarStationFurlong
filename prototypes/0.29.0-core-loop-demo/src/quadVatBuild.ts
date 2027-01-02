/**
 * 🧬 The quad vat: four clone tanks in a row under a riveted gantry, with a control cabinet at one end
 * and a pump with gas bottles at the other, after Dorkmo's picture of it (2027-01-01). And the place
 * where robots build one (vatJob.ts), where it goes up piece by piece.
 *
 * What doesn't move is quadVatParts.ts's. Each tank is one like the clone vat's (vatTank.ts), and plays
 * by itself, so four clones can come out at once. While nobody does, a fox floats in each, with a hose to
 * breathe by: the next clone, which grows once the tank is full again.
 */

import * as THREE from 'three';
import type { PropAnimHandle } from './devices';
import type { BuildCtx } from './furniture';
import { stepsDone, type ModuleBuild, type VatBuild } from './moduleBuild';
import { inColors, painted, type Painted } from './paintedParts';
import { QUAD_SCREEN, pipe, quadVatSteps } from './quadVatParts';
import { VAT_GLASS_BASE_Y, VAT_GLASS_H, VAT_GLASS_R as R, VAT_HOLD_ALONG, VAT_PAD_Y, VAT_PALLOR_HEX, vatSqueezeAt } from './vatGauge';
import { QUAD_TANKS_AT } from './vatSpots';
import { buildVatTank } from './vatTank';
import { VoxelCharacter } from './voxelCharacter';

const TEAL = 0x35d9b4;
const AMBER = 0xffb347;
const GLASS_TOP = VAT_GLASS_BASE_Y + VAT_GLASS_H;
/** How high the baths stand. */
const SURFACE = GLASS_TOP - 0.05;
/** As good as not there: World shows every part anew in each frame, so none is hidden for good. */
const NONE = 1e-4;
/** So long the next clone takes until it is as large as the others. */
const GROWS_S = 9;
const BUBBLES = 9;

/** Corners closer together than this are one, m: seen through a bath, a fox of a tenth of the triangles is the
 *  same fox, and there are four. */
const GRAIN = 0.055;

/** One fox as it floats there, in one piece: whoever comes out of the tank has their own looks. */
let floating: THREE.BufferGeometry | null = null;
function floatingFox(): THREE.BufferGeometry {
  if (floating) return floating;
  const rig = new VoxelCharacter(new THREE.Scene());
  rig.setState('idle', 0);
  rig.hang();
  rig.masterGroup.updateMatrixWorld(true);
  const [pale, dark] = [new THREE.Color(VAT_PALLOR_HEX), new THREE.Color(0x54706c)];
  const [at, normals, colors]: [number[], number[], number[]] = [[], [], []];
  const faces: number[] = [];
  const v = new THREE.Vector3();
  rig.masterGroup.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.side === THREE.BackSide) return; // (that is its outline)
    const { color, map } = mesh.material as THREE.MeshToonMaterial;
    if (map || !color) return; // (and that its face: it sleeps)
    const { index, attributes: { position, normal } } = mesh.geometry;
    const turned = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const { r, g, b } = color.getHSL({ h: 0, s: 0, l: 0 }).l < 0.12 ? dark : pale;
    const known = new Map<string, number>();
    const corner = (i: number): number => {
      const spot = v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).toArray();
      const key = spot.map((c) => Math.round(c / GRAIN)).join();
      const one = known.get(key) ?? at.length / 3;
      if (!known.has(key)) {
        known.set(key, one);
        at.push(...spot);
        normals.push(...v.fromBufferAttribute(normal, i).applyMatrix3(turned).normalize().toArray());
        colors.push(r, g, b);
      }
      return one;
    };
    for (let i = 0; i < (index ?? position).count; i += 3) {
      const face = [i, i + 1, i + 2].map((k) => corner(index ? index.getX(k) : k));
      if (new Set(face).size === 3) faces.push(...face);
    }
  });
  floating = new THREE.BufferGeometry().setIndex(faces);
  floating.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  floating.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  floating.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return floating;
}

/** What it breathes by, from its muzzle up into the cap of the tank. */
const hoseParts = (): Painted[] => [
  [new THREE.CylinderGeometry(0.075, 0.095, 0.09, 12).rotateX(Math.PI / 2).toNonIndexed().translate(0, 1.37, 0.5), 0x3c4650],
  ...pipe([[0.03, 1.33, 0.53], [0.2, 1.31, 0.53], [0.42, 1.38, 0.43], [0.57, 1.58, 0.28], [0.61, 1.9, 0.2], [0.56, 2.3, 0.14], [0.45, SURFACE + 0.1, 0.08]], 0.03, 0x3c4650),
];

/** The cabinet's screen. */
function screenPicture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [160, 128];
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#1a1206';
  c.fillRect(0, 0, 160, 128);
  c.fillStyle = '#ffb347';
  c.strokeStyle = '#ffb347';
  c.font = 'bold 15px monospace';
  c.fillText('QUAD VAT', 10, 20);
  c.lineWidth = 2;
  c.beginPath();
  [[8, 62], [30, 62], [36, 48], [43, 78], [50, 34], [58, 84], [64, 56], [70, 62], [96, 62]].forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
  c.stroke();
  // One for each tank.
  for (let i = 0; i < 4; i++) {
    c.strokeRect(108 + (i % 2) * 24, 32 + Math.floor(i / 2) * 30, 17, 23);
    c.fillRect(111 + (i % 2) * 24, 42 + Math.floor(i / 2) * 30, 11, 10);
  }
  for (const [y, wide] of [[98, 70], [106, 52], [114, 62]]) c.fillRect(10, y, wide, 3);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** All that stands still, in two lots: steel and paint, and the copper. */
const steelOf = (ctx: BuildCtx): THREE.MeshStandardMaterial => inColors(ctx.m(0xffffff, 0.62, 0.28));
const copperOf = (ctx: BuildCtx): THREE.MeshStandardMaterial => inColors(ctx.m(0xffffff, 0.36, 0.6));

export function buildQuadVat(ctx: BuildCtx): void {
  const { m, flat, place, attach } = ctx;
  const [beams, plates, copper, rest] = quadVatSteps();
  place(painted([...beams, ...plates, ...rest].flat()), steelOf(ctx), 0, 0, 0);
  place(painted(copper.flat()), copperOf(ctx), 0, 0, 0);
  const screen = new THREE.MeshBasicMaterial({ map: screenPicture(), transparent: true, opacity: 0 });
  place(new THREE.PlaneGeometry(QUAD_SCREEN.wide, QUAD_SCREEN.high), screen, QUAD_SCREEN.x, QUAD_SCREEN.y, QUAD_SCREEN.z + 0.012);

  const tanks = QUAD_TANKS_AT.map((x, i) => {
    const group = new THREE.Group();
    group.position.x = x;
    attach(group);
    // All in it is drawn after what is around it, from the inside out, or the far side would be missing behind the bath.
    const put = (mesh: THREE.Mesh, order: number): void => {
      mesh.renderOrder = order;
      (mesh.material as THREE.Material).depthWrite = order < 2;
    };
    const into: BuildCtx = {
      ...ctx,
      attach: (thing) => group.add(thing),
      place: (...[geo, mat, px, py, pz, ry = 0]) => {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(px, py, pz);
        mesh.rotation.y = ry;
        group.add(mesh);
        return mesh;
      },
      addLight: (light, px, py, pz, strong) => {
        light.position.set(px, py, pz);
        light.userData.targetIntensity = strong;
        group.add(light);
      },
    };
    // (Two lights for the four: a room is drawn with few of them.)
    const now = buildVatTank(into, { liquid: TEAL, core: 0xa6ffe4, tank: i + 1, ...(i % 3 !== 0 && { light: { strong: 2.4, far: 7 } }) });
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const clear = mesh.isMesh ? (mesh.material as THREE.Material).userData.baseOpacity : undefined;
      if (clear !== undefined) put(mesh, (mesh.material as THREE.Material).type === 'MeshBasicMaterial' ? 2 : 4);
    });
    into.place(new THREE.BoxGeometry(0.3, 0.045, 0.02), flat(AMBER), 0, 0.052, 0.925);

    const size = vatSqueezeAt(VAT_HOLD_ALONG);
    const fur = inColors(m(0x9cc0b8, 0.85, 0, 0x1b5e50, 0.4));
    const turn = [0.16, -0.18, 0.1, -0.14][i];
    const fox = into.place(floatingFox(), fur, 0, 0, VAT_HOLD_ALONG - 0.02, turn);
    const hose = into.place(painted(hoseParts()), inColors(m(0xffffff, 0.6, 0.2)), 0, 0, VAT_HOLD_ALONG - 0.02, turn);
    for (const mesh of [fox, hose]) mesh.renderOrder = 1;
    return { now, fox, hose, size, grown: 1, phase: i * 1.7 };
  });

  // Bubbles, all of them as one.
  const clear = flat(0xe6fff8);
  clear.userData.baseOpacity = 0.6;
  clear.depthWrite = false;
  const bubbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), clear, BUBBLES * tanks.length);
  bubbles.renderOrder = 3;
  bubbles.frustumCulled = false;
  bubbles.raycast = () => undefined;
  bubbles.userData.disposeInstances = () => bubbles.dispose();
  attach(bubbles);

  let t = 0;
  const at = new THREE.Matrix4();
  const anim: PropAnimHandle = {
    update(dt) {
      t += dt;
      tanks.forEach((tank, i) => {
        const level = tank.now.level();
        // None while somebody comes out there, or there is nothing for one.
        const grows = tank.now.rests() && level > 0.97;
        tank.grown = grows ? Math.min(1, tank.grown + Math.max(0, dt) / GROWS_S) : 0;
        const big = grows ? 0.25 + 0.75 * (1 - (1 - tank.grown) ** 2) : NONE;
        const [wide, high] = [tank.size.horizontal * 0.97 * big, tank.size.vertical * 0.9 * big];
        tank.fox.scale.set(wide, high, wide);
        const bob = Math.sin(t * 0.7 + tank.phase) * 0.035;
        tank.fox.position.y = VAT_PAD_Y + 0.14 + (1 - big) * 0.9 + bob;
        tank.fox.rotation.z = Math.sin(t * 0.43 + tank.phase) * 0.03;
        tank.hose.scale.setScalar(tank.grown > 0.8 && grows ? 1 : NONE);
        for (let b = 0; b < BUBBLES; b++) {
          const seed = (b * 0.618 + i * 0.37) % 1;
          const up = (t * (0.16 + 0.1 * seed) + seed * 7) % 1;
          const y = VAT_PAD_Y + up * (SURFACE - VAT_PAD_Y);
          const turn = b * 2.4 + i;
          const big = y < VAT_PAD_Y + level * (SURFACE - VAT_PAD_Y) - 0.05 ? 0.011 + 0.017 * seed : NONE;
          at.makeScale(big, big, big).setPosition(QUAD_TANKS_AT[i] + Math.sin(turn) * 0.6 + Math.sin(t * 3 + b) * 0.015, y, Math.cos(turn) * 0.6);
          bubbles.setMatrixAt(i * BUBBLES + b, at);
        }
      });
      bubbles.instanceMatrix.needsUpdate = true;
    },
  };
  anim.update(0);
  bubbles.userData.propAnim = anim;
}

// ── While it is built ────────────────────────────────────────────────────────

const along = (at: number, from: number, to: number): number => Math.min(1, Math.max(0, (at - from) / (to - from)));
const smooth = (t: number): number => t * t * (3 - 2 * t);

let going: { site: string; done: number; works: boolean } | null = null;

/** How far the robots are with the one that they build in this room, if they do (World). */
export function showQuadVatSite(build: ModuleBuild<VatBuild> | null): void {
  going = build && { site: build.record.site, done: stepsDone(build), works: build.state === 'working' };
}

export function buildQuadVatSite(ctx: BuildCtx): void {
  const { itemId, m, flat, place } = ctx;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    place(new THREE.BoxGeometry(0.6, 0.032, 0.05).translate(0, 0.016, 0), m(0xd99a2b, 0.7, 0.1), sx * 4.68, 0, sz * 0.97);
    place(new THREE.BoxGeometry(0.05, 0.032, 0.4).translate(0, 0.016, 0), m(0xd99a2b, 0.7, 0.1), sx * 4.96, 0, sz * 0.78);
  }
  const glass = m(0x9bd4e8, 0.05, 0.1);
  glass.side = THREE.DoubleSide;
  glass.userData.baseOpacity = 0.22;
  /** What comes down to its place, by the step and the part of it in which it does. */
  const pieces = quadVatSteps().flatMap((step, s) => step.map((parts, i) => ({
    from: s + i / step.length, to: s + (i + 1) / step.length,
    mesh: place(painted(parts), s === 2 ? copperOf(ctx) : steelOf(ctx), 0, 0, 0),
  })));
  const tubes = QUAD_TANKS_AT.map((x, i) => ({ from: 1 + (i + 0.5) / 10, to: 1 + (i + 1.4) / 10, mesh: place(new THREE.CylinderGeometry(R, R, VAT_GLASS_H, 36, 1, true).translate(0, VAT_GLASS_H / 2, 0), i === 0 ? glass : glass.clone(), x, VAT_GLASS_BASE_Y, 0) }));
  const spark = place(new THREE.OctahedronGeometry(0.07), flat(0xfff3c4), 0, 0, 0);

  const show = (done: number): void => {
    for (const { mesh, from, to } of pieces) {
      const t = along(done, from, to);
      mesh.scale.setScalar(t > 0 ? 1 : NONE);
      mesh.position.y = 0.6 * (1 - smooth(t));
    }
    for (const { mesh, from, to } of tubes) {
      const t = along(done, from, to);
      mesh.scale.set(t > 0 ? 1 : NONE, Math.max(NONE, t), t > 0 ? 1 : NONE);
    }
  };
  let shown: number | null = null;
  let t = 0;
  const anim: PropAnimHandle = {
    update(dt) {
      const at = going?.site === itemId ? going : null;
      t += dt;
      if (at && shown !== at.done) {
        shown = shown === null || Math.abs(at.done - shown) > 1 ? at.done : shown + (at.done - shown) * Math.min(1, dt * 2);
        if (Math.abs(at.done - shown) < 1e-4) shown = at.done;
        show(shown);
      }
      const round = Math.floor(t * 1.3);
      spark.scale.setScalar(at?.works && Math.sin(t * 31) + Math.sin(t * 47) > 0.2 ? 0.5 + 0.5 * Math.abs(Math.sin(t * 90)) : NONE);
      spark.position.set(((round * 2.7) % 9) - 4.5, 0.3 + ((round * 1.3) % 3), 0.95);
    },
  };
  show(0);
  anim.update(0);
  spark.userData.propAnim = anim;
}
