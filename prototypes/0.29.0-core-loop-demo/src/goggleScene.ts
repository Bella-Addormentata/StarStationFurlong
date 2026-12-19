/**
 * 🥽 The flight goggles' world (flightGoggles.ts): what the red outside view
 * draws, built from the same pieces the exterior view uses.
 *
 * Everything is red lines on black, the way a 1990s stereo visor drew it:
 * each solid is filled black (so it hides what is behind it) and outlined in
 * red, so the craft reads as a clean line drawing rather than a tangle.
 *
 * Two scales, drawn one after the other with the depth cleared between
 * (farOrbitView's idiom):
 *  - the FAR scene, in km: the planet as a latitude/longitude grid, the
 *    orbit flown, and stars;
 *  - the NEAR scene, in room units (metres): the craft, laid out by the
 *    station plan (stationPlan.ts) from octagon shells (octagonHull.ts), and
 *    a station close enough to see.
 * Both are in the craft's frame, the one the far pass and orbits.inStationFrame
 * use: the planet off −X, travel toward −Z, the planet's north +Y.
 *
 * Pure Three.js: no doc, DOM or renderer here, so the builders are tested in
 * node.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildOctagonShell } from './octagonHull';
import type { CupolaWall } from './cupola';
import type { FramePoint, OrbitPoint } from './orbits';

/** The visor's reds, brightest first (a four-shade red display). */
export const GOGGLE_RED = 0xff2a1c;
export const GOGGLE_RED_MID = 0xb0140c;
export const GOGGLE_RED_DIM = 0x5c0904;

/** How far apart the planet grid's lines are, degrees. */
export const PLANET_GRID_DEG = 2;
/** A link's tube between two modules: radius and height above the floor,
 *  room units (a door's gangway, roughly). */
const LINK_RADIUS = 1.3;
const LINK_HEIGHT = 2;
/** Faces meeting at more than this angle get a line (EdgesGeometry). */
const EDGE_ANGLE_DEG = 20;

/** One module of a craft, in the craft's frame (room units): a station plan
 *  module's pose and size. */
export interface CraftModule {
  x: number;
  z: number;
  rotY: number;
  halfX: number;
  halfZ: number;
  cupola?: readonly CupolaWall[];
  /** The module this player stands in: drawn brightest. */
  here?: boolean;
  /** A ship docked at the station. */
  ship?: boolean;
}

/** A connection between two modules' centres, room units. */
export interface CraftLink {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** A black fill that sits a hair behind the lines drawn on it. */
function fillMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: 0x000000,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    side: THREE.DoubleSide,
  });
}

function lineMaterial(color: number, fog = true): THREE.LineBasicMaterial {
  return new THREE.LineBasicMaterial({ color, fog });
}

/** Only the positions, unindexed: what mergeGeometries needs from parts
 *  built with different attributes. */
function positionsOnly(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', flat.getAttribute('position').clone());
  if (flat !== geo) flat.dispose();
  return out;
}

/**
 * Turn a solid object into the goggles' look: every mesh in it becomes a
 * black fill plus red edges, merged into two draws. `color` is the lines'.
 * The source is left as it was (the caller disposes it).
 */
export function lineDrawing(source: THREE.Object3D, color: number): THREE.Group {
  source.updateMatrixWorld(true);
  const fills: THREE.BufferGeometry[] = [];
  const edges: THREE.BufferGeometry[] = [];
  source.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = positionsOnly(mesh.geometry);
    geo.applyMatrix4(mesh.matrixWorld);
    fills.push(geo);
    edges.push(new THREE.EdgesGeometry(geo, EDGE_ANGLE_DEG));
  });
  const group = new THREE.Group();
  group.name = 'goggleLineDrawing';
  if (fills.length === 0) return group;
  const fill = mergeGeometries(fills, false);
  const line = mergeGeometries(edges, false);
  for (const g of [...fills, ...edges]) g.dispose();
  if (fill) group.add(new THREE.Mesh(fill, fillMaterial()));
  if (line) group.add(new THREE.LineSegments(line, lineMaterial(color)));
  return group;
}

