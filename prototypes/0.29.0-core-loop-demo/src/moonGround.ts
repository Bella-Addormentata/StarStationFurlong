/**
 * 🌙 The ground of the moon around a ship that has landed there: grey dust,
 * craters and boulders out to a near horizon, the legs the ship stands on, and
 * the planet in the sky.
 *
 * The whole ball is there, fine around the ship and coarser the farther off, so
 * that a ship on its way down sees a small moon grow until it is the ground
 * (digField.ts sizes it). It is the same ground every time: only the rocks with
 * ore in them are new each day.
 *
 * In the ship's own frame: the middle of its floor at 0, the ground a little
 * below its belly. Pure Three.js: no doc, DOM or renderer here.
 */

import * as THREE from 'three';
import type { OctagonProfile } from './hullSection';
import { SUN, sunlit, sunlitMaterial } from './moonLight';
import type { V3 } from './oreRocks';
import type { PlanetRecord } from './stations';

/** A small moon: its horizon is a hundred metres and a bit from a window. */
const RADIUS_M = 1500;
/** How far apart its corners are around the ship, m, and how much more with
 *  every metre farther off than the rocks. */
const NEAR_STEP_M = 1.4;
const NEAR_M = 40;
const FAR_STEP = 0.066;
/** How far the ship's belly is over the ground, m. */
const CLEARANCE_M = 1.7;
/** No shadow falls farther from the ship than this many times its pad. */
const SHADOWS = 10;

const DUST = new THREE.Color(0xbdb8ae);
const PALE = new THREE.Color(0xe6e1d6);
const DARK = new THREE.Color(0x84807b);

const smooth = (from: number, to: number, x: number): number => THREE.MathUtils.smoothstep(x, from, to);

/** The same stream of numbers under 1 for the same seed. */
function stream(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0;
    const t = Math.imul(s ^ (s >>> 12), 0x9e3779b1) >>> 0;
    return ((t ^ (t >>> 16)) >>> 0) / 0x1_0000_0000;
  };
}

/** Something round that stands on the ground, in the sun's way. */
export interface Round {
  at: V3;
  radius: number;
}

export interface MoonGround {
  /** The ground with the boulders on it. */
  readonly group: THREE.Group;
  /** The legs, as they hang from the ship. */
  readonly legs: THREE.Group;
  /** How low the ground is under the ship, m. */
  readonly depth: number;
  /** The highest the ground comes round the edge of something that wide which
   *  stands at a place near the ship, m. */
  highest(x: number, z: number, radius: number): number;
  /** Have the shadows of the ship and of these fall on it. */
  shade(rounds: readonly Round[]): void;
  /** Let the legs down: 0 folded away, 1 on the ground. */
  unfold(share: number): void;
  dispose(): void;
}

/** The ground for a ship of this size whose hull goes down to `lowest`. */
export function buildMoonGround(profile: OctagonProfile, lowest: number): MoonGround {
  const depth = CLEARANCE_M - lowest;
  const pad = Math.hypot(profile.narrowHalf, profile.longHalf) + 2.5;
  const relief = reliefAround(pad);
  const heightAt = (x: number, z: number): number => (
    relief(x, z).height - depth - (RADIUS_M - Math.sqrt(Math.max(0, RADIUS_M ** 2 - x * x - z * z)))
  );
  const facets = new Facets();
  addBall(facets, depth, relief);
  addBoulders(facets, pad, heightAt);
  const { mesh, shade } = facets.build();
  const group = new THREE.Group().add(mesh);
  group.name = 'moonGround';
  const legs = buildLegs(profile, depth);
  const ship = shipInTheWay(profile);
  return {
    group,
    legs,
    depth,
    highest(x, z, radius) {
      const round = Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4);
      return Math.max(...round.map((turn) => heightAt(x + radius * Math.cos(turn), z + radius * Math.sin(turn))));
    },
    shade(rounds) {
      const inTheWay = [ship, ...rounds.map(roundInTheWay)];
      shade((p) => inTheWay.some((hides) => hides(p)), SHADOWS * pad);
    },
    unfold(share) {
      legs.visible = share > 0;
      legs.scale.y = Math.max(1e-3, share);
    },
    dispose() {
      for (const part of [group, legs]) {
        part.removeFromParent();
        part.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        });
      }
    },
  };
}

// ── The lie of the land ──────────────────────────────────────────────────────

/** Long low swells, 1 at most. */
function swell(x: number, z: number, wide: number): number {
  const [a, b] = [x / wide, z / wide];
  return (Math.sin(a * 1.3 + 0.7 * Math.sin(b * 0.9 + 1.1)) + Math.sin(b * 1.7 + 0.8 * Math.sin(a * 1.1 + 2.3)) + Math.sin((a + b) * 0.8 + 4)) / 3;
}

