/**
 * 🪨 The rocks with ore in them, drawn (oreRocks.ts says what they are).
 *
 * One rock is three things in one group: its body, faceted and stained where a
 * seam runs through it; the seams, a glowing strip each; and the crystals that
 * stand along them, which is what the cutter goes for. The group turns with
 * the rock, so a direction in it is a direction in oreRocks.ts.
 *
 * Built from the same numbers in every game, and changed only by what was dug
 * and what is being heated. Pure Three.js: no doc, DOM or renderer here.
 */

import * as THREE from 'three';
import { sunlit, sunlitMaterial, withOwnGlow } from './moonLight';
import { DUG, noOre, oreInfo } from './ore';
import type { DugKind } from './ore';
import { CRYSTALS, STRETCH_POINTS, courseAt, crystalsOf, dot, surfaceAt, tumbleAt } from './oreRocks';
import type { OreSeam, OreRock, V3 } from './oreRocks';

/** How finely a rock's body is cut: small enough that a strip laid over it
 *  never sinks in by more than its own height. */
const DETAIL = 13;
/** The strip along a seam: half its width and its height off the rock, m. */
const STRIP_HALF_M = 0.17;
const STRIP_LIFT_M = 0.05;
/** Rock this near a seam is stained by it, m. */
const STAIN_M = 0.8;
/** How far a facet's corner may be out of place: out of the smooth surface,
 *  m, and along it, in facets. */
const ROUGH_M = 0.12;
const ASKEW = 0.34;

/** How each ore looks: the rock that is mostly of it, its crystals while they
 *  are cold, and what those are like. */
interface OreLook {
  rock: THREE.Color;
  cold: THREE.Color;
  glow: number;
  roughness: number;
  metalness: number;
}
const LOOKS: Record<DugKind, OreLook> = {
  // Brown rock with rusty chunks in it.
  iron: { rock: new THREE.Color(0x7d6455), cold: new THREE.Color(0xa8481c), glow: 0.3, roughness: 0.45, metalness: 0.35 },
  // Blue-grey, with clear spikes.
  silica: { rock: new THREE.Color(0x6f7c8c), cold: new THREE.Color(0x8fd4f0), glow: 0.38, roughness: 0.18, metalness: 0.05 },
  // Mossy, with green cubes.
  copper: { rock: new THREE.Color(0x5c7564), cold: new THREE.Color(0x1f9a64), glow: 0.34, roughness: 0.3, metalness: 0.3 },
  // Pale as chalk, with violet tablets.
  anorthite: { rock: new THREE.Color(0xaea9a0), cold: new THREE.Color(0x8f6be0), glow: 0.36, roughness: 0.22, metalness: 0.05 },
  // As dark as a comet, with clear blocks.
  ice: { rock: new THREE.Color(0x46566a), cold: new THREE.Color(0xd6f1ff), glow: 0.42, roughness: 0.08, metalness: 0 },
  // …and blocks as dull as chalk, which smoke.
  dryice: { rock: new THREE.Color(0x565068), cold: new THREE.Color(0xe4ddf8), glow: 0.34, roughness: 0.95, metalness: 0 },
  // 🌟 The rare ones: grey with a crimson bloom, white as quartz with nuggets in it, and nearly black with stones that shine by themselves.
  cobalt: { rock: new THREE.Color(0x6a6470), cold: new THREE.Color(0xd02a6c), glow: 0.4, roughness: 0.4, metalness: 0.1 },
  gold: { rock: new THREE.Color(0x968f85), cold: new THREE.Color(0xf0b429), glow: 0.32, roughness: 0.2, metalness: 0.75 },
  willemite: { rock: new THREE.Color(0x3f4240), cold: new THREE.Color(0x35e05a), glow: 1.5, roughness: 0.3, metalness: 0 },
};
const CHARRED = new THREE.Color(0x120d0b);
/** A crystal's colour as it heats: its own, then orange, yellow and white. */
const HOT: readonly THREE.Color[] = [new THREE.Color(3.2, 0.85, 0.15), new THREE.Color(4.2, 2.4, 0.6), new THREE.Color(5, 4.6, 3.8)];