/** A craft's footprint radius from its centre, room units: how far the
 *  chase camera stands back. */
export function craftExtent(modules: readonly CraftModule[]): { cx: number; cz: number; radius: number } {
  if (modules.length === 0) return { cx: 0, cz: 0, radius: 6 };
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const m of modules) {
    const r = Math.hypot(m.halfX, m.halfZ);
    minX = Math.min(minX, m.x - r);
    maxX = Math.max(maxX, m.x + r);
    minZ = Math.min(minZ, m.z - r);
    maxZ = Math.max(maxZ, m.z + r);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  return { cx, cz, radius: Math.max(6, Math.hypot(maxX - cx, maxZ - cz)) };
}

/**
 * The craft as a line drawing: each module an octagon shell at its plan pose
 * (the module stood in brightest, docked ships dimmer), each connection a
 * tube between the two modules' centres (the modules' fills hide the part
 * inside them).
 */
export function buildCraft(modules: readonly CraftModule[], links: readonly CraftLink[]): THREE.Group {
  const craft = new THREE.Group();
  craft.name = 'goggleCraft';
  for (const m of modules) {
    const shell = buildOctagonShell({ halfX: m.halfX, halfZ: m.halfZ }, {}, {}, m.cupola ?? null);
    const color = m.here ? GOGGLE_RED : m.ship ? GOGGLE_RED_DIM : GOGGLE_RED_MID;
    const drawn = lineDrawing(shell.group, color);
    shell.dispose();
    drawn.position.set(m.x, 0, m.z);
    drawn.rotation.y = m.rotY;
    drawn.userData.here = m.here === true;
    craft.add(drawn);
  }
  for (const l of links) {
    const len = Math.hypot(l.bx - l.ax, l.bz - l.az);
    if (!(len > 0.01)) continue;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(LINK_RADIUS, LINK_RADIUS, len, 8, 1, true));
    tube.rotation.z = Math.PI / 2; // along +x
    const holder = new THREE.Group();
    holder.add(tube);
    const drawn = lineDrawing(holder, GOGGLE_RED_MID);
    tube.geometry.dispose();
    drawn.position.set((l.ax + l.bx) / 2, LINK_HEIGHT, (l.az + l.bz) / 2);
    // Turn +x onto the link's direction (rotation.y = θ maps +x to (cosθ, 0, −sinθ)).
    drawn.rotation.y = Math.atan2(-(l.bz - l.az), l.bx - l.ax);
    craft.add(drawn);
  }
  return craft;
}

/** Free everything a built group holds. */
export function disposeGroup(group: THREE.Object3D): void {
  group.traverse((o) => {
    const withGeo = o as THREE.Mesh;
    withGeo.geometry?.dispose();
    const mat = withGeo.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  });
}

/** A circle of `segments` lines in the XZ plane at height y (km). */
function circlePoints(radius: number, y: number, segments: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    out.push(radius * Math.cos(a0), y, -radius * Math.sin(a0), radius * Math.cos(a1), y, -radius * Math.sin(a1));
  }
  return out;
}

/**
 * The planet as a wire globe in its own frame (km, centred, north +Y): a
 * latitude and longitude line every PLANET_GRID_DEG, the equator brightest,
 * over a black ball that hides the far side's lines.
 */
