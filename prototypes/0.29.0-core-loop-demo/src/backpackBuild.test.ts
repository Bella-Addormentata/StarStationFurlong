/**
 * 🎒 The backpack on a fox: on its back while it stands or walks, as full as its pack is, and
 * nothing is left of it afterwards.
 */
import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { LUMPS, type PackLook } from './backpack';
import { oreInfo } from './ore';
import type { OreKind } from './ore';
import { getOutfitById } from './outfits';

const paint = new Proxy({}, { get: () => () => ({ addColorStop: () => {}, width: 10 }), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ style: {}, getContext: () => paint }) });
const { OUTLINE_MAT, VoxelCharacter } = await import('./voxelCharacter');

let clock = 0;
beforeEach(() => {
  clock = 5000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

const FULL = Array.from({ length: LUMPS }, (_, i): OreKind => (i % 2 ? 'ice' : 'iron'));

/** A fox in a room of its own, with what is on its back. */
function rig() {
  const fox = new VoxelCharacter(new THREE.Scene());
  const { torso } = fox as unknown as { torso: THREE.Group };
  const bare = torso.children.length;
  const pack = (): THREE.Object3D | undefined => torso.children[bare];
  const parts = (): THREE.Mesh[] => {
    const all: THREE.Mesh[] = [];
    pack()?.traverse((part) => { if (part instanceof THREE.Mesh) all.push(part); });
    return all;
  };
  return {
    fox, pack, parts,
    lumps: () => parts().find((part) => part instanceof THREE.InstancedMesh) as THREE.InstancedMesh,
    wear(look: PackLook | null) {
      fox.wearPack(look);
      fox.masterGroup.updateMatrixWorld(true);
      return pack();
    },
    run(state: Parameters<typeof fox.setState>[0]) {
      fox.setState(state, 0);
      clock += 100;
      fox.update();
    },
  };
}
const box = (part: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromObject(part);
const colors = (lumps: THREE.InstancedMesh): number[] => Array.from({ length: lumps.count }, (_, i) => {
  const color = new THREE.Color();
  lumps.getColorAt(i, color);
  return color.getHex();
});

it('has so many lumps at its top, in the colours of what they are, and is higher the fuller it is', () => {
  const { lumps, parts, wear } = rig();
  const some = wear(['iron', 'ice', 'copper'])!;
  expect(colors(lumps())).toEqual(['iron', 'ice', 'copper'].map((kind) => oreInfo(kind as OreKind).color));
  const low = box(some);
  // The same one goes on, as it fills.
  const drawn = lumps().instanceColor!.version;
  expect(wear(FULL)).toBe(some);
  expect(colors(lumps())).toEqual(FULL.map((kind) => oreInfo(kind).color));
  expect(lumps().instanceColor!.version).toBeGreaterThan(drawn);
  const high = box(some);
  expect([high.max.y > low.max.y + 0.05, high.min.y === low.min.y]).toEqual([true, true]);
  // Behind its back, off the floor and under the middle of its head; and they lie on the sack.
  const [sack, lying] = [box(parts()[0]), box(lumps())];
  expect(Math.max(sack.max.z, lying.max.z)).toBeLessThan(-0.3);
  expect([sack.min.y > 0.7, lying.max.y < 1.6]).toEqual([true, true]);
  expect(Math.abs(lying.min.y - sack.max.y)).toBeLessThan(0.1);
  expect(wear(['silica'])).toBe(some);
  expect(colors(lumps())).toEqual([oreInfo('silica').color]);
});

it('is drawn with all its lumps, though there was but one as it was first drawn', () => {
  const { lumps, wear } = rig();
  wear(['iron']);
  const one = lumps();
  const all = one.boundingSphere!.clone();
  wear(FULL);
  one.computeBoundingSphere();
  expect(all.radius).toBeCloseTo(one.boundingSphere!.radius, 5);
});

it('has its straps close to the fox’s body, over both shoulders', () => {
  const { fox, parts, wear } = rig();
  wear(FULL);
  const straps = parts().at(-1)!;
  const chest = (fox as unknown as { chest: THREE.Group }).chest.children[0] as THREE.Mesh;
  const at = straps.geometry.getAttribute('position');
  const [middle, ray] = [new THREE.Vector3(0, -0.05, 0), new THREE.Raycaster()];
  const outOf = new THREE.Matrix4().copy(chest.matrixWorld).invert();
  const far: number[] = [];
  for (let i = 0; i < at.count; i += 5) {
    const point = straps.localToWorld(new THREE.Vector3().fromBufferAttribute(at, i)).applyMatrix4(outOf);
    // (Where they go into the sack they are off its body.)
    if (point.z < -0.27) continue;
    ray.set(middle.clone().add(point.clone().sub(middle).multiplyScalar(5)), middle.clone().sub(point).normalize());
    const [skin] = ray.intersectObject(new THREE.Mesh(chest.geometry));
    far.push(point.distanceTo(middle) - skin.point.distanceTo(middle));
  }
  expect(far.length).toBeGreaterThan(80);
  expect([Math.min(...far) > -0.05, Math.max(...far) < 0.08]).toEqual([true, true]);
  const { min, max } = box(straps);
  expect([min.x < -0.4, max.x > 0.4]).toEqual([true, true]);
});

it('is only to be seen while the fox stands or walks, and not in the clone vat', () => {
  const { fox, pack, run, wear } = rig();
  wear(FULL);
  for (const state of ['sit_chair', 'sit_ground', 'sleep', 'swim', 'dive'] as const) {
    run(state);
    expect([state, pack()!.visible]).toEqual([state, false]);
    run(state === 'sleep' ? 'walk' : 'idle');
    expect(pack()!.visible).toBe(true);
  }
  for (const held of [true, false]) {
    fox.holdStandardShape(held);
    run('idle');
    expect(pack()!.visible).toBe(!held);
  }
});

it('keeps its own colours, whatever the fox wears and however pale it is', () => {
  const { fox, parts, wear } = rig();
  wear(FULL);
  const paints = (): number[] => parts().map((part) => (part.material as THREE.MeshToonMaterial).color.getHex());
  const before = paints();
  fox.setOutfit(getOutfitById('ember')!);
  fox.setPallor(0.8);
  expect(paints()).toEqual(before);
});

it('is taken off once there is nothing in it, and lets go of all it is made of, but not of what all foxes share', () => {
  const { parts, pack, wear } = rig();
  wear(FULL);
  const [all, gone] = [parts(), new Set<unknown>()];
  for (const part of all) for (const made of [part, part.geometry, part.material] as THREE.EventDispatcher<{ dispose: object }>[]) made.addEventListener('dispose', () => gone.add(made));
  expect(wear(null)).toBeUndefined();
  expect(all.every(({ geometry, material }) => gone.has(geometry) && gone.has(material) !== (material === OUTLINE_MAT))).toBe(true);
  expect(all.filter((part) => part instanceof THREE.InstancedMesh).every((part) => gone.has(part))).toBe(true);
  expect(all.some(({ material }) => material === OUTLINE_MAT)).toBe(true);
  wear(null);
  expect(pack()).toBeUndefined();
  expect(wear(['ice'])).toBeDefined();
});