/** 0 to 1 from three whole numbers, for a look that never has to match. */
function speck(a: number, b: number, c: number): number {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

const vec = (v: V3): THREE.Vector3 => new THREE.Vector3(v.x, v.y, v.z);

/** The nearest a direction comes to any seam, as the cosine of the angle, and
 *  the ore there. */
function nearestSeam(rock: OreRock, dir: V3): { cos: number; ore: DugKind } {
  let cos = -1;
  let ore: DugKind = rock.seams[0].ore;
  for (const seam of rock.seams) {
    for (const p of seam.course) {
      const c = dot(p, dir);
      if (c > cos) {
        cos = c;
        ore = seam.ore;
      }
    }
  }
  return { cos, ore };
}

/** What a rock is mostly made of. */
export function mainOre(rock: Pick<OreRock, 'seams'>): DugKind {
  const units = noOre();
  for (const s of rock.seams) units[s.ore] += s.units;
  return DUG.map(({ kind }) => kind).reduce((most, kind) => (units[kind] > units[most] ? kind : most));
}

function buildBody(rock: OreRock): THREE.Mesh {
  const geometry = new THREE.IcosahedronGeometry(1, DETAIL);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const color = new Float32Array(pos.count * 3);
  const base = LOOKS[mainOre(rock)].rock;
  const stainAt = Math.cos(STAIN_M / rock.radius);
  // Every corner is shared by several facets: worked out once.
  const corners = new Map<string, { at: THREE.Vector3; tint: THREE.Color }>();
  const facet = 1.1 / (DETAIL + 1);
  const corner = (x: number, y: number, z: number): { at: THREE.Vector3; tint: THREE.Color } => {
    const [a, b, c] = [Math.round(x * 5000), Math.round(y * 5000), Math.round(z * 5000)];
    const key = `${a},${b},${c}`;
    const known = corners.get(key);
    if (known) return known;
    const aside = (n: number): number => (speck(a + n, b, c) - 0.5) * 2 * ASKEW * facet;
    const dir = new THREE.Vector3(x + aside(1), y + aside(2), z + aside(3)).normalize();
    const smooth = surfaceAt(rock, dir);
    const { cos, ore } = nearestSeam(rock, dir);
    const stain = Math.min(1, Math.max(0, (cos - stainAt) / (1 - stainAt)));
    const r = smooth + (speck(a, b, c) - 0.5) * 2 * ROUGH_M * (1 - stain);
    // Lighter on what stands out, darker in the craters, dust in patches.
    const height = Math.min(1, Math.max(-1, (smooth / rock.radius - 1) * 3.2));
    const dust = 0.5 + 0.5 * Math.sin(dir.x * 5.1 + rock.phase) * Math.sin(dir.y * 4.3 - rock.phase) * Math.sin(dir.z * 4.7 + 1);
    const tint = base.clone().multiplyScalar(0.72 + 0.3 * height + 0.35 * dust);
    if (stain > 0) tint.lerp(new THREE.Color(oreInfo(ore).color).multiplyScalar(0.22), stain * 0.75);
    const made = { at: dir.multiplyScalar(r), tint };
    corners.set(key, made);
    return made;
  };
  // One that lies still has the sun on the same side of it all day.
  const still = rock.turnS === Infinity;
  const turn = new THREE.Quaternion().setFromAxisAngle(vec(rock.axis), rock.phase);
  const facing = new THREE.Triangle();
  for (let i = 0; i < pos.count; i += 3) {
    // One shade a facet: the mean of its corners, and a little of its own.
    const shade = new THREE.Color(0, 0, 0);
    for (let k = i; k < i + 3; k++) {
      const { at, tint } = corner(pos.getX(k), pos.getY(k), pos.getZ(k));
      pos.setXYZ(k, at.x, at.y, at.z);
      shade.add(tint);
    }
    shade.multiplyScalar((0.9 + 0.2 * speck(i, rock.index, 3)) / 3);
    if (still) sunlit(shade, facing.setFromAttributeAndIndices(pos, i, i + 1, i + 2).getNormal(new THREE.Vector3()).applyQuaternion(turn));
    for (let k = i; k < i + 3; k++) shade.toArray(color, k * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(
    geometry,
    still ? sunlitMaterial() : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.05, flatShading: true, fog: false }),
  );
  mesh.name = 'oreRockBody';
  return mesh;
}

/** One seam's strip: two corners to each course point, laid on the rock. */
function buildStrip(rock: OreRock, seam: OreSeam): { mesh: THREE.Mesh; paint(gone: number): void } {
  const steps = seam.units * STRETCH_POINTS * 2;
  const position = new Float32Array((steps + 1) * 2 * 3);
  const color = new Float32Array((steps + 1) * 2 * 3);
  const index: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const along = (k / steps) * seam.units;
    const at = vec(courseAt(seam, along));
    const ahead = vec(courseAt(seam, along + 0.05)).sub(vec(courseAt(seam, along - 0.05)));
    const side = new THREE.Vector3().crossVectors(at, ahead).normalize();
    // Narrow at both ends, uneven between.
    const taper = Math.min(1, 0.25 + Math.min(k, steps - k) / 6);
    for (const [j, sign] of [-1, 1].entries()) {
      const half = STRIP_HALF_M * taper * (0.65 + 0.7 * speck(k, sign, rock.index * 7 + seam.units));
      const dir = at.clone().addScaledVector(side, (sign * half) / rock.radius).normalize();
      dir.multiplyScalar(surfaceAt(rock, dir) + STRIP_LIFT_M).toArray(position, (k * 2 + j) * 3);
    }
    if (k < steps) index.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  const colors = new THREE.BufferAttribute(color, 3);
  geometry.setAttribute('color', colors);
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    }),
  );
  mesh.name = 'oreSeam';
  const live = new THREE.Color(oreInfo(seam.ore).color);
  const paint = (gone: number): void => {
    const shade = new THREE.Color();
    for (let k = 0; k <= steps; k++) {
      const along = (k / steps) * seam.units;
      const left = along > gone || (along === gone && gone < seam.units);
      shade.copy(left ? live : CHARRED);
      if (left) shade.multiplyScalar(0.55 + 0.5 * speck(k, seam.units, rock.index));
      shade.toArray(color, k * 6);
      shade.toArray(color, k * 6 + 3);
    }
    colors.needsUpdate = true;
  };
  paint(0);
  return { mesh, paint };
}

