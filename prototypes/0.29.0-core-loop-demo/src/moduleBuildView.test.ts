/**
 * 🏗️ The drawing of a module under construction: what stands at each point of
 * the work, the arms at it, and that nothing of it is left behind or in the
 * way of a click.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { unitsNow, unitsOfSteps } from './buildUnits';
import type { CupolaWall } from './cupola';
import type { DoorWall } from './doorLayoutDoc';
import { fitPieces } from './fitPieces';
import { tankLine, type HullFitting } from './hullFitting';
import { PANEL_WIDE, WING_SIDES, widestOn, type PanelSize } from './hullPanel';
import { TANK_ACROSS, type HullTank, type TankSize } from './hullTank';
import { SURFACES, computeOctagonProfile, type HullSurface } from './hullSection';
import { MAX_ARMS, modulePieces } from './moduleBuildParts';
import { ModuleBuildView, moduleSite, hullSite } from './moduleBuildView';
import { OUT, STANDARD, barrelOf, onSide } from './moduleHullParts';
import { buildSteps } from './moduleSize';

/** How many pieces stand (instances with a size, objects shown); the arms
 *  are apart. */
function standing(view: ModuleBuildView): number {
  const m = new THREE.Matrix4();
  let n = 0;
  for (const child of view.group.children) {
    if (child instanceof THREE.InstancedMesh) {
      for (let i = 0; i < child.count; i++) {
        child.getMatrixAt(i, m);
        if (Math.abs(m.determinant()) > 1e-9) n++;
      }
    } else if (child instanceof THREE.Mesh && child.visible) n++;
  }
  return n;
}

/** The standard module, hanging on the middle of this wall. */
const viewAt = (wall: DoorWall) => new ModuleBuildView(moduleSite({ halfX: 6, halfZ: 6 }, { wall, lateral: 0 }));
const armsAt = (view: ModuleBuildView) => view.group.children.filter((c) => c.type === 'Group' && c.visible).length;

