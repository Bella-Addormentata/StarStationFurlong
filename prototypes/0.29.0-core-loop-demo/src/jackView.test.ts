/** 🛒 A pallet jack at a fox's paw: it rolls along behind, its handle in the paws that reach for
 *  it, and what is on its forks goes up, turns and is drawn where it says. */

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Held } from './arms';
import { halfAlong, loadFar } from './jackFloor';
import { HANDLE, ahead, behind, wrap, type Spot } from './jackTrail';
import { oreOf } from './ore';
import { LIFT, WHEELS_Z } from './palletJackBuild';

/** A canvas whose 2-D context draws nothing. */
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
const { JackView, RAISED } = await import('./jackView');
const { SHOULDER } = await import('./voxelCharacter');

const sofa: Held = { kind: 'sofa-back', turn: 1 };
const jack = (load?: Held, over: Partial<Held> = {}): Held => ({ kind: 'pallet-jack', ...(load && { load }), ...over });

/** A fox that has one by the handle, as its rig has it: turned to `yaw`, a little behind the
 *  way that it goes. */
class Fox {
  readonly view = new JackView();
  readonly rig = new THREE.Group();
  constructor(public at: Spot, public facing = 0, readonly size = 1, private readonly lag = 0.2) {
    this.rig.add(this.view.group);
  }
  step(seconds = 0, dt = 1 / 60): void {
    for (let s = 0; s === 0 || s < seconds; s += dt) {
      const yaw = this.facing - this.lag;
      this.view.step(this.at, this.facing, yaw, this.size, dt);
      this.rig.position.set(this.at.x, 0, this.at.z);
      this.rig.rotation.y = yaw;
      this.rig.updateMatrixWorld(true);
    }
  }
  /** It walks that way for so many metres. */
  walk(facing: number, far: number): void {
    this.facing = facing;
    for (let i = 0; i < far / 0.04; i++) { this.at = ahead(this.at, facing, 0.04); this.step(); }
  }
  /** Where the big wheels are drawn, and which way the forks point there. */
  drawn(): { x: number; z: number; a: number } {
    const body = this.view.group.children[0];
    const [at, turned] = [body.getWorldPosition(new THREE.Vector3()), new THREE.Euler().setFromQuaternion(body.getWorldQuaternion(new THREE.Quaternion()), 'YXZ')];
    return { x: at.x, z: at.z, a: turned.y };
  }
  /** How far an arm misses the loop of the handle by: 0 is the left one, as in the rig. */
  misses(arm: 0 | 1): number {
    const pose = this.view.arms[arm]!;
    const from = new THREE.Vector3((arm ? 1 : -1) * SHOULDER.x * this.size, SHOULDER.y * this.size, 0);
    const to = new THREE.Vector3(Math.sin(pose.z), -Math.cos(pose.z) * Math.cos(pose.x), -Math.cos(pose.z) * Math.sin(pose.x));
    const ray = new THREE.Ray(from, to);
    let least = Infinity;
    // (The fox looks along +z of its own.)
    const own = new THREE.Matrix4().makeRotationY(-this.facing).multiply(new THREE.Matrix4().makeTranslation(-this.at.x, 0, -this.at.z));
    this.view.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || !part.visible) return;
      const points = (part.geometry as THREE.BufferGeometry).attributes.position;
      for (let i = 0; i < points.count; i++) least = Math.min(least, ray.distanceToPoint(new THREE.Vector3().fromBufferAttribute(points, i).applyMatrix4(part.matrixWorld).applyMatrix4(own)));
    });
    return least;
  }
}
/** Every corner of what is to be seen of it, in the room. */
function points(fox: Fox): THREE.Vector3[] {
  const all: THREE.Vector3[] = [];
  fox.view.group.traverse((part) => {
    if (!(part instanceof THREE.Mesh) || !part.visible) return;
    const at = (part.geometry as THREE.BufferGeometry).attributes.position;
    for (let i = 0; i < at.count; i++) all.push(new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(part.matrixWorld));
  });
  return all;
}
const same = (a: { x: number; z: number; a: number }, b: { x: number; z: number; a: number }): void => {
  expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(0, 5);
  expect(wrap(a.a - b.a)).toBeCloseTo(0, 5);
};