/** Three stones to a crystal: a large one and two beside it. */
const STONES = 3;

/** How a crystal's stones are shaped: chunks of iron ore, cubes of copper ore,
 *  tablets of anorthite on their edges, blocks of ice, bricks of CO₂ ice, spikes of silica; needles of
 *  cobalt ore, nuggets of gold, six-sided posts of willemite. */
function stoneGeometry(ore: DugKind): THREE.BufferGeometry {
  if (ore === 'iron') return new THREE.DodecahedronGeometry(0.5, 0);
  if (ore === 'copper') return new THREE.BoxGeometry(0.78, 0.78, 0.78);
  if (ore === 'ice') return new THREE.IcosahedronGeometry(0.56, 0);
  if (ore === 'dryice') return new THREE.BoxGeometry(0.62, 0.56, 1.05);
  if (ore === 'cobalt') return new THREE.OctahedronGeometry(0.6, 0).scale(0.55, 1.3, 0.55);
  if (ore === 'gold') return new THREE.IcosahedronGeometry(0.46, 1).scale(1.15, 0.8, 0.9);
  if (ore === 'willemite') return new THREE.CylinderGeometry(0.32, 0.32, 1.2, 6);
  if (ore === 'anorthite') return new THREE.CylinderGeometry(0.58, 0.58, 0.34, 6).rotateX(Math.PI / 2);
  const spike = new THREE.CylinderGeometry(0.3, 0.42, 0.8, 6, 1);
  const tip = new THREE.ConeGeometry(0.3, 0.45, 6, 1);
  tip.translate(0, 0.62, 0);
  const merged = new THREE.BufferGeometry();
  const parts = [spike.toNonIndexed(), tip.toNonIndexed()];
  const positions = parts.flatMap((g) => [...(g.attributes.position.array as Float32Array)]);
  merged.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  merged.computeVertexNormals();
  for (const g of [spike, tip, ...parts]) g.dispose();
  return merged;
}

/** Where a stone stands, turned and sized, on the rock. */
function stoneMatrix(rock: OreRock, seam: OreSeam, at: V3, crystal: number, stone: number): THREE.Matrix4 {
  const s = (n: number): number => speck(crystal * 3 + stone, seam.units * 13 + rock.index, n);
  const up = vec(at);
  const side = new THREE.Vector3().crossVectors(up, Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  side.applyAxisAngle(up, s(1) * 2 * Math.PI);
  const aside = stone === 0 ? s(2) * 0.09 : 0.14 + s(2) * 0.2;
  const dir = up.clone().addScaledVector(side, aside / rock.radius).normalize();
  const size = stone === 0 ? 0.2 + 0.2 * s(3) * s(7) : 0.08 + 0.13 * s(3);
  const scale = seam.ore === 'silica'
    ? new THREE.Vector3(size * 0.72, size * (1.25 + 0.6 * s(4)), size * 0.72)
    : new THREE.Vector3(size, size * (0.75 + 0.4 * s(4)), size);
  // Leaning out a little, each its own way.
  const lean = dir.clone().addScaledVector(side, stone === 0 ? 0.25 * s(5) : 0.45 + 0.3 * s(5)).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), lean)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s(6) * 2 * Math.PI));
  return new THREE.Matrix4().compose(dir.multiplyScalar(surfaceAt(rock, dir) + scale.y * 0.28), turn, scale);
}

const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0);

/** A lit stone whose own glow takes its colour too, so it can run white hot. */
function stoneMaterial(ore: DugKind): THREE.MeshStandardMaterial {
  const { glow, roughness, metalness } = LOOKS[ore];
  return withOwnGlow(new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xffffff, emissiveIntensity: glow, roughness, metalness, flatShading: true, fog: false,
  }));
}

