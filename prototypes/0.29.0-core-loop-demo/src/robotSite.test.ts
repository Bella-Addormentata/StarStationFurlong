/**
 * 🔧 A robot that a charging dock puts together, part by part (robotSite.ts), and the same robot
 * whole, as it walks off to its place in line.
 */
import * as THREE from 'three';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FURNITURE } from './furniture';
import { rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid } from './pathfinding';
import { PoolWaiter } from './poolWaiter';
import { RobotSite } from './robotSite';

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const AT = { x: 1, z: -2 };
const ROOM = [...FURNITURE];
let scene: THREE.Scene;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  FURNITURE.splice(0, FURNITURE.length);
  rebuildObstacles();
  rebakeWalkableGrid();
  scene = new THREE.Scene();
});
afterEach(() => vi.useRealTimers());
afterAll(() => {
  FURNITURE.splice(0, FURNITURE.length, ...ROOM);
  rebuildObstacles();
  rebakeWalkableGrid();
});

const meshesOf = (thing: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  thing.traverseVisible((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  return meshes;
};
const seen = (bot: PoolWaiter): THREE.Mesh[] => meshesOf(bot.group).filter((mesh) => mesh.scale.length() > 0.01);
const poseOf = (bot: PoolWaiter): Array<number[]> => meshesOf(bot.group).map((mesh) => [...mesh.position, ...mesh.scale].map((n) => Math.round(n * 1e6) / 1e6 + 0));
const lamps = (): number[] => [...new Set(meshesOf(scene).flatMap(({ material }) => (material instanceof THREE.MeshStandardMaterial && material.emissiveIntensity > 1 ? [material.emissive.getHex()] : [])))];
const begin = () => {
  const bot = new PoolWaiter(scene, [[-3, 3], [3, 3]], AT);
  bot.standStill(0); // (it has no tray in its hands till it is at work)
  const whole = poseOf(bot);
  return { bot, whole, site: new RobotSite(scene, bot, AT, Math.PI / 2, { x: 0, z: -3 }, { begins: T0, ready: T0 + 8 * MIN }) };
};

it('has nothing of it there at first, and more and more from the soles up: the machine first, and what goes over it last', () => {
  const { bot, site } = begin();
  expect(seen(bot)).toHaveLength(0);
  const all = meshesOf(bot.group).length;
  let before = 0;
  let high = 0;
  for (let minute = 1; minute < 8; minute++) {
    vi.setSystemTime(T0 + minute * MIN);
    site.update(1 / 60);
    const now = seen(bot);
    expect(now.length, `minute ${minute}`).toBeGreaterThan(before);
    expect(now.every((mesh) => bot.isMachine(mesh)), `minute ${minute}`).toBe(true);
    bot.group.updateMatrixWorld(true);
    // No hand is there before its shoulder: what is out to the side between its hips and its neck.
    const places = now.map((mesh) => bot.group.worldToLocal(new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3())));
    const arms = places.filter(({ x, y }) => Math.abs(x) > 0.15 && y > 1.1 && y < 1.8);
    for (const { x } of arms) expect(arms.some((other) => other.x * x > 0 && other.y > 1.55), `minute ${minute}`).toBe(true);
    const top = Math.max(...now.map((mesh) => new THREE.Box3().setFromObject(mesh).max.y));
    expect(top).toBeGreaterThanOrEqual(high - 0.5); // (a part comes down from a little above its place)
    [before, high] = [now.length, top];
  }
  expect([before < all, high > 1.5]).toEqual([true, true]);
  // All of the machine is there when the time is over, and no more than that: it is not ready before the room says so.
  vi.setSystemTime(T0 + 9 * MIN);
  site.update(1 / 60);
  expect(seen(bot)).toEqual(meshesOf(bot.group).filter((mesh) => bot.isMachine(mesh)));
  // It stands where it was put, turned as it was, and nowhere else.
  expect([bot.getPosition().x, bot.getPosition().z, bot.group.rotation.y]).toEqual([AT.x, AT.z, Math.PI / 2]);
});

it('shows as much of it to whoever comes in later as to those who saw it begin', () => {
  const first = begin();
  vi.setSystemTime(T0 + 5 * MIN);
  first.site.update(1);
  const second = begin();
  expect(poseOf(second.bot)).toEqual(poseOf(first.bot));
  // It waited for the one before it, which was called off: it begins sooner than it was to.
  second.site.when = { begins: T0 + 6 * MIN, ready: T0 + 14 * MIN };
  second.site.update(1);
  expect(seen(second.bot)).toHaveLength(0);
});

it('leaves the whole robot behind and nothing else once it is ready, though its clock is behind', () => {
  const { bot, whole, site } = begin();
  vi.setSystemTime(T0 + 3 * MIN);
  site.update(1);
  expect(poseOf(bot)).not.toEqual(whole);
  expect(scene.children.length).toBeGreaterThan(1);
  expect(site.finish()).toBe(bot);
  expect([scene.children, poseOf(bot)]).toEqual([[bot.group], whole]);
});

it('is gone with all that belongs to it when it is called off, and out of sight with the room', () => {
  const { site } = begin();
  site.visible = false;
  expect(scene.children.some(({ visible }) => visible)).toBe(false);
  site.visible = true;
  expect(scene.children.every(({ visible }) => visible)).toBe(true);
  site.dispose();
  expect(scene.children).toHaveLength(0);
});

it('📈 stays in the frame if it came out broken: it leans, with red lamps and sparks, until it is repaired', () => {
  const { bot, whole, site } = begin();
  const good = lamps();
  vi.setSystemTime(T0 + 3 * MIN); // (as another computer's clock may have it)
  site.isBroken = true;
  let sparks = 0;
  const flies = scene.children.flatMap((o) => meshesOf(o)).find((mesh) => mesh.geometry instanceof THREE.OctahedronGeometry)!;
  const spots = new Set<string>();
  for (let i = 0; i < 600; i++) {
    site.update(1 / 60);
    if (flies.scale.x < 0.1) continue;
    sparks++;
    spots.add(flies.position.toArray().map((n) => n.toFixed(2)).join());
  }
  expect([sparks > 30, sparks < 500, spots.size > 3]).toEqual([true, true, true]);
  // All of the machine is there, and it leans over, but stays inside the frame.
  expect(seen(bot)).toEqual(meshesOf(bot.group).filter((mesh) => bot.isMachine(mesh)));
  expect([bot.group.rotation.z > 0.05, bot.group.rotation.z < 0.2, lamps().includes(0xff4a36)]).toEqual([true, true, true]);
  expect(good).not.toContain(0xff4a36);
  // Repaired, it is whole and upright.
  expect(site.finish()).toBe(bot);
  expect([bot.group.rotation.z, poseOf(bot)]).toEqual([0, whole]);
});