/** How a place stands over the smooth ball, m, and whether it is in a crater, or
 *  on the rim of one, 0 to 1. */
type Relief = (x: number, z: number) => { height: number; floor: number; rim: number };

/** The land around a ship's pad, by how far it is along the ground from the
 *  middle of the ship: flat under it, with craters near and far. */
function reliefAround(pad: number): Relief {
  const next = stream(20_812);
  const craters = Array.from({ length: 170 }, () => {
    const r = 2.6 * 1.045 ** (next() * 100) * (0.8 + 0.4 * next());
    const away = pad + 1.4 * r + next() ** 1.6 * r * 34;
    const bearing = next() * 2 * Math.PI;
    return { x: away * Math.cos(bearing), z: away * Math.sin(bearing), r, deep: r * (0.13 + 0.1 * next()) };
  });
  return (x, z) => {
    const away = Math.hypot(x, z);
    const out = smooth(pad * 0.7, pad + 14, away);
    let height = out * (0.35 * swell(x, z, 7) + 0.012 * Math.min(away, 900) * swell(x + 40, z - 90, 26 + away * 0.16));
    let floor = 0;
    let rim = 0;
    for (const c of craters) {
      const dx = x - c.x;
      const dz = z - c.z;
      if (dx * dx + dz * dz > 4 * c.r * c.r) continue;
      const u = Math.hypot(dx, dz) / c.r;
      const bowl = Math.max(0, 1 - u * u);
      const lip = Math.exp(-(((u - 1.02) / 0.2) ** 2));
      height += c.deep * (0.34 * lip - bowl);
      floor = Math.max(floor, bowl);
      rim = Math.max(rim, lip);
    }
    return { height, floor, rim };
  };
}

// ── What it is drawn of ──────────────────────────────────────────────────────

/** Triangles of one colour each, in the moon's light. */
class Facets {
  private readonly corners: number[] = [];
  private readonly tints: number[] = [];
  private readonly tint = new THREE.Color();

  /** `pale` from 0, the darkest dust, to 1. Its corners are in order for one
   *  who looks at it from outside. */
  add(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, pale: number): void {
    this.corners.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    if (pale < 0.5) this.tint.lerpColors(DARK, DUST, Math.max(0, pale) * 2);
    else this.tint.lerpColors(DUST, PALE, Math.min(1, pale) * 2 - 1);
    this.tints.push(this.tint.r, this.tint.g, this.tint.b);
  }

  /** `shade` lights them anew, all but what `hidden` keeps the sun off, up to
   *  `reach` from the middle. */
  build(): { mesh: THREE.Mesh; shade(hidden: (p: THREE.Vector3) => boolean, reach: number): void } {
    const { tints } = this;
    const geometry = new THREE.BufferGeometry();
    const position = new THREE.Float32BufferAttribute(this.corners, 3);
    const color = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    geometry.setAttribute('position', position);
    geometry.setAttribute('color', color);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, sunlitMaterial());
    mesh.name = 'moonDust';
    const normal = new THREE.Vector3();
    const tint = new THREE.Color();
    const points = Array.from({ length: 4 }, () => new THREE.Vector3());
    return {
      mesh,
      shade(hidden, reach) {
        for (let i = 0; i < position.count; i += 3) {
          normal.fromBufferAttribute(geometry.attributes.normal as THREE.BufferAttribute, i);
          for (const k of [0, 1, 2]) points[k].fromBufferAttribute(position, i + k);
          let shadow = 0;
          if (Math.hypot(points[0].x, points[0].z) < reach && points[0].y > -reach) {
            points[3].copy(points[0]).add(points[1]).add(points[2]).divideScalar(3);
            for (const p of points) if (hidden(p)) shadow += 0.25;
          }
          sunlit(tint.fromArray(tints, i), normal, shadow);
          for (const k of [0, 1, 2]) tint.toArray(color.array, (i + k) * 3);
        }
        color.needsUpdate = true;
      },
    };
  }
}

/** The ball: rings of corners round the point under the ship, each ring joined
 *  to the next. */