/** `heat` from 0 (cold) to 1 (cut through). */
export function heatColor(ore: DugKind, heat: number, out = new THREE.Color()): THREE.Color {
  out.copy(LOOKS[ore].cold);
  if (heat <= 0) return out;
  const t = Math.min(1, heat) * HOT.length;
  const i = Math.min(HOT.length - 1, Math.floor(t));
  const from = i === 0 ? out : HOT[i - 1];
  return out.copy(from).lerp(HOT[i], t - i);
}

/** Where on a rock something is: the end of a direction, on its surface. */
export function onRock(rock: OreRock, dir: V3, lift = 0): THREE.Vector3 {
  return vec(dir).multiplyScalar(surfaceAt(rock, dir) + lift);
}

/** One rock, ready for a scene. */
export interface RockModel {
  readonly rock: OreRock;
  /** Turns and moves with the rock: directions in it are oreRocks.ts's. */
  readonly group: THREE.Group;
  /** The body alone, for a ray (the cutter's aim). */
  readonly body: THREE.Mesh;
  /** Stand it at a place, turned as it is at `now`. */
  pose(now: number, at: V3): void;
  /** Leave out the first `gone` units of a seam. */
  setGone(seam: number, gone: number): void;
  /** Glow: how hot each crystal of a unit is (0 to 1), or null for cold. */
  setHeat(seam: number, unit: number, heat: readonly number[] | null): void;
  dispose(): void;
}

export function buildRock(rock: OreRock): RockModel {
  const group = new THREE.Group();
  group.name = `oreRock-${rock.index}`;
  const body = buildBody(rock);
  group.add(body);
  const axis = vec(rock.axis);

  // One set of stones for each ore, with where each seam's begin in it.
  const stones = new Map<DugKind, THREE.InstancedMesh>();
  const first: number[] = [];
  for (const { kind: ore } of DUG) {
    const seams = rock.seams.filter((s) => s.ore === ore);
    const count = seams.reduce((n, s) => n + s.units, 0) * CRYSTALS * STONES;
    if (count === 0) continue;
    const mesh = new THREE.InstancedMesh(stoneGeometry(ore), stoneMaterial(ore), count);
    mesh.name = 'oreStones';
    mesh.frustumCulled = false;
    stones.set(ore, mesh);
    group.add(mesh);
  }
  const next = noOre();
  const strips = rock.seams.map((seam) => {
    first.push(next[seam.ore]);
    next[seam.ore] += seam.units * CRYSTALS * STONES;
    const strip = buildStrip(rock, seam);
    group.add(strip.mesh);
    return strip;
  });

  const gone = rock.seams.map(() => -1);
  const stand = (seamIndex: number, from: number, to: number, there: boolean): void => {
    const seam = rock.seams[seamIndex];
    const mesh = stones.get(seam.ore)!;
    for (let unit = from; unit < to; unit++) {
      for (const [c, at] of crystalsOf(seam, unit).entries()) {
        for (let k = 0; k < STONES; k++) {
          const crystal = unit * CRYSTALS + c;
          mesh.setMatrixAt(first[seamIndex] + crystal * STONES + k, there ? stoneMatrix(rock, seam, at, crystal, k) : NOTHING);
        }
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  const glow = (seamIndex: number, unit: number, heat: readonly number[] | null): void => {
    const seam = rock.seams[seamIndex];
    const mesh = stones.get(seam.ore)!;
    const shade = new THREE.Color();
    for (let c = 0; c < CRYSTALS; c++) {
      heatColor(seam.ore, heat?.[c] ?? 0, shade);
      for (let k = 0; k < STONES; k++) mesh.setColorAt(first[seamIndex] + (unit * CRYSTALS + c) * STONES + k, shade);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  const setGone = (seamIndex: number, units: number): void => {
    const now = Math.min(rock.seams[seamIndex].units, Math.max(0, units));
    const before = gone[seamIndex];
    if (now === before) return;
    if (before < 0) {
      stand(seamIndex, 0, now, false);
      stand(seamIndex, now, rock.seams[seamIndex].units, true);
    } else {
      stand(seamIndex, Math.min(before, now), Math.max(before, now), now < before);
    }
    gone[seamIndex] = now;
    strips[seamIndex].paint(now);
  };
  for (const [i, seam] of rock.seams.entries()) {
    for (let unit = 0; unit < seam.units; unit++) glow(i, unit, null);
    setGone(i, 0);
  }

  return {
    rock,
    group,
    body,
    pose(now, at) {
      group.position.set(at.x, at.y, at.z);
      group.quaternion.setFromAxisAngle(axis, tumbleAt(rock, now));
    },
    setGone,
    setHeat(seam, unit, heat) {
      if (unit >= 0 && unit < rock.seams[seam].units) glow(seam, unit, heat);
    },
    dispose() {
      group.removeFromParent();
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      });
    },
  };
}
