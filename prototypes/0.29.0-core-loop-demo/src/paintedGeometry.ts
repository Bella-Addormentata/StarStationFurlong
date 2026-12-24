/**
 * 🧱 Geometry out of painted quads: each one mapped onto a patch of the one
 * picture everything the construction robots build is painted with
 * (moduleBuildPaint.ts). moduleBuildView.ts makes a module's pieces of these,
 * hullTankShapes.ts a fuel tank's.
 *
 * Every geometry has its own corners for each triangle and the same three
 * attributes, so any of them go together into one (joined).
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { onPatch, type PatchName } from './moduleBuildPaint';

export type Vec = readonly [number, number, number];
export type Range = readonly [number, number];
export const WHOLE: Range = [0, 1];

/** Collects painted quads into one geometry. */
export class Quads {
  private readonly at: number[] = [];
  private readonly uv: number[] = [];

  /** Corners in turn from the bottom left, over the `u` by `v` part of the
   *  patch. */
  quad(a: Vec, b: Vec, c: Vec, d: Vec, patch: PatchName, u = WHOLE, v = WHOLE): this {
    const p = onPatch(patch, u[0], v[0]);
    const q = onPatch(patch, u[1], v[0]);
    const r = onPatch(patch, u[1], v[1]);
    const s = onPatch(patch, u[0], v[1]);
    this.at.push(...a, ...b, ...c, ...a, ...c, ...d);
    this.uv.push(...p, ...q, ...r, ...p, ...r, ...s);
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

/** A box's patches: its outer face (+y) and the inner one, the two long sides
 *  (±z) and the ends (±x). */
interface BoxPaint {
  out: PatchName;
  in: PatchName;
  side: PatchName;
  end: PatchName;
}

export const allOver = (patch: PatchName): BoxPaint => ({ out: patch, in: patch, side: patch, end: patch });

export function box(size: Vec, at: Vec, paint: BoxPaint): THREE.BufferGeometry {
  const p = (x: number, y: number, z: number): Vec => [at[0] + (x * size[0]) / 2, at[1] + (y * size[1]) / 2, at[2] + (z * size[2]) / 2];
  return new Quads()
    // The top of the outer face's picture is at −z (moduleBuildParts.ts lays
    // the hull's pieces that way up).
    .quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), paint.out)
    .quad(p(1, -1, 1), p(-1, -1, 1), p(-1, -1, -1), p(1, -1, -1), paint.in)
    .quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), paint.side)
    .quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), paint.side)
    .quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), paint.end)
    .quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), paint.end)
    .geometry();
}

/** A profile of (radius, height) points turned round the y axis; `patches`
 *  paint its stretches in turn, once to a segment. */
export function turned(profile: readonly Range[], patches: readonly PatchName[], segments: number): THREE.BufferGeometry {
  const q = new Quads();
  const at = (s: number, [r, h]: Range): Vec => {
    const a = (s / segments) * Math.PI * 2;
    return [Math.cos(a) * r, h, Math.sin(a) * r];
  };
  for (let s = 0; s < segments; s++) {
    for (let k = 0; k + 1 < profile.length; k++) {
      q.quad(at(s, profile[k]), at(s + 1, profile[k]), at(s + 1, profile[k + 1]), at(s, profile[k + 1]), patches[k % patches.length]);
    }
  }
  return q.geometry();
}

/** A skin round the x axis, smooth all over: `rings` of (x, radius) in turn.
 *  `patch` goes round it `times` over, starting `shift` segments on, and once
 *  from the first ring to the last, or with `back` the other way. */
export function skin(rings: readonly Range[], patch: PatchName, segments: number, times: number, shift = 0, back = false): THREE.BufferGeometry {
  const way = rings.map(([x, r], k) => (k === 0 ? 0 : Math.hypot(x - rings[k - 1][0], r - rings[k - 1][1])));
  const upTo = way.map((_, k) => way.slice(0, k + 1).reduce((sum, d) => sum + d, 0) / way.reduce((sum, d) => sum + d, 0));
  const angle = (s: number) => (s / segments) * Math.PI * 2;
  const at = (s: number, k: number): Vec => [rings[k][0], Math.cos(angle(s)) * rings[k][1], Math.sin(angle(s)) * rings[k][1]];
  const facing = (s: number, k: number): Vec => {
    const [[x0, r0], [x1, r1]] = [rings[Math.max(0, k - 1)], rings[Math.min(rings.length - 1, k + 1)]];
    const long = Math.hypot(x1 - x0, r1 - r0);
    return [(r0 - r1) / long, (Math.cos(angle(s)) * (x1 - x0)) / long, (Math.sin(angle(s)) * (x1 - x0)) / long];
  };
  const q = new Quads();
  const facings: number[] = [];
  const per = segments / times;
  for (let s = 0; s < segments; s++) {
    const u = ((s + shift) % per) / per;
    for (let k = 0; k + 1 < rings.length; k++) {
      const [v0, v1] = back ? [1 - upTo[k], 1 - upTo[k + 1]] : [upTo[k], upTo[k + 1]];
      q.quad(at(s, k), at(s + 1, k), at(s + 1, k + 1), at(s, k + 1), patch, [u, u + 1 / per], [v0, v1]);
      const [a, b, c, d] = [facing(s, k), facing(s + 1, k), facing(s + 1, k + 1), facing(s, k + 1)];
      facings.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
  }
  const g = q.geometry();
  g.setAttribute('normal', new THREE.Float32BufferAttribute(facings, 3));
  return g;
}

/** A square bar from `a` to `b`. */
export function bar(a: Vec, b: Vec, thick: number, patch: PatchName): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a);
  const along = new THREE.Vector3(...b).sub(from);
  const g = box([along.length(), thick, thick], [0, 0, 0], allOver(patch));
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), along.clone().normalize()));
  return placed(g, ...from.addScaledVector(along, 0.5).toArray());
}