function addBall(facets: Facets, depth: number, relief: Relief): void {
  const next = stream(77);
  const far = Math.PI * RADIUS_M;
  const corner = (away: number, turn: number): Corner => {
    const [x, z] = [away * Math.cos(turn), away * Math.sin(turn)];
    const { height, floor, rim } = relief(x, z);
    const [angle, r] = [away / RADIUS_M, RADIUS_M + height];
    const at = new THREE.Vector3(Math.sin(angle) * Math.cos(turn) * r, Math.cos(angle) * r - RADIUS_M - depth, Math.sin(angle) * Math.sin(turn) * r);
    const patch = swell(at.x + 300, at.z - 200, 210) * smooth(20, 260, away);
    return { at, turn, pale: 0.5 + 0.22 * rim - 0.16 * floor + 0.3 * patch + 0.1 * swell(x, z, 11) };
  };
  let ring = [corner(0, 0)];
  const grow = (outer: Corner[]): void => {
    joinRings(ring, outer, (a, b, c) => facets.add(a.at, b.at, c.at, (a.pale + b.pale + c.pale) / 3 + (next() - 0.5) * 0.12));
    ring = outer;
  };
  for (let away = NEAR_STEP_M; ;) {
    const step = NEAR_STEP_M + Math.max(0, away - NEAR_M) * FAR_STEP;
    if (away + step > far) break;
    const n = Math.max(6, Math.round((2 * Math.PI * RADIUS_M * Math.sin(away / RADIUS_M)) / step));
    const first = next();
    const out = away;
    grow(Array.from({ length: n }, (_, i) => corner(
      out + (next() - 0.5) * 0.5 * step, ((first + i + (next() - 0.5) * 0.5) / n) * 2 * Math.PI,
    )));
    away += step;
  }
  grow([corner(far, 0)]);
}

interface Corner {
  at: THREE.Vector3;
  /** Its bearing from the middle, radians. */
  turn: number;
  pale: number;
}

/** Facets between two rings of corners, whatever the number of each, all of
 *  them facing out. A ring of one is the middle, or the far side. */
function joinRings(inner: readonly Corner[], outer: readonly Corner[], facet: (a: Corner, b: Corner, c: Corner) => void): void {
  const turnOf = (ring: readonly Corner[], i: number): number => ring[i % ring.length].turn + Math.floor(i / ring.length) * 2 * Math.PI;
  // From the corner of the outer ring that is nearest to the inner one's first.
  const off = (c: Corner): number => Math.abs(Math.atan2(Math.sin(c.turn - inner[0].turn), Math.cos(c.turn - inner[0].turn)));
  const from = outer.reduce((best, c, i) => (off(c) < off(outer[best]) ? i : best), 0);
  const lap = Math.round((inner[0].turn - outer[from].turn) / (2 * Math.PI)) * 2 * Math.PI;
  const steps = inner.length === 1 ? 0 : inner.length;
  const others = outer.length === 1 ? 0 : outer.length;
  for (let i = 0, j = 0; i < steps || j < others;) {
    const ahead = i < steps ? turnOf(inner, i + 1) : Infinity;
    const beside = j < others ? turnOf(outer, from + j + 1) + lap : Infinity;
    const [a, b] = [inner[i % inner.length], outer[(from + j) % outer.length]];
    if (ahead <= beside) facet(a, inner[++i % inner.length], b);
    else facet(a, outer[(from + ++j) % outer.length], b);
  }
}

/** Boulders strewn over the ground, half sunk in it. */
function addBoulders(facets: Facets, pad: number, heightAt: (x: number, z: number) => number): void {
  const next = stream(4_099);
  const lump = new THREE.IcosahedronGeometry(1, 0).attributes.position as THREE.BufferAttribute;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < 260; i++) {
    const away = pad + 0.5 + 95 * next() ** 1.5;
    const bearing = next() * 2 * Math.PI;
    const size = 0.14 + 0.8 * next() ** 3 * (1 + away / 60);
    const [x, z] = [away * Math.cos(bearing), away * Math.sin(bearing)];
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(x, heightAt(x, z) + size * 0.15, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(next() * 6, next() * 6, next() * 6)),
      new THREE.Vector3(size, size * (0.6 + 0.4 * next()), size * (0.7 + 0.5 * next())),
    );
    const pale = 0.1 + 0.6 * next();
    for (let k = 0; k < lump.count; k += 3) {
      for (const [j, p] of [a, b, c].entries()) p.fromBufferAttribute(lump, k + j).applyMatrix4(matrix);
      facets.add(a, b, c, pale + 0.1 * next());
    }
  }
}

// ── In the sun's way ─────────────────────────────────────────────────────────

/** Is the sun behind it from there? */
type InTheWay = (p: THREE.Vector3) => boolean;

function roundInTheWay({ at, radius }: Round): InTheWay {
  const to = new THREE.Vector3();
  return (p) => {
    to.set(at.x, at.y, at.z).sub(p);
    const along = to.dot(SUN);
    return along > 0 && to.lengthSq() - along * along < radius * radius;
  };
}