export function buildPlanetGrid(radiusKm: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'gogglePlanet';
  const SEG = 180;
  const grid: number[] = [];
  for (let lat = -90 + PLANET_GRID_DEG; lat < 90; lat += PLANET_GRID_DEG) {
    if (lat === 0) continue;
    const phi = (lat * Math.PI) / 180;
    grid.push(...circlePoints(radiusKm * Math.cos(phi), radiusKm * Math.sin(phi), SEG));
  }
  for (let lon = 0; lon < 360; lon += PLANET_GRID_DEG) {
    const th = (lon * Math.PI) / 180;
    const c = Math.cos(th), s = Math.sin(th);
    for (let i = 0; i < SEG / 2; i++) {
      const p0 = -Math.PI / 2 + (i / (SEG / 2)) * Math.PI;
      const p1 = -Math.PI / 2 + ((i + 1) / (SEG / 2)) * Math.PI;
      grid.push(
        radiusKm * Math.cos(p0) * c, radiusKm * Math.sin(p0), -radiusKm * Math.cos(p0) * s,
        radiusKm * Math.cos(p1) * c, radiusKm * Math.sin(p1), -radiusKm * Math.cos(p1) * s,
      );
    }
  }
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
  group.add(new THREE.LineSegments(gridGeo, lineMaterial(GOGGLE_RED_MID)));
  const equator = new THREE.BufferGeometry();
  equator.setAttribute('position', new THREE.Float32BufferAttribute(circlePoints(radiusKm, 0, SEG * 2), 3));
  group.add(new THREE.LineSegments(equator, lineMaterial(GOGGLE_RED)));
  // Under the lines, so it hides the far side without covering them: just
  // deeper than a grid chord sags (R(1 − cos(π / SEG))), and as finely cut,
  // so the far side shows only in a sliver at the very limb.
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(occluderRadius(radiusKm), SEG, SEG / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000 }),
  );
  ball.name = 'goggleOccluder';
  group.add(ball);
  return group;
}

/** The black ball's radius under a planet grid: below the grid's chords
 *  (which sag R(1 − cos(1°)) at 180 segments a circle) by a few times that,
 *  far more than the far camera's depth resolution out to the limb. */
export function occluderRadius(planetRadiusKm: number): number {
  return planetRadiusKm * (1 - 6e-4);
}

/** The far scene's fog (km) for a viewer `radiusKm` from a planet's centre:
 *  clear down to about half the altitude, black a little past twice the
 *  distance to the horizon, so a high orbit sees its planet as a low one
 *  does (about 200 to 5,000 km in low orbit). */
export function farFog(planetRadiusKm: number, radiusKm: number): { near: number; far: number } {
  const alt = Math.max(0, radiusKm - planetRadiusKm);
  const horizon = Math.sqrt(Math.max(0, radiusKm * radiusKm - planetRadiusKm * planetRadiusKm));
  return { near: Math.max(200, alt * 0.5), far: Math.max(5_000, horizon * 2.2) };
}

/** The planet's edge as seen from a point `distance` from its centre: the
 *  circle where sight lines graze the surface, its centre `along` toward the
 *  viewer from the planet's centre and its `radius` (all km). Null from
 *  inside the planet. */
export function limbCircle(planetRadiusKm: number, distanceKm: number): { along: number; radius: number } | null {
  if (!(distanceKm > planetRadiusKm)) return null;
  const k = planetRadiusKm / distanceKm;
  return { along: planetRadiusKm * k, radius: planetRadiusKm * Math.sqrt(1 - k * k) };
}

/** A unit circle in the XY plane, to be posed on the limb each frame. */
export function buildLimb(color = GOGGLE_RED): THREE.LineLoop {
  const pts: THREE.Vector3[] = [];
  const SEG = 360;
  for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
  }
  const limb = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMaterial(color));
  limb.name = 'goggleLimb';
  return limb;
}

/** An orbit as a dashed ring in the planet's frame (km). */
export function buildOrbitRing(radiusKm: number, color = GOGGLE_RED): THREE.LineLoop {
  const pts: THREE.Vector3[] = [];
  const SEG = 720;
  for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    pts.push(new THREE.Vector3(radiusKm * Math.cos(a), 0, -radiusKm * Math.sin(a)));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const ring = new THREE.LineLoop(geo, new THREE.LineDashedMaterial({
    color,
    dashSize: radiusKm * 0.004,
    gapSize: radiusKm * 0.004,
    fog: true,
  }));
  ring.computeLineDistances();
  ring.name = 'goggleOrbit';
  return ring;
}