const disposed = new Set<THREE.BufferGeometry>();
/** What it is made of, as long as nobody lets go of it. */
function geometries(fox: Fox): Set<THREE.BufferGeometry> {
  const all = new Set<THREE.BufferGeometry>();
  fox.view.group.traverse((part) => { if (part instanceof THREE.Mesh) all.add(part.geometry as THREE.BufferGeometry); });
  for (const one of all) one.addEventListener('dispose', () => disposed.add(one));
  return all;
}

describe('a jack that a fox has by the handle', () => {
  it('is behind it at first, and drawn where it is, whichever way the rig is turned', () => {
    const fox = new Fox({ x: 2, z: -1 }, 0.8);
    fox.view.show(jack());
    expect([fox.view.pose, fox.view.drawn()]).toEqual([null, null]);
    fox.step();
    same(fox.view.pose!, behind(fox.at, 0.8));
    same(fox.drawn(), fox.view.pose!);
    fox.walk(2.1, 5);
    same(fox.drawn(), fox.view.pose!);
    expect(Math.hypot(fox.view.pose!.x - fox.at.x, fox.view.pose!.z - fox.at.z)).toBeCloseTo(HANDLE, 5);
    expect(Math.abs(wrap(fox.view.pose!.a - 2.1))).toBeGreaterThan(2.8);
  });

  it('is where its player says it was, if that is by the fox at all', () => {
    const at = { x: 2 + HANDLE, z: -1, a: 1.2 };
    for (const [says, is] of [[at, at], [{ ...at, x: 8 }, behind({ x: 2, z: -1 }, 0)]] as const) {
      const fox = new Fox({ x: 2, z: -1 });
      fox.view.show(jack(undefined, { at: says }));
      fox.step();
      same(fox.view.pose!, is);
    }
  });

  it('is behind the fox again where that got to somewhere else at once', () => {
    const fox = new Fox({ x: 0, z: 0 });
    fox.view.show(jack());
    fox.step();
    fox.view.swingTo({ ...ahead(fox.at, 1, HANDLE), a: 1 });
    fox.at = { x: 5, z: 5 };
    fox.step();
    same(fox.view.pose!, behind(fox.at, 0));
    expect(fox.view.swings).toBe(false);
  });

  it('is swung round to where it goes next, in less than a second', () => {
    const fox = new Fox({ x: 1, z: 1 });
    fox.view.show(jack());
    // Not before it was anywhere.
    fox.view.swingTo({ x: 1, z: 1 + HANDLE, a: 0 });
    expect(fox.view.swings).toBe(false);
    fox.step();
    const to = { x: 1, z: 1 + HANDLE, a: 0 };
    fox.view.show(jack(sofa, { at: to }));
    let s = 0;
    while (fox.view.swings && s < 2) { fox.step(); s += 1 / 60; }
    expect(s).toBeGreaterThan(0.8);
    expect(s).toBeLessThan(1);
    same(fox.view.pose!, to);
    // A little way round is there sooner.
    fox.view.swingTo({ ...ahead(fox.at, 0.4, HANDLE), a: 0.4 });
    for (s = 0; fox.view.swings && s < 2;) { fox.step(); s += 1 / 60; }
    expect(s).toBeGreaterThan(0.3);
    expect(s).toBeLessThan(0.5);
    fox.view.swingTo(to);
    fox.step(1);
    // Said once more it stays, and so it does where it is on its way out of reach.
    fox.view.show(jack(sofa, { at: { ...to } }));
    expect(fox.view.swings).toBe(false);
    fox.view.swingTo({ x: 9, z: 9, a: 0 });
    fox.step();
    expect(fox.view.swings).toBe(false);
    same(fox.view.pose!, to);
  });
});

