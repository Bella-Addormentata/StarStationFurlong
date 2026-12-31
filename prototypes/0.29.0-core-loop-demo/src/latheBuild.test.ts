/**
 * 🌀 The LATHE in the room (latheBuild.ts), and the metal in it (turnedLook.ts), 🧊 the MILL (millBuild.ts), 📜 the SHEET ROLLER (rollerBuild.ts) and
 * the PIPE BENDER (benderBuild.ts).
 */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.hoisted(() => { (globalThis as { window?: unknown }).window ??= { addEventListener: () => {}, location: { search: '' } }; });
import { buildPipeBender } from './benderBuild';
import { LONG as TUBE } from './bending';
import type { BuildCtx } from './furniture';
import { FURNITURE_DEFS } from './furniture';
import { buildLathe } from './latheBuild';
import { bindMachiningDoc, noteMetalJob, noteMetalStage } from './machiningDoc';
import { METAL, metalTopOf, type MetalTop } from './metalLook';
import { buildMill } from './millBuild';
import { handFor, metalBefore } from './metalSteps';
import { CELLS, HIGH, WIDE, newBillet } from './milling';
import { buildSheetRoller } from './rollerBuild';
import { HIGH as ROLLED_HIGH, WIDE as ROLLED_WIDE } from './rolling';
import { LONG, TURNING, newBlock, placeAt, turnedTo } from './turning';
import { createTurnedShape } from './turnedLook';

const by = { key: 'ann', name: 'Ann' };
beforeEach(() => bindMachiningDoc(new Y.Doc()));

function built(build: (ctx: BuildCtx) => void): { group: THREE.Group; top: MetalTop } {
  const group = new THREE.Group();
  build({
    itemId: 'machine',
    m: (color: number, roughness = 0.7, metalness = 0.1) => new THREE.MeshStandardMaterial({ color, roughness, metalness }),
    flat: (color: number) => new THREE.MeshBasicMaterial({ color }),
    place: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    },
    attach: (part: THREE.Object3D) => { group.add(part); },
  } as unknown as BuildCtx);
  let top: MetalTop | null = null;
  group.traverse((part) => { if (part instanceof THREE.Mesh) top ??= metalTopOf(part.userData.propAnim); });
  return { group, top: top! };
}
/** Each with a part that it makes, places on the metal to point at, and how close to one is there. */
const KINDS = {
  lathe: { build: buildLathe, part: 'nozzle', spots: [[0, 0], [LONG, 1], [1.2, 0.5]], near: 0.06 },
  mill: { build: buildMill, part: 'valve', spots: [[0, 0], [WIDE, HIGH], [12, 30]], near: 1.2 },
  'sheet-roller': { build: buildSheetRoller, part: 'panel', spots: [[0, 0], [ROLLED_WIDE, ROLLED_HIGH], [12, 20]], near: 1 },
  'pipe-bender': { build: buildPipeBender, part: 'squaretube', spots: [[0, 0], [TUBE, 0], [30, 14]], near: 1 },
} as const;
const both = (Object.keys(KINDS) as Array<keyof typeof KINDS>).map((kind) => [kind, KINDS[kind].build] as const);

it.each(both)('a %s stands within its tiles, on the floor, and has not too many triangles', (kind, build) => {
  const { group, top } = built(build);
  const { w, d } = FURNITURE_DEFS[kind].footprint!;
  group.updateWorldMatrix(true, true);
  const job = { by, at: 1, part: kind === 'lathe' ? 'bell' as const : KINDS[kind].part, load: 'crate-x' };
  // (With nothing in it, and with metal after each of the steps.)
  for (const step of [null, 0, 1, 2]) {
    noteMetalJob('machine', step === null ? null : job);
    if (step) noteMetalStage('machine', { step, metal: '', pipes: 0 });
    top.update(0.016);
    const box = new THREE.Box3();
    group.traverse((part) => { if (part instanceof THREE.Mesh && !(part instanceof THREE.InstancedMesh)) box.union(new THREE.Box3().setFromObject(part, true)); });
    const { min, max } = box;
    expect([Math.max(-min.x, max.x) <= w / 2 + 1e-6, Math.max(-min.z, max.z) <= d / 2 + 1e-6, min.y >= -1e-6, max.y < 2.2]).toEqual([true, true, true, true]);
  }
  let triangles = 0;
  group.traverse((part) => { if (part instanceof THREE.Mesh) triangles += ((part.geometry.index?.count ?? part.geometry.getAttribute('position')?.count ?? 0) / 3) * (part instanceof THREE.InstancedMesh ? part.count : 1); });
  expect(triangles).toBeLessThan(60_000);
});