/** A round bar along `curve`; its patch repeats about every two metres. */
export function tube(curve: THREE.Curve<THREE.Vector3>, radius: number, patch: PatchName, steps = 32, round = 8): THREE.BufferGeometry {
  const REPEAT = 8;
  const n = Math.max(1, Math.round(steps / REPEAT)) * REPEAT;
  const frames = curve.computeFrenetFrames(n, false);
  const points = curve.getSpacedPoints(n);
  const at = (i: number, k: number): Vec => {
    const a = (k / round) * Math.PI * 2;
    const p = points[i].clone()
      .addScaledVector(frames.normals[i], Math.cos(a) * radius)
      .addScaledVector(frames.binormals[i], Math.sin(a) * radius);
    return [p.x, p.y, p.z];
  };
  // The patch runs up one half of the bar and back down the other.
  const up = (k: number) => 1 - Math.abs(1 - (2 * k) / round);
  const q = new Quads();
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < round; k++) {
      q.quad(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1), patch, [(i % REPEAT) / REPEAT, ((i % REPEAT) + 1) / REPEAT], [up(k), up(k + 1)]);
    }
  }
  return q.geometry();
}

/** Straight stretches through `points` with rounded corners. */
export function bentPath(points: readonly THREE.Vector3[], bend: number): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>();
  let from = points[0].clone();
  for (let i = 1; i < points.length - 1; i++) {
    const corner = points[i];
    const back = from.clone().sub(corner);
    const on = points[i + 1].clone().sub(corner);
    const r = Math.min(bend, back.length() * 0.9, on.length() * 0.45);
    const a = corner.clone().addScaledVector(back.normalize(), r);
    const b = corner.clone().addScaledVector(on.normalize(), r);
    path.add(new THREE.LineCurve3(from, a));
    path.add(new THREE.QuadraticBezierCurve3(a, corner.clone(), b));
    from = b;
  }
  path.add(new THREE.LineCurve3(from, points[points.length - 1].clone()));
  return path;
}

/** Several geometries as one. */
export function joined(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) return parts[0];
  for (const p of parts) p.dispose();
  return g;
}

/** What there is of a geometry on the side of `plane` that this looks to. A
 *  solid is open where it is cut. */
export function cutOff(g: THREE.BufferGeometry, plane: THREE.Plane): THREE.BufferGeometry {
  const at = g.getAttribute('position');
  const off = Array.from({ length: at.count }, (_, i) => plane.distanceToPoint(new THREE.Vector3().fromBufferAttribute(at, i)));
  // Each corner that is left: how far on the way from one of the old to the next.
  const corners: Array<readonly [from: number, to: number, way: number]> = [];
  for (let i = 0; i < at.count; i += 3) {
    const left = [0, 1, 2].flatMap((k): typeof corners => {
      const [a, b] = [i + k, i + ((k + 1) % 3)];
      const crosses = (off[a] > 0) !== (off[b] > 0);
      return [...(off[a] > 0 ? [[a, a, 0] as const] : []), ...(crosses ? [[a, b, off[a] / (off[a] - off[b])] as const] : [])];
    });
    for (let k = 1; k + 1 < left.length; k++) corners.push(left[0], left[k], left[k + 1]);
  }
  const cut = new THREE.BufferGeometry();
  for (const [name, was] of Object.entries(g.attributes)) {
    const parts = Array.from({ length: was.itemSize }, (_, n) => n);
    cut.setAttribute(name, new THREE.Float32BufferAttribute(
      corners.flatMap(([a, b, way]) => parts.map((n) => THREE.MathUtils.lerp(was.getComponent(a, n), was.getComponent(b, n), way))), was.itemSize,
    ));
  }
  g.dispose();
  return cut;
}

export function placed(g: THREE.BufferGeometry, x: number, y: number, z: number, turn?: (g: THREE.BufferGeometry) => void): THREE.BufferGeometry {
  turn?.(g);
  return g.translate(x, y, z);
}

/** Give a plain geometry one patch all over. */
export function paintFlat(g: THREE.BufferGeometry, patch: PatchName): THREE.BufferGeometry {
  const [u, v] = onPatch(patch, 0.5, 0.5);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return g;
}
