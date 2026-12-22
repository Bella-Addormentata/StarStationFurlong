/**
 * ↔️ This module getting longer or shorter, as its robots work: the end cap
 * cut loose and swung out, with what hangs on it; the rings going up in
 * between, or coming out; and the cap brought back and welded on
 * (moduleBuildParts.ts ringPieces has the pieces, moduleBuild.ts the steps).
 *
 * Drawn in the room's own frame, by World. The rest of the hull is the
 * station view's (exteriorView.ts). From inside the room, what the module is
 * to lose is still the room, so there only a line on the floor shows where
 * its new end will be.
 */

import * as THREE from 'three';
import { moduleHalves } from './doorMatch';
import { TILE_SIZE } from './floorPlanDoc';
import { boxCorners, type XZPoint } from './isoSurroundings';
import type { LengthBuild } from './moduleBuild';
import { SEAM_WORK, ringPieces } from './moduleBuildParts';
import { ModuleBuildView, barrelIn, smooth, type Site } from './moduleBuildView';
import { turnedDoor } from './moduleHullParts';
import { atItsLongest } from './moduleLengthDoc';
import { lengthOf } from './moduleSize';
import { buildPlatedHull, type PlatedModule } from './platedHull';

type Job = Pick<LengthBuild, 'dims' | 'end' | 'to'>;

/** How far off the hull the end cap is held while it is off. */
export const CAP_CLEAR = 2.5;

/** The steps of a change of length (moduleBuild.ts STEP_WORDS). */
export const LENGTH_STEPS = 6;

/** How many metres longer the module gets; less than none for shorter. */
export const metresLonger = ({ dims, to }: Pick<Job, 'dims' | 'to'>): number => (lengthOf(to) - lengthOf(dims)) * TILE_SIZE;

/**
 * How far out from the old end the cap is, `steps` steps into making a module
 * `metres` longer: it is cut loose, swings out past where the rings go, and
 * comes back to their end to be welded on.
 */
export function capOut(steps: number, metres: number): number {
  const far = metres + CAP_CLEAR;
  if (steps < 1) return far * smooth(Math.max(0, (steps - SEAM_WORK) / (1 - SEAM_WORK)));
  return far - CAP_CLEAR * smooth(THREE.MathUtils.clamp((steps - 5) / (1 - SEAM_WORK), 0, 1));
}

/** The rings that go in or come out, on the module at its longest. */
export function lengthSite(job: Job, { cupolas, doors }: Pick<PlatedModule, 'cupolas' | 'doors'>): Site {
  const { barrel, turned } = barrelIn(moduleHalves(atItsLongest(job).dims), cupolas);
  const metres = Math.abs(metresLonger(job));
  const sign = job.end[1] === '+' ? 1 : -1;
  const part = sign > 0 ? { ...barrel, from: barrel.to - metres } : { ...barrel, to: barrel.from + metres };
  return { turned, barrel: part, parts: ringPieces(part, sign, turned ? doors.map(turnedDoor) : doors) };
}

export class LengthView {
  readonly group = new THREE.Group();
  /** Where the new end will be, across the floor; none for a longer module. */
  readonly mark: THREE.Mesh | null;
  /** The floor plan of what it takes up outside the module. */
  readonly footprint: XZPoint[];
  private readonly rings: ModuleBuildView;
  /** The end cap, with everything on it. */
  private readonly cap = new THREE.Group();
  private readonly hull: ReturnType<typeof buildPlatedHull>;
  private readonly more: number;

  /** `hull`: the module as it is, before any of this. `hung`: what goes with
   *  its end cap, each piece at its place in the room. */
  constructor(private readonly job: Job, hull: PlatedModule, hung: readonly THREE.Object3D[]) {
    this.more = metresLonger(job);
    this.rings = new ModuleBuildView(lengthSite(job, hull));
    this.rings.place(atItsLongest(job));
    this.hull = buildPlatedHull({ ...hull, windows: undefined, off: { end: job.end, cap: true } });
    this.cap.add(this.hull.group, ...hung);
    this.cap.traverse((o) => { o.raycast = () => {}; });
    this.group.name = 'moduleLength';
    this.group.add(this.rings.group, this.cap);
    this.mark = this.more > 0 ? null : floorMark(job);
    const { halfX, halfZ } = moduleHalves(job.dims);
    const lying = job.end[0] === 'x';
    const [wide, from] = lying ? [halfZ, halfX] : [halfX, halfZ];
    const to = from + Math.max(0, this.more) + CAP_CLEAR;
    const [near, far] = job.end[1] === '+' ? [from, to] : [-to, -from];
    this.footprint = lying ? boxCorners(near, far, -wide, wide) : boxCorners(-wide, wide, near, far);
  }

  /** `steps` of the job done, seen from inside the room or from outside the
   *  module; the rest as in ModuleBuildView.update. */
  update(dt: number, steps: number, robots: number, working: boolean, inside: boolean): void {
    const longer = this.more > 0;
    this.rings.update(dt, longer ? steps : LENGTH_STEPS - steps, robots, working);
    const out = capOut(this.rings.steps, Math.abs(this.more)) + Math.min(0, this.more);
    const { end } = this.job;
    this.cap.position[end[0] === 'x' ? 'x' : 'z'] = end[1] === '+' ? out : -out;
    this.rings.group.visible = longer || !inside;
    this.cap.visible = !inside || out >= 0;
  }

  dispose(): void {
    this.rings.dispose();
    this.hull.dispose();
    this.cap.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh;
      if (geometry && !geometry.userData.sharedCache) geometry.dispose();
      for (const m of material ? [material].flat() : []) m.dispose();
    });
    this.group.removeFromParent();
    this.mark?.removeFromParent();
    this.mark?.geometry.dispose();
    (this.mark?.material as THREE.Material | undefined)?.dispose();
  }
}

/** Slanted stripes across the floor where a shorter module will end. */
function floorMark(job: Job): THREE.Mesh {
  const { halfX, halfZ } = moduleHalves(job.dims);
  const lying = job.end[0] === 'x';
  const [wide, long] = lying ? [halfZ, halfX] : [halfX, halfZ];
  const [DEEP, STRIPE] = [0.3, 0.3];
  const at: number[] = [];
  const color: number[] = [];
  const paint = [new THREE.Color(0xffb300), new THREE.Color(0x15181c)];
  const across = (x: number) => THREE.MathUtils.clamp(x, -wide, wide);
  for (let i = -1; i < (2 * wide) / STRIPE; i++) {
    const x = -wide + i * STRIPE;
    const [a, b, c, d] = [[across(x), 0], [across(x + STRIPE), 0], [across(x + 2 * STRIPE), DEEP], [across(x + STRIPE), DEEP]];
    for (const [px, pz] of [a, d, c, a, c, b]) {
      at.push(px, 0, pz - DEEP / 2);
      color.push(...paint[i & 1].toArray());
    }
  }
  const stripes = new THREE.BufferGeometry();
  stripes.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  stripes.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  const mesh = new THREE.Mesh(stripes, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  mesh.name = 'lengthMark';
  mesh.raycast = () => {};
  const end = (job.end[1] === '+' ? 1 : -1) * (long + metresLonger(job));
  mesh.position.set(lying ? end : 0, 0.03, lying ? 0 : end);
  if (lying) mesh.rotation.y = Math.PI / 2;
  return mesh;
}
