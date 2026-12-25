// jackLift.ts tests: a jack goes under a piece and gets it up in three strokes, or lets it down
// again; and one that is set down goes to its place from where it was. A crate comes out of a
// rack onto the forks, and goes in there from them, and never through a shelf.

import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { FurnitureItem } from './furniture';

vi.stubGlobal('window', { location: { search: '' } });
const { Glide, JackLift } = await import('./jackLift');
const { loadFar } = await import('./jackFloor');
const { RAISED } = await import('./jackView');
const { bayHigh, bayOf } = await import('./racks');
type View = ConstructorParameters<typeof JackLift>[0];

const STEP = 1 / 50;
const sofa: FurnitureItem = { id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 1 }, rot: 0, movable: true };
function setUp(item = sofa, to = { x: 1, z: 2, a: 0 }) {
  const piece = new THREE.Group();
  const jack = { under: null, up: null, stroke: 0, swings: true, swingTo: vi.fn() };
  const there: { item: FurnitureItem | undefined } = { item };
  const lift = new JackLift(jack as unknown as View, item, 1, to, () => [there.item, piece]);
  return { there, jack: jack as unknown as { under: unknown; up: number | null; stroke: number; swings: boolean; swingTo: ReturnType<typeof vi.fn> }, piece, lift, to };
}

describe('a piece that is lifted', () => {
  it('waits until the forks are under it, and goes up in three strokes of the handle', () => {
    const { jack, piece, lift, to } = setUp();
    expect(jack.swingTo).toHaveBeenCalledWith(to);
    expect([jack.under, jack.up]).toEqual([{ kind: 'sofa-back', turn: 1 }, 0]);
    for (let i = 0; i < 40; i++) expect(lift.step(STEP)).toBe('going');
    expect([jack.up, jack.stroke, piece.position.y]).toEqual([0, 0, 0]);
    jack.swings = false;
    let [strokes, was, s] = [0, { up: 0, stroke: 0, falls: false }, 0];
    while (lift.step(STEP) === 'going') {
      s += STEP;
      expect(jack.up).toBeGreaterThanOrEqual(was.up);
      expect(piece.position.y).toBeCloseTo(jack.up! * RAISED, 6);
      const falls = jack.stroke < was.stroke;
      if (falls && !was.falls) strokes++;
      was = { up: jack.up!, stroke: jack.stroke, falls };
    }
    expect([strokes, jack.up, jack.stroke]).toEqual([3, 1, 0]);
    expect(s).toBeGreaterThan(1.1);
    expect(s).toBeLessThan(1.4);
    expect(piece.position.y).toBeCloseTo(RAISED, 6);
    // It stays up until the room has it that way.
    expect(lift.step(STEP)).toBe('up');
    lift.end();
    expect([jack.under, jack.up, jack.stroke, piece.position.y]).toEqual([null, null, 0, 0]);
  });

  it('goes down again at once if it is left after all', () => {
    const { jack, piece, lift } = setUp();
    jack.swings = false;
    for (let i = 0; i < 40; i++) lift.step(STEP);
    const high = piece.position.y;
    expect(high).toBeGreaterThan(RAISED / 2);
    lift.drop();
    expect(lift.step(STEP)).toBe('going');
    expect([piece.position.y < high, piece.position.y > 0, jack.stroke]).toEqual([true, true, 0]);
    let steps = 0;
    while (lift.step(STEP) === 'going') steps++;
    expect(steps * STEP).toBeLessThan(0.25);
    expect([jack.under, jack.up, piece.position.y]).toEqual([null, null, 0]);
    expect(lift.step(STEP)).toBe('over');
  });

  it('may be gone from the room by then', () => {
    const jack = { swingTo: vi.fn() } as unknown as View;
    const lift = new JackLift(jack, sofa, 0, { x: 0, z: 0, a: 0 }, () => [undefined, undefined]);
    lift.drop();
    expect(lift.step(1)).toBe('over');
  });
});