it('rolls on its wheels as it goes along', () => {
  const fox = new Fox({ x: 0, z: 0 });
  fox.view.show(jack());
  fox.step();
  const rolled = (): number => { let most = 0; fox.view.group.traverse(({ rotation }) => { most = Math.max(most, rotation.x); }); return most; };
  const was = rolled();
  fox.walk(0, 2);
  // (Its big wheels are 11 cm from the middle to the floor.)
  expect(rolled() - was).toBeGreaterThan(1.9 / 0.112);
  expect(rolled() - was).toBeLessThan(2.1 / 0.112);
});

describe('what is on its forks', () => {
  it('goes up on them, and is drawn where it says', () => {
    const fox = new Fox({ x: 0, z: 0 }, 0.5);
    fox.view.show(jack());
    fox.step();
    expect(fox.view.drawn()).toMatchObject({ y: 0, x: ahead(fox.view.pose!, fox.view.pose!.a, -WHEELS_Z).x });
    fox.view.show(jack(sofa));
    fox.step();
    expect(fox.view.drawn()!.y).toBeLessThan(RAISED / 2 + 0.06);
    // It lies there from the first moment as it is said, and only its height changes.
    const first = fox.view.drawn()!;
    expect([first.yaw - fox.view.pose!.a, Math.hypot(first.x - fox.view.pose!.x, first.z - fox.view.pose!.z)]).toEqual([expect.closeTo(Math.PI / 2, 6), expect.closeTo(loadFar('sofa-back', 1), 6)]);
    fox.step(1.5);
    const { x, y, z, yaw } = fox.view.drawn()!;
    expect(y).toBeCloseTo(RAISED, 3);
    expect(yaw).toBeCloseTo(fox.view.pose!.a + Math.PI / 2, 3);
    expect(Math.hypot(x - fox.view.pose!.x, z - fox.view.pose!.z)).toBeCloseTo(loadFar('sofa-back', 1), 3);
    // And that is where it is: its lowest part so high, and its middle there.
    const parts: THREE.Object3D[] = [];
    fox.view.group.traverse((part) => { if (part.name === 'in-arms' || part.userData.itemId === 'in-arms') parts.push(part); });
    const piece = parts.at(-1)!;
    const at = piece.getWorldPosition(new THREE.Vector3());
    expect([at.x - x, at.y - y, at.z - z].every((d) => Math.abs(d) < 0.01)).toBe(true);
  });

  it('turns by the shorter way, and is a new piece only when it is another', () => {
    const fox = new Fox({ x: 0, z: 0 });
    fox.view.show(jack({ kind: 'sofa-back', turn: 3 }));
    fox.step(1.5);
    const from = fox.view.drawn()!.yaw;
    fox.view.show(jack({ kind: 'sofa-back' }));
    let round = 0;
    let was = from;
    for (let i = 0; i < 90; i++) { fox.step(); const { yaw } = fox.view.drawn()!; round += Math.abs(yaw - was); was = yaw; }
    expect(round).toBeCloseTo(Math.PI / 2, 2);
    expect(wrap(was - from)).toBeCloseTo(Math.PI / 2, 2);
    // The crate on it is filled up: that is another picture.
    const crate = (iron: number): Held => ({ kind: 'cargo-crate', crate: { label: { by: { key: 'k', name: 'Ann' }, at: 1, opens: 'all' }, ore: oreOf({ iron }) } });
    const parts = (): string => { const all: string[] = []; fox.view.group.traverse(({ uuid }) => all.push(uuid)); return all.join(); };
    const before = geometries(fox);
    fox.view.show(jack(crate(50)));
    // (And the sofa is gone for good.)
    const kept = geometries(fox);
    expect([[...before].some((one) => !kept.has(one)), [...before].filter((one) => !kept.has(one)).every((one) => disposed.has(one))]).toEqual([true, true]);
    const full = parts();
    fox.view.show(jack({ ...crate(50), turn: 1 }));
    expect(parts()).toBe(full);
    fox.view.show(jack(crate(0)));
    expect(parts()).not.toBe(full);
  });

  it('has the forks go under it first, as far up as something else says', () => {
    const fox = new Fox({ x: 0, z: 0 });
    fox.view.show(jack());
    fox.step();
    /** How far its forks go from its big wheels. */
    const long = (): number => {
      const { x, z, a } = fox.view.pose!;
      const own = new THREE.Matrix4().makeRotationY(-a).multiply(new THREE.Matrix4().makeTranslation(-x, 0, -z));
      return new THREE.Box3().setFromPoints(points(fox).map((at) => at.applyMatrix4(own))).max.z;
    };
    const usual = long();
    fox.view.under = { kind: 'bunk-bed', turn: 1 };
    fox.view.up = 0.5;
    // They get longer little by little, up to a little less than what goes on them.
    fox.step(0.15);
    const soon = long();
    fox.step(1.5);
    const end = loadFar('bunk-bed', 1) + halfAlong('bunk-bed', 1);
    expect([soon > usual, soon < long() - 0.2, long()]).toEqual([true, true, expect.closeTo(end - 0.35, 2)]);
    fox.view.show(jack(sofa));
    fox.step(1);
    expect(fox.view.drawn()!.y).toBeCloseTo(RAISED - LIFT / 2, 6);
    fox.view.up = null;
    fox.view.under = null;
    fox.step(1.5);
    expect(fox.view.drawn()!.y).toBeCloseTo(RAISED, 3);
  });
});