describe('a module being built, as drawn', () => {
  it('shows each step whole before the next, and the truss only for the frame', () => {
    const pieces = modulePieces(STANDARD, { wall: 'y-', lateral: 0 });
    const upTo = (step: number) => pieces.filter((p) => p.step <= step && !p.jig).length;
    const view = viewAt('y-');
    view.update(0.1, 0, 1, false);
    expect(standing(view)).toBe(0);
    view.update(0.1, 1, 1, false);
    expect(standing(view)).toBe(upTo(0) + 3); // still on its truss
    for (const step of [1, 2, 3]) {
      view.update(0.1, step + 1, 1, false);
      expect(standing(view)).toBe(upTo(step));
    }
  });

  it('🧑‍🏭 shows what is on part by part, where players fit it by hand', () => {
    const steps = buildSteps();
    const site = moduleSite({ halfX: 6, halfZ: 6 }, { wall: 'y-', lateral: 0 });
    const pieces = fitPieces(site.parts, steps);
    const whole = (on: ReadonlySet<number>, step: number) => site.parts.filter(({ jig, step: its }, i) => !jig && (pieces.into(i).length > 0 ? pieces.into(i).every((no) => on.has(no)) : its < step)).length;
    const view = new ModuleBuildView(site);
    const first = unitsNow(steps, [], 0);
    view.updateFitted(0.1, first, pieces, 0, false);
    expect(standing(view)).toBe(0); // …and for whoever is out there the truss is out already:
    view.updateFitted(9, first, pieces, 0, false, true);
    expect(standing(view)).toBe(3);
    // One part: all that it is made up of comes in, and nothing else does.
    const one = unitsNow(steps, [2], 0);
    view.updateFitted(9, one, pieces, 0, false, true);
    expect(standing(view)).toBe(3 + whole(one.on, 0));
    expect(whole(one.on, 0)).toBeGreaterThan(0);
    // The next is there at once for whoever held it in its place.
    const two = unitsNow(steps, [2, 5], 0);
    for (const piece of pieces.of(5)) view.setOn(piece);
    view.updateFitted(0.001, two, pieces, 0, false, true);
    expect(standing(view)).toBe(3 + whole(two.on, 0));
    // 🤖 A robot has an arm at the part in its hands, and that is on its way.
    const half = unitsNow(steps, [2, 5], unitsOfSteps(steps)[0].ms / 2, 1);
    view.updateFitted(9, half, pieces, 1, true, true);
    expect(armsAt(view)).toBe(1);
    expect(standing(view)).toBeGreaterThan(3 + whole(two.on, 0));
    // All of it, and the truss is gone.
    const all = unitsNow(steps, unitsOfSteps(steps).map(({ no }) => no), 0);
    view.updateFitted(9, all, pieces, 0, false, true);
    expect([standing(view), armsAt(view)]).toEqual([site.parts.filter(({ jig }) => !jig).length, 0]);
  });

  it('stands at any size where the finished module will, along x as well', () => {
    const boxOf = (halfX: number, halfZ: number, at: { x: number; z: number; rotY: number }, ...cupolas: CupolaWall[]) => {
      const view = new ModuleBuildView(moduleSite({ halfX, halfZ }, { wall: 'y-', lateral: 0 }, cupolas));
      view.place(at);
      view.update(0.1, 3, 1, false); // plates on, the fit-out still to come
      view.group.updateMatrixWorld(true);
      const box = new THREE.Box3();
      const [m, one] = [new THREE.Matrix4(), new THREE.Box3()];
      for (const child of view.group.children) {
        if (!(child instanceof THREE.InstancedMesh)) continue;
        child.geometry.computeBoundingBox();
        for (let i = 0; i < child.count; i++) {
          child.getMatrixAt(i, m);
          if (Math.abs(m.determinant()) < 1e-9) continue;
          box.union(one.copy(child.geometry.boundingBox!).applyMatrix4(m.premultiply(child.matrixWorld)));
        }
      }
      view.dispose();
      return { x: [box.min.x, box.max.x].map(Math.round), z: [box.min.z, box.max.z].map(Math.round) };
    };
    expect(boxOf(6, 9, { x: 0, z: 20, rotY: 0 })).toEqual({ x: [-6, 6], z: [11, 29] });
    expect(boxOf(9, 6, { x: 0, z: 20, rotY: 0 })).toEqual({ x: [-9, 9], z: [14, 26] });
    expect(boxOf(6, 9, { x: 20, z: 0, rotY: Math.PI / 2 })).toEqual({ x: [11, 29], z: [-6, 6] });
    // Up to the glass of a cupola, whichever way it lies.
    expect(boxOf(6, 9, { x: 0, z: 20, rotY: 0 }, 'y-').z).toEqual([13, 29]);
    expect(boxOf(9, 6, { x: 0, z: 20, rotY: 0 }, 'x+').x).toEqual([-9, 7]);
  });

  it('has an arm for each robot at work, none once it is built', () => {
    const view = viewAt('x-');
    // Waiting for the first beams: nothing out there for an arm to stand on.
    view.update(0.1, 0, 3, false);
    expect(armsAt(view)).toBe(0);
    view.update(0.1, 1.5, 3, true);
    expect(armsAt(view)).toBe(3);
    view.update(0.1, 1.5, 9, true);
    expect(armsAt(view)).toBe(MAX_ARMS);
    // Out of materials: they wait where they are; called away: they are gone.
    view.update(0.1, 1.5, 9, false);
    expect(armsAt(view)).toBe(MAX_ARMS);
    view.update(0.1, 1.5, 0, false);
    expect(armsAt(view)).toBe(0);
    view.update(0.1, 4, 3, true);
    expect(armsAt(view)).toBe(0);
  });

  it('has the fuel tanks on it come off before anything else, when it is taken apart', () => {
    const half = { halfX: 6, halfZ: 6 };
    const tank: HullTank = { side: 'ridge', across: 3, long: 12, along: 0 };
    const { parts } = moduleSite(half, { wall: 'y-', lateral: 0 }, [], [tank]);
    const plain = moduleSite(half, { wall: 'y-', lateral: 0 }).parts;
    expect(parts.slice(0, plain.length).map((p) => [p.shape, p.step])).toEqual(plain.map((p) => [p.shape, p.step]));
    const its = parts.slice(plain.length);
    expect(its.map((p) => p.shape)).toEqual(expect.arrayContaining(['foot', 'tankSkin', 'strap', 'elbow']));
    expect(new Set(its.map((p) => p.step))).toEqual(new Set([3]));
    const view = new ModuleBuildView(moduleSite(half, { wall: 'y-', lateral: 0 }, [], [tank]));
    view.update(0.1, 4, 1, false);
    const whole = standing(view);
    view.update(0.1, 3, 1, false);
    expect(whole - standing(view)).toBe(parts.filter((p) => p.step === 3).length);
  });

  it('puts the arcs out when nothing is in hand', () => {
    const view = viewAt('x-');
    const arcs = () => {
      let lit = 0;
      view.group.traverse((o) => { if (o instanceof THREE.Sprite && o.visible) lit++; });
      return lit;
    };
    for (let i = 0; i < 60 && arcs() === 0; i++) view.update(0.05, 1.5, 3, true);
    expect(arcs()).toBeGreaterThan(0);
    // The step is finished at once (DEV menu), and the next has no materials.
    view.update(0.05, 2, 3, false);
    expect([armsAt(view), arcs()]).toEqual([3, 0]);
  });

  it('is never in the way of the pointer', () => {
    const view = viewAt('y+');
    view.update(0.1, 3.5, 4, true);
    view.group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 30, 0), new THREE.Vector3(0, -1, 0));
    expect(ray.intersectObject(view.group, true)).toEqual([]);
  });

  it('leaves the scene with everything it made', () => {
    const scene = new THREE.Group();
    const view = viewAt('y-');
    scene.add(view.group);
    view.update(0.1, 2.5, 2, true);
    const kept = new Set<THREE.BufferGeometry | THREE.Material>();
    const keep = (made: THREE.BufferGeometry | THREE.Material | undefined) => {
      if (!made) return;
      kept.add(made);
      (made as THREE.BufferGeometry).addEventListener('dispose', () => kept.delete(made));
    };
    view.group.traverse((o) => {
      keep((o as THREE.Mesh).geometry);
      keep((o as THREE.Mesh).material as THREE.Material | undefined);
    });
    expect(kept.size).toBeGreaterThan(20);
    view.dispose();
    expect(scene.children).toEqual([]);
    expect(kept.size).toBe(0);
  });
});