describe('a crate in a rack', () => {
  // In an upper bay of a rack that stands crosswise, and the jack points at it from right before
  // that.
  const bay = { x: 2, y: bayHigh(2), z: 1 };
  const crate: FurnitureItem = { id: 'crate-a', kind: 'cargo-crate', pos: { x: bay.x, z: bay.z }, rot: 1, movable: true, bay: bayOf('rack', 2) };
  const to = { x: bay.x + 1 + loadFar('cargo-crate', 1), z: bay.z, a: -Math.PI / 2 };
  const at = (piece: THREE.Group): number[] => piece.position.toArray().map((v) => Number(v.toFixed(6)));

  it('comes out first, and then down onto the forks', () => {
    const { jack, piece, lift } = setUp(crate, to);
    jack.swings = false;
    const seen: number[][] = [];
    while (lift.step(STEP) === 'going') seen.push([...at(piece), piece.rotation.y]);
    const out = seen.filter(([x]) => x < bay.x + 0.97);
    expect(out.length).toBeGreaterThan(10);
    // (Between the posts it doesn't turn: there is no room for that.)
    for (const [, y, z, yaw] of out) expect([y, z, yaw]).toEqual([bay.y, bay.z, Math.PI / 2]);
    for (const [i, [x, y]] of seen.slice(1).entries()) expect([x >= seen[i][0], y <= seen[i][1]]).toEqual([true, true]);
    // It lies on them as it is turned there.
    expect(at(piece)).toEqual([bay.x + 1, RAISED, bay.z].map((v) => Number(v.toFixed(6))));
    expect(Math.cos(piece.rotation.y - (to.a + Math.PI / 2))).toBeCloseTo(1, 6);
    expect(jack.up).toBe(1);
  });

  it('comes out evenly, whatever the strokes of the handle', () => {
    const { jack, piece, lift } = setUp(crate, to);
    jack.swings = false;
    const seen: number[] = [];
    while (lift.step(STEP) === 'going') seen.push(at(piece)[0] - bay.x);
    const steps = seen.slice(1).map((x, i) => x - seen[i]);
    // It gets faster until it is half out, and slower from there: it doesn't wait in between.
    const fastest = steps.indexOf(Math.max(...steps));
    expect(seen[fastest]).toBeGreaterThan(0.4);
    expect(seen[fastest]).toBeLessThan(0.6);
    for (let i = 1; i <= fastest; i++) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1] - 1e-5);
  });

  it('goes back in if it is left after all', () => {
    const { jack, piece, lift } = setUp(crate, to);
    jack.swings = false;
    for (let i = 0; i < 40; i++) lift.step(STEP);
    expect(at(piece)[0]).toBeGreaterThan(bay.x + 0.5);
    lift.drop();
    while (lift.step(STEP) !== 'over');
    expect([at(piece), Math.cos(piece.rotation.y - Math.PI / 2)]).toEqual([[bay.x, bay.y, bay.z], 1]);
  });

  it('goes back in where the rack is by then, if somebody has moved that', () => {
    const { jack, piece, lift, there } = setUp(crate, to);
    jack.swings = false;
    for (let i = 0; i < 40; i++) lift.step(STEP);
    there.item = { ...crate, pos: { x: -3, z: 4 }, rot: 2 };
    lift.drop();
    while (lift.step(STEP) !== 'over');
    expect([at(piece), Math.cos(piece.rotation.y - Math.PI)]).toEqual([[-3, bay.y, 4], 1]);
    // Or on the floor, if the rack is gone.
    const { bay: _, ...onFloor } = crate;
    there.item = onFloor;
    lift.end();
    expect(at(piece)).toEqual([bay.x, 0, bay.z]);
    // And whoever has it by then has it where they like.
    there.item = undefined;
    piece.position.set(7, 0, 7);
    lift.end();
    expect([piece.position.x, piece.position.z]).toEqual([7, 7]);
  });

  it('goes up first, and then in, as it is put there', () => {
    const piece = new THREE.Group();
    const from = { x: bay.x + 1, z: bay.z, y: RAISED, yaw: 0 };
    const glide = new Glide('crate-a', from);
    const seen: number[][] = [];
    while (!glide.step(STEP, crate, piece)) seen.push([...at(piece), piece.rotation.y]);
    const [before, after] = [seen.filter(([, y]) => y < bay.y - 0.03), seen.filter(([x]) => x < from.x - 0.03)];
    expect([before.length > 10, after.length > 10]).toEqual([true, true]);
    for (const [x, , z, yaw] of before) expect([x, z, yaw < Math.PI / 2]).toEqual([from.x, from.z, true]);
    for (const [, , , yaw] of after) expect(yaw).toBe(Math.PI / 2);
    for (const [i, [x, y]] of seen.slice(1).entries()) expect([x <= seen[i][0], y >= seen[i][1]]).toEqual([true, true]);
    expect([at(piece), piece.rotation.y]).toEqual([[bay.x, bay.y, bay.z], Math.PI / 2]);
    expect(seen.length * STEP).toBeGreaterThan(0.7);
    expect(seen.length * STEP).toBeLessThan(1.1);
  });
});

describe('a piece that is set down', () => {
  const item = sofa;

  it('goes from the forks to its place, turning the shorter way', () => {
    const piece = new THREE.Group();
    // (Its yaw as a jack has it that has gone round and round.)
    const glide = new Glide('sofa', { x: 2, z: 2, y: 0.24, yaw: -3 + 2 * Math.PI });
    expect(glide.step(0, item, piece)).toBe(false);
    expect(piece.position.toArray().map((v) => Number(v.toFixed(6)))).toEqual([2, 0.24, 2]);
    const end = new THREE.Euler(0, piece.rotation.y, 0).y;
    expect(Math.cos(end + 3)).toBeCloseTo(1, 6);
    let [steps, was, round] = [0, piece.rotation.y, 0];
    const step = (): boolean => {
      const there = glide.step(STEP, item, piece);
      round += Math.abs(piece.rotation.y - was);
      was = piece.rotation.y;
      return there;
    };
    while (!step()) steps++;
    expect(steps * STEP).toBeGreaterThan(0.3);
    expect(steps * STEP).toBeLessThan(0.5);
    expect(round).toBeCloseTo(3, 6);
    expect([piece.position.toArray(), piece.rotation.y]).toEqual([[3, 0, 1], 0]);
  });

  it('is there at once if the room does not have it any more', () => {
    expect(new Glide('sofa', { x: 0, z: 0, y: 0, yaw: 0 }).step(STEP, undefined, new THREE.Group())).toBe(true);
    expect(new Glide('sofa', { x: 0, z: 0, y: 0, yaw: 0 }).step(STEP, item, undefined)).toBe(true);
  });
});