/** The ship's hull: the space between its eight sides and two ends. */
function shipInTheWay({ narrowAxis, longHalf, outline }: OctagonProfile): InTheWay {
  const along = narrowAxis === 'x' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const across = narrowAxis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  const sides = [-1, 1].map((end) => ({ out: along.clone().multiplyScalar(end), far: longHalf }));
  const middle = outline.reduce((sum, { y }) => sum + y / outline.length, 0);
  for (const [i, from] of outline.entries()) {
    const to = outline[(i + 1) % outline.length];
    const out = across.clone().multiplyScalar(to.y - from.y).add(new THREE.Vector3(0, from.a - to.a, 0)).normalize();
    const far = out.dot(across) * from.a + out.y * from.y;
    // Whichever way round the outline goes.
    if (far - out.y * middle < 0) sides.push({ out: out.negate(), far: -far });
    else sides.push({ out, far });
  }
  return (p) => {
    let [from, to] = [0, Infinity];
    for (const { out, far } of sides) {
      const speed = out.dot(SUN);
      const left = far - out.dot(p);
      if (Math.abs(speed) < 1e-9) {
        if (left < 0) return false;
      } else if (speed > 0) to = Math.min(to, left / speed);
      else from = Math.max(from, left / speed);
    }
    return from < to;
  };
}

// ── The ship's legs, and the planet ──────────────────────────────────────────

/** Four legs with a foot each, splayed out from the ship's lower corners, as
 *  they hang from the height of its floor. */
function buildLegs({ narrowAxis, narrowHalf, longHalf, basementHalf, basementDepth }: OctagonProfile, depth: number): THREE.Group {
  const legs = new THREE.Group();
  legs.name = 'landingLegs';
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.45, metalness: 0.55, flatShading: true, fog: false });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd4a84b, roughness: 0.5, metalness: 0.4, flatShading: true, fog: false });
  const strut = (from: THREE.Vector3, to: THREE.Vector3, thick: number, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(thick, thick * 1.15, from.distanceTo(to), 7), material);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
    return mesh;
  };
  // Along the barrel and across it, from the middle of the ship.
  const place = (along: number, across: number, y: number): THREE.Vector3 => (narrowAxis === 'x'
    ? new THREE.Vector3(across, y, along) : new THREE.Vector3(along, y, across));
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) {
      const along = end * (longHalf - 1.4);
      // Up the slope of the hull, from its belly to its floor.
      const on = (share: number, back = 0): THREE.Vector3 => (
        place(along - end * back, side * (basementHalf + (narrowHalf - basementHalf) * share), -basementDepth * (1 - share))
      );
      const foot = place(along + end * 0.5, side * (narrowHalf + 0.1), -depth + 0.12);
      const knee = on(0.62).lerp(foot, 0.62);
      const shoe = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.72, 0.24, 10), steel);
      shoe.position.copy(foot);
      legs.add(strut(on(0.62), foot, 0.15, steel), strut(on(0.12), knee, 0.09, brass), strut(on(0.45, 1.5), knee, 0.08, brass), shoe);
    }
  }
  return legs;
}

/** The planet as it stands in the moon's sky, past the horizon and nearer than
 *  the stars (renderer.ts), most of it in the sun. */
export function buildPlanetInSky({ color, atmosphere }: PlanetRecord): THREE.Group {
  const planet = new THREE.Group();
  planet.name = 'planetInSky';
  const R = 23;
  const geometry = new THREE.IcosahedronGeometry(R, 24);
  const at = geometry.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(at.count * 3);
  const sea = new THREE.Color(color).multiplyScalar(1.5);
  const land = new THREE.Color(color).lerp(new THREE.Color(0x8aa060), 0.7);
  const cloud = new THREE.Color(0xf4f8ff);
  const shade = new THREE.Color();
  const out = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    const { x, y, z } = out.fromBufferAttribute(at, i).divideScalar(R);
    shade.copy(sea).lerp(land, smooth(0.12, 0.3, swell(x + 2, z + y * 1.6, 0.34)));
    shade.lerp(cloud, 0.85 * smooth(0.22, 0.62, swell(x + 0.8 * Math.sin(y * 4), y * 3.4 + z, 0.3)));
    shade.multiplyScalar(0.03 + 1.1 * smooth(-0.12, 0.75, out.dot(SUN))).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  planet.add(
    new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })),
    new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.05, 40, 28),
      new THREE.MeshBasicMaterial({ color: atmosphere, transparent: true, opacity: 0.22, side: THREE.BackSide, depthWrite: false, fog: false }),
    ),
  );
  planet.position.set(-0.55, 0.4, -0.73).multiplyScalar(265);
  return planet;
}