describe('its handle', () => {
  it.each([1, 1.6, 0.6])('is in the one paw that pulls it, or in both as it is pushed, for a fox %s times as big', (size) => {
    const fox = new Fox({ x: 0, z: 0 }, 0, size);
    fox.view.show(jack());
    fox.step(0.5);
    const paws = (): string => fox.view.arms.map((arm) => (arm ? 'x' : '-')).join('');
    expect(paws()).toBe('-x');
    expect(fox.misses(1)).toBeLessThan(0.08);
    // At its left side it is the left paw's, and right behind it stays that.
    fox.view.swingTo({ ...ahead(fox.at, -Math.PI / 2, HANDLE), a: -Math.PI / 2 });
    fox.step(1.5);
    expect(paws()).toBe('x-');
    expect(fox.misses(0)).toBeLessThan(0.08);
    fox.view.swingTo(behind(fox.at, 0));
    fox.step(1.5);
    expect(paws()).toBe('x-');
    fox.view.swingTo({ ...ahead(fox.at, 0, HANDLE), a: 0 });
    fox.step(1.5);
    expect(paws()).toBe('xx');
    for (const arm of [0, 1] as const) expect(fox.misses(arm)).toBeLessThan(0.08);
    // Each has its own side of the handle, whether that comes towards the fox or not.
    const apart = (): number => fox.view.arms[1]!.z - fox.view.arms[0]!.z;
    const crossed = 2 * Math.asin(Math.min(1, (SHOULDER.x * size + 0.13) / 0.8));
    expect(Math.abs(apart())).toBeLessThan(crossed);
    // A stroke of the pump: the handle comes down, away from the fox.
    const before = fox.view.arms.map((arm) => arm!.x);
    fox.view.stroke = 1;
    fox.step(0.5);
    expect(fox.view.arms.every((arm, i) => Math.abs(arm!.x - before[i]) > 0.03)).toBe(true);
    for (const arm of [0, 1] as const) expect(fox.misses(arm)).toBeLessThan(0.08);
  });
});

it('leaves nothing behind', () => {
  const fox = new Fox({ x: 0, z: 0 });
  fox.view.show(jack(sofa));
  fox.step();
  const all = geometries(fox);
  expect(all.size).toBeGreaterThan(20);
  fox.view.dispose();
  expect([fox.rig.children, [...all].filter((one) => !disposed.has(one))]).toEqual([[], []]);
  // Nor the light of a lamp that is on its forks, which goes along without it.
  const [gone, other] = [vi.spyOn(THREE.PointLight.prototype, 'dispose'), new Fox({ x: 0, z: 0 })];
  other.view.show(jack({ kind: 'lamp-table' }));
  expect(gone).not.toHaveBeenCalled();
  other.view.dispose();
  expect(gone).toHaveBeenCalledOnce();
  gone.mockRestore();
});