describe('fuel tanks being put on a module, as drawn', () => {
  const tanks: HullTank[] = [{ side: 'roof-pos', across: 3, long: 10, along: 2 }, { side: 'floor', across: 1.5, long: 6, along: -3 }];

  it('go up step by step where they will be, along x as well', () => {
    for (const half of [{ halfX: 6, halfZ: 9 }, { halfX: 9, halfZ: 6 }]) {
      const site = hullSite(half, [], tanks);
      const view = new ModuleBuildView(site);
      for (const step of [0, 1, 2, 3]) {
        view.update(0.1, step + 1, 1, false);
        expect(standing(view)).toBe(site.parts.filter((p) => p.step <= step).length);
      }
      view.place({ x: 0, z: 0, rotY: 0 });
      view.group.updateMatrixWorld(true);
      const at = new THREE.Vector3();
      const m = new THREE.Matrix4();
      const feet: THREE.Vector3[] = [];
      for (const child of view.group.children) {
        if (!(child instanceof THREE.InstancedMesh)) continue;
        for (let i = 0; i < child.count; i++) {
          child.getMatrixAt(i, m);
          feet.push(at.setFromMatrixPosition(m.premultiply(child.matrixWorld)).clone());
        }
      }
      // Every piece of them is by the one or the other.
      const lines = tanks.map((t) => tankLine(computeOctagonProfile(half), t)).map(({ from, to, r }) => ({
        line: new THREE.Line3(new THREE.Vector3(from.x, from.y, from.z), new THREE.Vector3(to.x, to.y, to.z)), r,
      }));
      for (const foot of feet) {
        expect(Math.min(...lines.map(({ line, r }) => line.closestPointToPoint(foot, true, at).distanceTo(foot) - r))).toBeLessThan(0.3);
      }
      view.dispose();
    }
  });

  // Every size on the sides that take it.
  const profile = computeOctagonProfile({ halfX: 6, halfZ: 9 });
  const all = (on: readonly HullSurface[], size: TankSize | PanelSize) => on.map((side) => ({ side, ...size, along: 0 }) as HullFitting);
  it.each([
    ...TANK_ACROSS.map((across) => [`tanks ${across} m thick`, all(SURFACES, { across, long: 18 })] as const),
    ...PANEL_WIDE.flat.slice(0, 3).map((wide) => [
      `panels ${wide} m wide`, all(SURFACES.filter((side) => widestOn(profile, side) >= wide), { kind: 'flat', wide, long: 18 }),
    ] as const),
    ...PANEL_WIDE.wing.map((wide) => [`wings ${wide} m wide`, all(WING_SIDES, { kind: 'wing', wide, long: 12 })] as const),
  ])('%s stay off the walls of the room inside, and so do the arms at them', (name, fittings) => {
    // The room is drawn with them and without its hull, and its walls are in
    // the hull's plane: what is as deep as that shows through.
    const b = barrelOf(6, 9);
    const walls = OUT.map((out, side) => ({ out, at: out.dot(onSide(b, side, 0, 0)) }));
    const view = new ModuleBuildView(hullSite({ halfX: 6, halfZ: 9 }, [], fittings));
    let near = Infinity;
    const p = new THREE.Vector3();
    const look = ({ geometry }: THREE.Mesh, place: THREE.Matrix4) => {
      const at = geometry.getAttribute('position');
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(place);
        near = Math.min(near, Math.max(...walls.map(({ out, at }) => out.dot(p) - at)));
      }
    };
    for (let done = 0.02; done < 4; done += 0.09) {
      view.update(0.1, done, MAX_ARMS, true);
      view.group.updateMatrixWorld(true);
      for (const arm of view.group.children) if (arm.type === 'Group' && arm.visible) arm.traverse((o) => { if (o instanceof THREE.Mesh) look(o, o.matrixWorld); });
    }
    expect(near, `arms at ${name}`).toBeGreaterThan(0.01);
    const m = new THREE.Matrix4();
    view.update(0.1, 4, 0, false);
    for (const child of view.group.children) {
      if (!(child instanceof THREE.InstancedMesh)) continue;
      for (let i = 0; i < child.count; i++) {
        child.getMatrixAt(i, m);
        look(child, m);
      }
    }
    expect(near, name).toBeGreaterThan(0.01);
    view.dispose();
  });

  it('are clear of a cupola, on what the module has of straight sides', () => {
    const { barrel } = hullSite({ halfX: 6, halfZ: 9 }, ['y+'], tanks);
    expect([barrel.from, barrel.to]).toEqual([-9, expect.closeTo(7, 0)]);
  });
});
