/** 🖐️ Where one takes hold of an AIRLOCK HATCH (hatchParts.ts): each part under the pointer that is on it, and all of them in view. */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { DOOR, HATCH_DESK, HATCH_PARTS, OUTER_DESK, boxOf, deskView, partAt, seenWhole, sideOf, spotOf, type HatchPart } from './hatchParts';
import { nextButton, type Way } from './screenButtons';

const hatch = new THREE.Group();
hatch.position.set(3, 0.7, -2);
hatch.rotation.y = Math.PI / 2;
/** Somebody who looks at a spot of the hatch, in its own frame, from right in front of all of it. */
const looks = ([x, y, z]: readonly number[], from: readonly number[] = [0.1, 1.3, 2.4]): THREE.Ray => {
  hatch.updateMatrixWorld();
  const [eye, to] = [from, [x, y, z]].map(([a, b, c]) => hatch.localToWorld(new THREE.Vector3(a, b, c)));
  return new THREE.Ray(eye, to.sub(eye).normalize());
};

it('each part is what one points at there, inside and outside', () => {
  for (const isOutside of [false, true]) {
    for (const part of ['lever', 'valve', 'rope', 'hose'] as const) expect(partAt(looks(boxOf(part, isOutside).at), hatch, isOutside, HATCH_PARTS)).toBe(part);
    expect(partAt(looks([DOOR.x, DOOR.y - 0.5, 0]), hatch, isOutside, HATCH_PARTS)).toBe('door');
    // Beside all of them there is still the hatch, and then nothing.
    expect([partAt(looks([0.7, 2.3, 0]), hatch, isOutside, HATCH_PARTS), partAt(looks([1.9, 1, 0]), hatch, isOutside, HATCH_PARTS)]).toEqual([null, undefined]);
    // What is out of reach is not there: then it is the doorway behind it.
    expect(partAt(looks(boxOf('rope', false).at), hatch, false, ['lever', 'valve', 'door'])).toBe('door');
  }
});

it('the ends of the lines hang in the doorway, on the same side of it from inside and from outside', () => {
  const [inside, outside] = [false, true].map((isOutside) => sideOf(isOutside).hooks.rope[0] - DOOR.x);
  expect(inside).toBeCloseTo(-outside);
  expect(Math.abs(inside)).toBeLessThan(DOOR.w / 2 - 0.1);
  // No two of them are in each other's way.
  for (const isOutside of [false, true]) {
    const [rope, hose] = (['rope', 'hose'] as const).map((part) => boxOf(part, isOutside));
    expect(rope.at[1] - rope.size[1] / 2).toBeGreaterThan(hose.at[1] + hose.size[1] / 2);
  }
});

it('the arrow keys come to all of them', () => {
  for (const isOutside of [false, true]) {
    const all = HATCH_PARTS.map((act) => ({ act, label: act, live: true, ...spotOf(act, isOutside) }));
    for (const from of HATCH_PARTS) {
      const [seen, next] = [new Set<HatchPart>(), [from]];
      while (next.length > 0) {
        const at = next.pop()!;
        if (seen.has(at)) continue;
        seen.add(at);
        for (const way of ['left', 'right', 'up', 'down'] as Way[]) next.push(nextButton(all, at, way)!);
      }
      expect([from, [...seen].sort()]).toEqual([from, [...HATCH_PARTS].sort()]);
    }
  }
});

it('one sees all of it, on a phone that is held upright, too', () => {
  for (const [isOutside, fov, desk] of [[false, 50, HATCH_DESK], [true, 60, OUTER_DESK]] as const) {
    for (const aspect of [1.78, 1, 0.46]) {
      const { x, y, off } = deskView(isOutside, fov, aspect);
      const camera = new THREE.PerspectiveCamera(fov, aspect, 0.01, 20);
      camera.position.set(x, y, off);
      camera.updateMatrixWorld();
      const inView = ([px, py, pz]: readonly number[]): number => { const v = new THREE.Vector3(px, py, pz).project(camera); return Math.max(Math.abs(v.x), Math.abs(v.y)); };
      const { hooks, lever, valve } = sideOf(isOutside);
      const tall = (desk.w * 540) / 400;
      for (const spot of [hooks.rope, hooks.hose, lever, valve, [desk.x + desk.w / 2, desk.y + tall / 2, desk.z], [desk.x - desk.w / 2, desk.y - tall / 2, desk.z]]) expect(inView(spot)).toBeLessThan(0.98);
      if (aspect > 1.5) expect(inView([DOOR.x - DOOR.w / 2, DOOR.y, 0])).toBeLessThan(1);
    }
  }
});

it('and whichever wall it hangs on, the player looks straight at it', () => {
  const turned = (v: THREE.Vector3): THREE.Vector3 => v.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).add(new THREE.Vector3(-3, 0, 1));
  const { x, y, off } = deskView(false, 50, 0.46);
  const { eye, anchor } = seenWhole({ eye: turned(new THREE.Vector3(0, 1.3, 1.85)), anchor: turned(new THREE.Vector3(0, 1.3, 0.1)) }, 0.46);
  expect(anchor.distanceTo(turned(new THREE.Vector3(x, y, 0.1)))).toBeLessThan(1e-6);
  expect(eye.distanceTo(turned(new THREE.Vector3(x, y, 0.1 + off)))).toBeLessThan(1e-6);
});
