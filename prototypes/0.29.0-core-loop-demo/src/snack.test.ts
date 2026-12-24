/**
 * 🍅 A fox eats something out of its paw, in three bites (snack.ts), in the game of its
 * player and in everybody else's.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SHELVES } from './plants';
import { BITES, SNACK_S, Snack, TASTES, biteAt, isSnack, type SnackKind } from './snack';

/** A canvas whose 2-D context draws nothing: the fox's face paints through one. */
function fakeCanvas() {
  const ctx = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 40 });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
      if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return () => undefined;
    },
    set: (target, key, value) => { target[key] = value; return true; },
  });
  return { width: 0, height: 0, style: {}, getContext: () => ctx };
}
vi.stubGlobal('document', { createElement: fakeCanvas });
vi.stubGlobal('window', { location: { search: '' } });
const { VoxelCharacter } = await import('./voxelCharacter');

const KINDS = Object.keys(TASTES) as SnackKind[];
const seen = (snack: Snack): number => snack.group.children.filter((part) => part.visible).length;

describe('a snack', () => {
  it('is each crop of a plant rack, and the cake', () => {
    expect([...KINDS].sort()).toEqual([...SHELVES.map(({ name }) => name as string), 'cake'].sort());
    expect(['basil', 'cake', 'rocks', 'constructor', 7, null, undefined].map(isSnack)).toEqual([true, true, false, false, false, false, false]);
  });

  it('is held out first, and gone in three bites, each at the muzzle', () => {
    expect(biteAt(0)).toEqual({ out: 0, raise: 0, gone: 0 });
    expect(biteAt(0.5)).toEqual({ out: 1, raise: 0, gone: 0 });
    let was = biteAt(0)!;
    for (let t = 0; t < SNACK_S; t += 0.01) {
      const now = biteAt(t)!;
      if (now.gone !== was.gone) expect([now.gone, now.raise]).toEqual([was.gone + 1, expect.closeTo(1, 2)]);
      // (The arm never jumps.)
      expect(Math.abs(now.out + now.raise - was.out - was.raise)).toBeLessThan(0.08);
      was = now;
    }
    expect([was.gone, biteAt(SNACK_S)]).toEqual([BITES, null]);
    for (const part of [was.out, was.raise]) expect(part).toBeCloseTo(0, 2);
  });

  it.each(KINDS)('%s: every bite takes a piece of it, and all of them are small enough for a paw', (kind) => {
    const snack = new Snack(kind);
    const size = new THREE.Box3().setFromObject(snack.group).getSize(new THREE.Vector3());
    for (const side of size.toArray()) expect([side > 0.1, side < 0.42]).toEqual([true, true]);
    const counts = new Set<number>();
    while (snack.step(0.05) !== null) counts.add(seen(snack));
    expect(counts.size).toBe(BITES + 1);
    expect(seen(snack)).toBe(0);
  });

  it('lets go of all it is made of', () => {
    const snack = new Snack('tomatoes');
    new THREE.Group().add(snack.group);
    const parts = snack.group.children as THREE.Mesh[];
    let gone = 0;
    for (const { geometry, material } of parts) {
      geometry.addEventListener('dispose', () => { gone++; });
      (material as THREE.Material).addEventListener('dispose', () => { gone++; });
    }
    snack.dispose();
    expect([gone, snack.group.parent]).toEqual([2 * parts.length, null]);
  });
});