it.each(both)('a %s knows where on the metal the player points, wherever it stands and whichever way', (kind, build) => {
  const { group, top } = built(build);
  noteMetalJob('machine', { by, at: 1, part: KINDS[kind].part, load: 'crate-x' });
  const { spots, near } = KINDS[kind];
  for (const [x, z, turn] of [[0, 0, 0], [7, -3, Math.PI / 2], [-4, 11, 2.2]]) {
    group.position.set(x, 0, z);
    group.rotation.y = turn;
    group.updateWorldMatrix(true, true);
    const { eye, look } = top.view(16 / 9, 50);
    // From above, to the metal; and what is further along is further to the player's right.
    expect(eye.y - look.y).toBeGreaterThan(0.2);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.01, 10);
    camera.position.copy(eye);
    camera.lookAt(look);
    camera.updateMatrixWorld(true);
    const found = spots.map(() => null as unknown as THREE.Vector2);
    // (Search the window for each spot: what is seen there is what is pointed at.)
    for (let u = -0.98; u < 1; u += 0.02) for (let v = -0.98; v < 1; v += 0.02) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(u, v), camera);
      const at = top.spotAt(ray.ray);
      spots.forEach((spot, i) => {
        if (at && Math.hypot(at[0] - spot[0], at[1] - spot[1]) < near) found[i] ??= new THREE.Vector2(u, v);
      });
    }
    expect(found.every(Boolean)).toBe(true);
    expect(found[1].x).toBeGreaterThan(found[0].x + 0.5);
    if (kind === 'mill' || kind === 'sheet-roller') expect(found[1].y).toBeLessThan(found[0].y);
  }
  expect(top.spotAt(new THREE.Ray(new THREE.Vector3(0, 3, 0), new THREE.Vector3(0, 1, 0)))).toBeNull();
});

it.each(both)('a %s shows the metal as it is, with nothing in it and with somebody at work', (kind, build) => {
  const { group, top } = built(build);
  const seen = (): number => {
    // (World shows every mesh anew in each frame, but no group.)
    group.traverse((part) => { if (part instanceof THREE.Mesh) part.visible = true; });
    let n = 0;
    group.traverseVisible((part) => { if (part instanceof THREE.Mesh) n++; });
    return n;
  };
  top.update(0.016);
  const empty = seen();
  noteMetalJob('machine', { by, at: 1, part: KINDS[kind].part, load: 'crate-x' });
  top.update(0.016);
  // (A PIPE BENDER has four of them in it.)
  expect(seen()).toBe(empty + (kind === 'pipe-bender' ? 4 : 1));
  const { part } = KINDS[kind];
  noteMetalStage('machine', { step: 1, metal: metalBefore(part, 1), pipes: 0 });
  top.update(0.016);
  const hand = handFor(part, 1, metalBefore(part, 1), 1);
  top.setLive({ no: 1, hand, down: true });
  for (let i = 0; i < 30; i++) {
    hand.aim([1, 0.2], true);
    hand.tick(0.016);
    top.update(0.016);
  }
  top.setLive(null);
  top.update(0.016);
});

it('the metal is red where it is cut too deep, and cut open while it is bored', () => {
  const shape = createTurnedShape();
  const metal = newBlock();
  metal.out.fill(0.1, 40, 50);
  shape.show(metal, 0.085, 1, TURNING.nozzle[0]);
  const color = shape.geometry.getAttribute('color');
  const red = new THREE.Color(METAL.deep);
  const is = (v: number): boolean => Math.abs(color.getX(v) - red.r) + Math.abs(color.getY(v) - red.g) < 1e-3;
  expect([is(45 * 41), is(20 * 41)]).toEqual([true, false]);
  const highest = (): number => {
    const at = shape.geometry.getAttribute('position');
    let y = -1;
    for (let v = 0; v < at.count; v++) y = Math.max(y, at.getY(v));
    return y;
  };
  expect(highest()).toBeCloseTo(0.085);
  const bored = TURNING.nozzle.find(({ does }) => does === 'bore')!;
  shape.show(turnedTo('nozzle', 1), 0.085, 1, bored);
  expect(highest()).toBeLessThan(1e-6);
  expect([placeAt(0), CELLS, newBillet().ports.length]).toEqual([0, WIDE * HIGH, expect.any(Number)]);
});