/** The orbit just ahead of the craft (room units): a dashed line from the
 *  craft forward along −Z for `length`, where the far scene's ring begins. */
export function buildPathAhead(length: number, color = GOGGLE_RED_MID): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -length)]);
  const line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color, dashSize: 12, gapSize: 12, fog: true }));
  line.computeLineDistances();
  line.name = 'gogglePathAhead';
  return line;
}

/** A deterministic star field: `count` points on a sphere of `radius`,
 *  drawn a fixed pixel size whatever the distance. */
export function buildStars(count: number, radius: number, seed = 0x51ed): THREE.Points {
  let s = seed >>> 0;
  const rand = (): number => {
    // xorshift32: the same sky every time the goggles go on.
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x1_0000_0000;
  };
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1;
    const t = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    pos[i * 3] = radius * r * Math.cos(t);
    pos[i * 3 + 1] = radius * u;
    pos[i * 3 + 2] = radius * r * Math.sin(t);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({
    color: GOGGLE_RED_MID,
    size: 2,
    sizeAttenuation: false,
    fog: false,
  }));
  stars.name = 'goggleStars';
  return stars;
}

// ── The craft's frame ────────────────────────────────────────────────────────

/** A planet-frame point (km, planet-centred, orbits.toPlanetFrame) seen from
 *  `here`, in the frame of a craft at `here`: radial-out +X, prograde −Z,
 *  north +Y (orbits.inStationFrame, for any point rather than a station). */
export function toCraftFrame(here: OrbitPoint, p: FramePoint): FramePoint {
  const c = Math.cos(here.angle);
  const s = Math.sin(here.angle);
  const ox = here.radiusKm * c;
  const oz = -here.radiusKm * s;
  const dx = p.x - ox;
  const dz = p.z - oz;
  return { x: dx * c - dz * s, y: p.y, z: dx * s + dz * c };
}

/** How a planet-frame group sits in the craft's frame: turned by −angle
 *  about +Y, its centre at (−r, 0, 0). */
export function planetPoseIn(here: OrbitPoint): { x: number; rotY: number } {
  return { x: -here.radiusKm, rotY: -here.angle };
}

/** A velocity (planet frame, km per unit time) in the craft's frame. */
export function velocityInCraftFrame(here: OrbitPoint, v: FramePoint): FramePoint {
  const c = Math.cos(here.angle);
  const s = Math.sin(here.angle);
  return { x: v.x * c - v.z * s, y: v.y, z: v.x * s + v.z * c };
}

/** The angle a direction in the craft's frame makes with prograde, toward
 *  radial-out (freeFlight's heading convention). */
export function headingOf(local: { x: number; z: number }): number {
  return Math.atan2(local.x, -local.z);
}

/** Where a chase camera looking at the craft from behind stands, and what it
 *  looks at, room units: `yaw` 0 is straight behind a craft whose nose points
 *  along `heading` (radians from prograde toward radial-out), positive yaw
 *  swings it toward radial-out; `pitch` lifts it toward north. */
export function chasePose(input: {
  heading: number;
  yaw: number;
  pitch: number;
  distance: number;
  centre: { x: number; z: number };
}): { position: FramePoint; target: FramePoint } {
  const psi = -input.heading + input.yaw;
  const cp = Math.cos(input.pitch);
  const target = { x: input.centre.x, y: 2 + input.distance * 0.12, z: input.centre.z };
  return {
    position: {
      x: target.x + Math.sin(psi) * cp * input.distance,
      y: target.y + Math.sin(input.pitch) * input.distance,
      z: target.z + Math.cos(psi) * cp * input.distance,
    },
    target,
  };
}