describe('the fox that eats', () => {
  type Rig = InstanceType<typeof VoxelCharacter>;
  const rig = (): { fox: Rig; arm: THREE.Group; head: THREE.Group; run(seconds: number, look?: () => void): void } => {
    const fox = new VoxelCharacter(new THREE.Scene());
    let time = 0;
    Object.assign(fox, { clock: { getDelta: () => 0.05, getElapsedTime: () => (time += 0.05) } });
    fox.setState('idle', 0);
    return {
      fox, arm: (fox as unknown as { rightArm: THREE.Group }).rightArm, head: (fox as unknown as { head: THREE.Group }).head,
      run(seconds, look) { for (let t = 0; t < seconds; t += 0.05) { fox.update(); look?.(); } },
    };
  };

  it('lifts its paw to its muzzle for each bite, and has it empty and down again after them', () => {
    const { fox, arm, head, run } = rig();
    run(1);
    const [down, hung, parts] = [arm.rotation.x, arm.rotation.z, arm.children.length];
    fox.eat('lettuce');
    expect(arm.children.length).toBe(parts + 1);
    let lifts = 0;
    let up = false;
    let bent = 0;
    run(SNACK_S, () => {
      const isUp = arm.rotation.x < -1.6 && arm.rotation.z < -0.3;
      if (isUp && !up) lifts++;
      up = isUp;
      bent = Math.max(bent, head.rotation.x);
    });
    expect([lifts, bent > 0.1]).toEqual([BITES, true]);
    run(1);
    expect(head.rotation.x).toBeLessThan(0.03);
    expect([arm.children.length, arm.rotation.z]).toEqual([parts, hung]);
    expect(arm.rotation.x).toBeCloseTo(down, 1);
  });

  it('has one thing in its paw at a time: another snack in its place, and none while it holds a phone or a drink', () => {
    const { fox, arm, run } = rig();
    const parts = arm.children.length;
    fox.eat('basil');
    fox.eat('cake');
    expect(arm.children.length).toBe(parts + 1);
    const snack = arm.children[parts];
    fox.setPhoneToEar(true);
    run(0.2);
    expect(snack.visible).toBe(false);
    fox.setPhoneToEar(false);
    run(0.2);
    expect(snack.visible).toBe(true);
    fox.setDrinkHold(0);
    run(0.2);
    expect(snack.visible).toBe(false);
    // It is over all the same.
    run(SNACK_S);
    expect(arm.children.length).toBe(parts);
  });

  it('has its arm hang as before, also after a drink in the middle of a bite', () => {
    const { fox, arm, run } = rig();
    const hung = arm.rotation.z;
    fox.eat('basil');
    run(1.3);
    expect(arm.rotation.z).toBeLessThan(hung - 0.3);
    fox.setDrinkHold(0);
    run(SNACK_S);
    expect(arm.rotation.z).toBe(hung);
  });
});

describe('the wiring', () => {
  const source = (name: string): string => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8');
  const [main, world] = [source('./main.ts'), source('./world.ts')];

  it('what our fox eats is in our players entry for as long as that takes', () => {
    expect(main).toContain('world.onEat = tellOfEating;');
    expect(main).toContain('...(eating ? { snack: eating.snack } : {}),');
    const tell = main.slice(main.indexOf('function tellOfEating('), main.indexOf('function updateLocalPlayerEntry('));
    expect(tell).toContain('window.clearTimeout(eating?.until);');
    expect(tell).toContain('snack: { kind, at: Date.now() },');
    expect(tell).toContain('window.setTimeout(() => { eating = null; updateLocalPlayerEntry(); }, SNACK_S * 1000)');
  });

  it('it turns round to whoever looks at the room, and stays as it is in first person', () => {
    const eat = world.slice(world.indexOf('private eat(kind: SnackKind): void {'), world.indexOf('this.player.eat(kind);'));
    expect(eat).toContain('if (!this.isFirstPersonView()) {');
    expect(eat).toContain('const cam = isoCameraDir(getCameraYaw());\n        this.player.faceToward(x + cam.x, z + cam.z);');
  });

  it('a remote fox eats what its entry says, once, and again what the next of its kind says', () => {
    const dress = world.indexOf('private dressPeer(avatar: RemoteAvatar, id: string): void {');
    const body = world.slice(dress, world.indexOf('if (avatar.look === look) return;', dress));
    expect(body).toContain('if (dress?.snack && dress.snack.at !== avatar.ateAt) avatar.rig.eat(dress.snack.kind);\n    avatar.ateAt = dress?.snack?.at;');
  });
});
