/**
 * 🎬🧬 The film of the first cloning (cloningFilm.ts) and the fox as light
 * (cloneLight.ts): the points and cubes that the body is broken into and built
 * from, the eyes, the heart, and that a film of one fox changes no other.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { SHOTS, startOf } from './arrivalSequence';
import { DEFAULT_LOOK, lookParts } from './foxLook';

// The rig paints its face on a canvas: one that draws nothing will do here.
const context = new Proxy({}, { get: (_, key) => (key === 'getImageData' ? () => { throw new Error('nothing drawn'); } : () => ({ addColorStop: () => undefined })), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => context }) });
vi.stubGlobal('window', { location: { search: '' } });
const { VoxelCharacter } = await import('./voxelCharacter');
const { cubesOf, lightUniforms, lightUp, pointsOn, steadyRandom } = await import('./cloneLight');
const { BROKEN, CUBE, CloningFilm, GROW, heartbeat, lids, tankFov } = await import('./cloningFilm');

const fox = () => {
  const rig = new VoxelCharacter(new THREE.Scene());
  rig.setLook(lookParts(DEFAULT_LOOK));
  rig.update();
  return rig;
};
const materials = (rig: InstanceType<typeof VoxelCharacter>) => {
  const all = new Set<THREE.Material>();
  rig.masterGroup.traverse((o) => { const m = (o as THREE.Mesh).material; if (m && !Array.isArray(m)) all.add(m); });
  return all;
};

describe('the fox as light', () => {
  it('has points all over it, the same ones each time, in its own colours', () => {
    const rig = fox();
    const points = pointsOn(rig, 2000);
    expect(points.count).toBe(2000);
    expect(points.at).toEqual(pointsOn(rig, 2000).at);
    const box = new THREE.Box3().setFromArray(Array.from(points.at));
    expect(box.min.y).toBeGreaterThan(-0.2);
    expect(box.min.y).toBeLessThan(0.3);
    expect(box.max.y).toBeGreaterThan(2.6);
    expect(box.max.y).toBeLessThan(4);
    const fur = new THREE.Color(lookParts(DEFAULT_LOOK).fur);
    let near = 0;
    for (let i = 0; i < points.count; i++) if (Math.abs(points.colour[i * 3] - fur.r) < 0.02 && Math.abs(points.colour[i * 3 + 1] - fur.g) < 0.02) near++;
    expect(near).toBeGreaterThan(points.count / 4);
  });

  it('is built of cubes from the feet up, each place once', () => {
    const cubes = cubesOf(pointsOn(fox(), 6500), CUBE);
    expect(cubes.count).toBeGreaterThan(600);
    expect(cubes.count).toBeLessThan(4000);
    const places = new Set<string>();
    for (let i = 0; i < cubes.count; i++) {
      if (i > 0) expect(cubes.at[i * 3 + 1]).toBeGreaterThanOrEqual(cubes.at[i * 3 - 2]);
      places.add([0, 1, 2].map((k) => Math.round(cubes.at[i * 3 + k] / CUBE)).join());
    }
    expect(places.size).toBe(cubes.count);
  });

  it('glows with materials of its own: no other fox changes', () => {
    const other = fox();
    const before = [...materials(other)].map((m) => [m, m.transparent, m.opacity, m.blending, m.onBeforeCompile] as const);
    const rig = fox();
    lightUp(rig, lightUniforms());
    for (const m of materials(rig)) expect(materials(other).has(m)).toBe(false);
    for (const [m, transparent, opacity, blending, compile] of before) expect([m.transparent, m.opacity, m.blending, m.onBeforeCompile]).toEqual([transparent, opacity, blending, compile]);
  });

  it('shows each choice in the colours that the fox will have', () => {
    const colours = (rig: InstanceType<typeof VoxelCharacter>) => {
      const all: number[] = [];
      rig.masterGroup.traverse((o) => { const { color, side } = ((o as THREE.Mesh).material ?? {}) as THREE.MeshBasicMaterial; if (color && side !== THREE.BackSide) all.push(color.getHex()); });
      return all;
    };
    const lit = new VoxelCharacter(new THREE.Scene());
    lightUp(lit, lightUniforms());
    const plain = new VoxelCharacter(new THREE.Scene());
    for (const fur of [8, 0, 11, 6]) for (const rig of [lit, plain]) rig.setLook(lookParts({ ...DEFAULT_LOOK, fur, cream: fur % 5 }));
    expect(colours(lit)).toEqual(colours(plain));
    // The chooser does it in that order.
    const chooser = readFileSync(fileURLToPath(new URL('./foxChooser.ts', import.meta.url)), 'utf8');
    expect(chooser.indexOf('lightUp(rig, lit);')).toBeGreaterThan(0);
    expect(chooser.indexOf('lightUp(rig, lit);')).toBeLessThan(chooser.indexOf('rig.setLook('));
  });

  it('counts on steady numbers', () => {
    const [a, b] = [steadyRandom(3), steadyRandom(3)];
    for (let i = 0; i < 50; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('the film', () => {
  it('opens the eyes heavily, blinks once, and shuts them before the next shot', () => {
    expect(lids(0, 3)).toBe(0);
    expect(lids(0.95, 3)).toBeCloseTo(0.5, 6);
    expect(lids(1.14, 3)).toBeLessThan(0.1);
    expect(lids(2, 3)).toBe(1);
    expect(lids(3, 3)).toBe(0);
  });

  it('gives the heart two beats, then a rest', () => {
    expect(heartbeat(-1)).toBe(0);
    expect(heartbeat(0.12)).toBeCloseTo(1, 2);
    expect(heartbeat(0.38)).toBeCloseTo(0.65, 2);
    expect(heartbeat(0.9)).toBeLessThan(0.01);
    expect(heartbeat(0.12 + 1.15 * 7)).toBeCloseTo(heartbeat(0.12), 6);
  });

  it('shows the whole tank on an upright screen too', () => {
    expect(tankFov(16 / 9)).toBeCloseTo(30, 6);
    const wide = (aspect: number) => Math.tan(THREE.MathUtils.degToRad(tankFov(aspect) / 2)) * aspect;
    expect(wide(9 / 19)).toBeGreaterThanOrEqual(wide(0.86) - 1e-9);
  });

  it('has the body whole before the vat is asked to wait for anybody, and the light gone from the sky in time', () => {
    const seconds = (name: string) => SHOTS.find((s) => s.name === name)!.seconds;
    expect(BROKEN).toBeLessThan(seconds('space'));
    expect(GROW.water).toBeLessThan(GROW.cubes);
    expect(GROW.cubes).toBeLessThan(GROW.skin);
    expect(GROW.skin).toBeLessThan(GROW.skinned);
    expect(GROW.skinned).toBeLessThan(seconds('grow'));
    expect(startOf('look') - startOf('grow')).toBe(seconds('grow'));
  });

  it('goes through all its shots, and leaves every other fox as it was', () => {
    const other = fox();
    const colours = () => [...materials(other)].map((m) => (m as THREE.MeshBasicMaterial).color?.getHex());
    const before = colours();
    const film = new CloningFilm({ ...DEFAULT_LOOK, fur: 6, size: 4 }, { left: 100, top: 200, width: 200, height: 230 });
    const drawn: string[] = [];
    const renderer = {
      autoClear: true, localClippingEnabled: false, domElement: { width: 1280, height: 800 },
      getSize: (v: THREE.Vector2) => v.set(1280, 800), getPixelRatio: () => 1, clearDepth: () => undefined,
      copyFramebufferToTexture: vi.fn(),
      render: vi.fn(() => { drawn.push(shot); expect(renderer.autoClear).toBe(false); }),
    };
    let shot = '';
    for (const { name, seconds } of SHOTS) {
      shot = name;
      for (const at of [0, seconds / 2, seconds - 0.01]) {
        film.pose({ shot: name, at, of: seconds, runs: at }, 1 / 60);
        film.draw(renderer as unknown as THREE.WebGLRenderer);
      }
    }
    // Under the black and in the vat's own shot there is only the game.
    expect([...new Set(drawn)]).toEqual(['space', 'approach', 'atlas', 'fade', 'grow', 'look']);
    expect(renderer.copyFramebufferToTexture).toHaveBeenCalledTimes(3);
    expect([renderer.autoClear, renderer.localClippingEnabled]).toEqual([true, false]);
    film.dispose();
    expect(colours()).toEqual(before);
    expect([...materials(other)].every((m) => !m.clippingPlanes?.length)).toBe(true);
  });
});
