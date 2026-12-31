/**
 * 🛰️ The outside of every module: the riveted plates, docking rings and
 * fittings a build ends with (Dorkmo 2026-12-22: "let's make all modules use
 * that look, even existing modules"). The pieces are moduleHullParts.ts's and
 * their paint moduleBuildPaint.ts's, for the module as it is by now: its
 * size, its cupolas, its windows, and whatever its doors and its hull carry.
 *
 * All of a hull is two or three meshes. Modules of one shape share their
 * geometry, and each has materials of its own, to fade by itself.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cupolaPlans, cupolaStripRun, type CupolaWall } from './cupola';
import { isPortDoor } from './dockRules';
import { doorsOfRoom, type DoorWall } from './doorLayoutDoc';
import { readDoorPolicy } from './doorPolicy';
import { readDoor } from './doorsDoc';
import { roomCupolas, roomHalfExtents } from './floorPlanDoc';
import { buildItemGroup, type Box, type FurnitureItem } from './furniture';
import { hatchBoxes } from './hatchSpot';
import { exteriorItemBoxes, exteriorItems } from './hull';
import { SURFACE_BY_EDGE, computeOctagonProfile, sectionToWorld, surfaceEdge, type OctagonProfile } from './hullSection';
import { fittingsOf, type HullFitting } from './hullFitting';
import { fittingBox, fittingPieces } from './hullFittingParts';
import { fittingsStanding } from './hullJob';
import { doorsBuilding, hullBuilds, inHand } from './moduleBuildDoc';
import { RING_PROFILE, barrelIn, buildSteel, mergedPieces } from './moduleBuildView';
import {
  AXIS_Y, OUT, PLATE, barrelOf, bulkhead, corner, dockingRing, endOf, endPanels, finishedPieces, hullCells, lining, ringPlate, ringScale, sheet, turnedDoor,
  type Barrel, type HullDoor, type Piece,
} from './moduleHullParts';
import { clampedOpenings, cupolaPanes, newGlassMaterial, type HullWindows, type OctagonShell } from './octagonHull';
import { cutOff, joined } from './paintedGeometry';
import { MAX_ENTRIES, joinedDoorsOf, readAtlas, type AtlasPose } from './stationAtlas';
import { collectWindowOpenings } from './windowLayout';

/** A finished module, in its room's own frame. */
export interface PlatedModule {
  halfX: number;
  halfZ: number;
  cupolas: readonly CupolaWall[];
  /** The doors with a tube or a docking port on them. */
  doors: readonly HullDoor[];
  windows?: HullWindows;
  /** The floor plans of what is mounted on its walls (hull.ts). */
  mounted?: readonly Box[];
  /** The fuel tanks and solar panels on its outside… */
  outside?: readonly HullFitting[];
  /** …and those its robots have in hand: World draws them, and the hull only
   *  leaves them their room. */
  inHand?: readonly HullFitting[];
  /** ↔️ One of its end caps is off: only that cap is drawn, or all the rest,
   *  `less` metres of the barrel by that end taken out as well, and shut. */
  off?: { end: DoorWall } & ({ cap: true } | { cap: false; less: number });
}

/** This room's own module, as its docs have it now. */
export function ownModule(): PlatedModule {
  const building = doorsBuilding();
  return {
    ...roomHalfExtents(),
    cupolas: roomCupolas().map((cupola) => cupola.wall),
    // The ones with a tube, a docking port or a module going up on them.
    doors: [...doorsOfRoom()].flatMap(([id, { wall, lateral }]) => {
      const record = readDoor(id);
      const used = record?.paired || building.has(id) || isPortDoor(readDoorPolicy(id).adapter === true, record);
      return used ? [{ wall, lateral }] : [];
    }),
    windows: collectWindowOpenings(),
    mounted: [...exteriorItemBoxes().map(({ box }) => box), ...hatchBoxes()],
    outside: fittingsStanding(),
    inHand: hullBuilds().flatMap(({ record }) => inHand(record)),
  };
}

/** What is mounted on a hull (hull.ts), as it stands there: an engine, a tank.
 *  A piece of furniture is built see-through, for the room to fade it in. */
export function mountedGroup(item: FurnitureItem): THREE.Group {
  const group = buildItemGroup(item);
  group.position.set(item.pos.x, 0, item.pos.z);
  group.rotation.y = item.rot * (Math.PI / 2);
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.Material[]) {
      m.opacity = (m.userData.baseOpacity as number | undefined) ?? 1;
      m.transparent = m.opacity < 1;
    }
  });
  return group;
}

/** This room's own module as it is seen from outside, with all that is mounted
 *  on it. */
export function ownHull(): { group: THREE.Group; dispose(): void } {
  const shell = buildPlatedHull(ownModule());
  const mounted = exteriorItems().map(mountedGroup);
  return {
    group: new THREE.Group().add(shell.group, ...mounted),
    dispose() {
      shell.dispose();
      for (const item of mounted) disposeAll(item);
    },
  };
}

/** Let go of everything in a group that nothing else draws. */
export function disposeAll(group: THREE.Object3D): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of [mesh.material].flat()) m.dispose();
  });
}

/** 🛢️☀️ One of a module's fuel tanks or solar panels by itself, where it is:
 *  the room it is on draws no hull (world.ts). */
export function fittingAlone(half: { halfX: number; halfZ: number }, cupolas: readonly CupolaWall[], f: HullFitting): { group: THREE.Group; dispose(): void } {
  const { barrel, turned } = barrelIn(half, cupolas);
  const mesh = new THREE.Mesh(mergedPieces(fittingPieces(barrel, turned ? 'z' : 'x', f)).steel, buildSteel());
  mesh.raycast = () => {};
  const group = new THREE.Group();
  group.name = 'hullFitting';
  if (turned) group.rotation.y = Math.PI / 2;
  group.add(mesh);
  return {
    group,
    dispose: () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      group.removeFromParent();
    },
  };
}

/** Painted steel, what shines on it, and a cupola's clear panes. */
interface Drawing {
  steel: THREE.BufferGeometry;
  glow: THREE.BufferGeometry | null;
  panes: THREE.BufferGeometry | null;
}

/** A module's windows, in its barrel's frame: those on the stretch of it that
 *  is `walled`. */
function windowPieces(profile: OctagonProfile, windows: HullWindows, walled: readonly [number, number]): Piece[] {
  const turned = profile.narrowAxis === 'z';
  const toBarrel = barrelFrame(turned);
  return SURFACE_BY_EDGE.flatMap((surface, i) => {
    const strip = surfaceEdge(profile, surface);
    const out = OUT[turned ? (12 - i) % 8 : i];
    return clampedOpenings(windows[surface], strip, ...walled).map((o) => {
      const { x, y, z } = sectionToWorld(profile.narrowAxis, strip.p0.a + strip.dir.a * o.across, strip.p0.y + strip.dir.y * o.across, o.along);
      const at = new THREE.Vector3(x, y, z).applyMatrix4(toBarrel).addScaledVector(out, 0.05);
      const round = Math.abs(o.w - o.h) < 0.1 && o.r > 0.4 * o.w;
      return round
        ? sheet('porthole', at, out, [o.w + 0.35, 0.2, o.h + 0.35])
        : sheet('window', at, out, [o.w + 0.28, 0.16, o.h + 0.28]);
    });
  });
}

/** From a module's own frame into its barrel's, which lies along z. */
const barrelFrame = (turned: boolean): THREE.Matrix4 => new THREE.Matrix4().makeRotationY(turned ? -Math.PI / 2 : 0);

function draw({ halfX, halfZ, cupolas, doors, windows = {}, mounted = [], outside = [], inHand = [], off }: PlatedModule): Drawing {
  const profile = computeOctagonProfile({ halfX, halfZ });
  const turned = profile.narrowAxis === 'z';
  const toBarrel = barrelFrame(turned);
  const both = cupolaPlans({ halfX, halfZ }, cupolas);
  /** Which end is off; one counted along the module is that way in its barrel. */
  const open = off?.end[1] === '+' ? 1 : -1;
  const drawn = (sign: number) => !off || off.cap === (sign === open);
  const plans = both.filter(({ sign }) => drawn(sign));
  let walled: readonly [number, number] = cupolaStripRun(both, profile.longHalf);
  if (off) {
    const [from, to] = walled;
    const less = off.cap ? to - from : off.less;
    walled = (open > 0) === off.cap ? [from + less, to] : [from, to - less];
  }
  const openings = off?.cap ? [] : windowPieces(profile, windows, walled);
  const panes = cupolaPanes(plans).map(({ frame, glass }) => ({ frame: frame.applyMatrix4(toBarrel), glass: glass?.applyMatrix4(toBarrel) }));
  const clear = panes.flatMap(({ glass }) => glass ?? []);
  const barrel = barrelOf(profile.narrowHalf, profile.longHalf, walled);
  const { steel, glass } = mergedPieces([...(off && !off.cap ? bulkhead(barrel, open) : []), ...(off?.cap ? [] : outside.flatMap((f) => fittingPieces(barrel, profile.narrowAxis, f))), ...finishedPieces({
    barrel,
    doors: (off?.cap ? doors.filter(({ wall }) => wall === off.end) : doors).map((door) => (turned ? turnedDoor(door) : door)),
    ends: ([-1, 1] as const).filter((sign) => drawn(sign) && !both.some((plan) => plan.sign === sign)),
    windows: openings,
    // Equipment stands on a wall, and out from it a little is in its way too.
    taken: [
      ...mounted.map((b) => new THREE.Box3(
        new THREE.Vector3(b.x0 - 0.3, -0.6, b.z0 - 0.3), new THREE.Vector3(b.x1 + 0.3, 4.4, b.z1 + 0.3),
      ).applyMatrix4(toBarrel)),
      ...[...outside, ...inHand].map((f) => fittingBox(barrel, profile.narrowAxis, f)),
    ],
  })], panes.map(({ frame }) => frame));
  return { steel, glow: glass, panes: clear.length > 0 ? mergeGeometries(clear, false) : null };
}

/** The last shapes drawn, more than a station has modules. The views from
 *  space and out of the windows are built again whenever anything on the
 *  station changes, and leave these be as they go (`sharedCache`). */
const KEPT = MAX_ENTRIES + 16;
const drawings = new Map<string, Drawing>();

function drawingOf(m: PlatedModule): Drawing {
  const key = JSON.stringify([m.halfX, m.halfZ, m.cupolas, m.doors, m.windows, m.mounted, m.outside, m.inHand, m.off]);
  const drawing = drawings.get(key) ?? draw(m);
  drawings.delete(key); // to the end of the line
  drawings.set(key, drawing);
  share(drawing, true);
  for (const [oldest, old] of [...drawings].slice(0, -KEPT)) {
    drawings.delete(oldest);
    share(old, false);
  }
  return drawing;
}

function share({ steel, glow, panes }: Drawing, kept: boolean): void {
  for (const g of [steel, glow, panes]) {
    if (!g) continue;
    g.userData.sharedCache = kept;
    if (!kept) g.dispose();
  }
}

export function buildPlatedHull(m: PlatedModule): OctagonShell {
  const { steel, glow, panes } = drawingOf(m);
  const group = new THREE.Group();
  group.name = 'platedHull';
  if (m.halfX > m.halfZ) group.rotation.y = Math.PI / 2;
  const add = (name: string, geometry: THREE.BufferGeometry | null, material: () => THREE.Material) => {
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, material());
    mesh.name = name;
    group.add(mesh);
  };
  add('plated-hull', steel, buildSteel);
  add('plated-hull-glow', glow, () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false }));
  add('plated-hull-glass', panes, newGlassMaterial);
  return {
    group,
    dispose: () => {
      for (const mesh of group.children as THREE.Mesh[]) (mesh.material as THREE.Material).dispose();
      group.clear();
    },
  };
}

// ── Under the floor ──────────────────────────────────────────────────────────

/** How far the plates stand off the room's own shell there. */
const OFF = 0.03;

/** 🛰️ What there is of a module's hull under its floor, for the room view: that
 *  takes the near walls away, and looks at this part from outside. It is laid
 *  over the room's own shell (octagonHull.ts), which is what can be seen of it
 *  from inside, through a pool and the floor itself: so none of it is any
 *  further in. The bellows of an end without a door would stick out from under
 *  the floor cut in half, and are left out. An end whose cap is `off` is bare;
 *  what a module getting shorter is to lose is still the room, seen from here. */
export function buildUnderside({ halfX, halfZ, cupolas, doors, windows = {}, off }: PlatedModule): OctagonShell {
  const { barrel, turned } = barrelIn({ halfX, halfZ }, cupolas);
  const profile = computeOctagonProfile({ halfX, halfZ });
  const plans = cupolaPlans({ halfX, halfZ }, cupolas);
  const capped = (sign: number) => !off || sign !== (off.end[1] === '+' ? 1 : -1);
  /** The barrel `by` metres wider all round, and `more` longer at each end. */
  const larger = (by: number, more = 0): Barrel => ({
    ...barrel, long: barrel.long + more, outline: barrel.outline.map((_, i) => { const { x: a, y } = corner(barrel, i, -by, 0); return { a, y }; }),
  });
  /** Only the outermost of a plate. */
  const thin = (p: Piece): Piece => ({ ...p, place: p.place.clone().multiply(new THREE.Matrix4().makeScale(1, 0.1, 1).setPosition(0, 0.45, 0)) });
  /** …and a window's frame, which goes a little way in, all of it outside. */
  const outside = (p: Piece): Piece => ({ ...p, place: p.place.clone().premultiply(new THREE.Matrix4().makeTranslation(p.from.clone().multiplyScalar(0.06))) });
  const ends = ([-1, 1] as const).filter((sign) => capped(sign) && !plans.some((plan) => plan.sign === sign))
    .map((sign) => endOf(barrel, sign, doors.map((door) => (turned ? turnedDoor(door) : door))));
  // A cupola's frames, let out the same way: the floor stays where it is.
  const frames = cupolaPanes(plans.filter(({ sign }) => capped(sign))).map(({ frame }) => frame.applyMatrix4(barrelFrame(turned))
    .scale(1 + OFF / barrel.wide, 1 + OFF / profile.basementDepth, 1 + OFF / barrel.long));
  const { steel, glass } = mergedPieces([
    ...lining(larger(PLATE + 0.04)).map(thin),
    ...hullCells(larger(OFF)).map(({ plate }) => thin(plate)),
    ...ends.flatMap((end) => [...endPanels(larger(OFF, 0.04 + OFF), end), thin(ringPlate(larger(0, 0.36 + OFF / 2), end))]),
    ...windowPieces(profile, windows, [barrel.from, barrel.to]).filter(({ from }) => from.y < -0.1).map(outside),
  ], frames);
  const rings = ends.map((end) => {
    const ring = dockingRing(larger(0, 0.11 + OFF), end);
    // It is hollow, and shut where the floor cuts it, on both sides.
    const middle = new THREE.Vector3().setFromMatrixPosition(ring.place);
    /** How far from its middle a circle round it meets the floor. */
    const aside = (r: number) => Math.sqrt(Math.max(0, (r * ringScale(barrel)) ** 2 - AXIS_Y ** 2));
    const lids = [-1, 1].map((side) => {
      const cut = new THREE.Shape(RING_PROFILE.map(([r, high]) => new THREE.Vector2(side * aside(r), end.sign * high)));
      return new THREE.ShapeGeometry(cut).rotateX(Math.PI / 2).translate(middle.x, -0.001, middle.z);
    });
    return cutOff(mergedPieces([ring], lids).steel, new THREE.Plane(new THREE.Vector3(0, 0, end.sign), -barrel.long - 0.01));
  });
  const floor = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
  const group = new THREE.Group();
  group.name = 'hullUnderside';
  if (turned) group.rotation.y = Math.PI / 2;
  group.add(new THREE.Mesh(cutOff(joined([steel, ...rings]), floor), buildSteel()));
  if (glass) group.add(new THREE.Mesh(glass, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false })));
  for (const mesh of group.children) mesh.raycast = () => {};
  return {
    group,
    dispose() {
      disposeAll(group);
      group.removeFromParent();
    },
  };
}

/** The hulls of the station's other modules as the atlas knows them, one at a
 *  time. */
export function atlasHulls(): (pose: AtlasPose) => OctagonShell {
  const atlas = readAtlas();
  return ({ roomId, dims = { cols: 2, rows: 2 }, cupola = [], ...pose }) => buildPlatedHull({
    halfX: dims.cols * 3, halfZ: dims.rows * 3, cupolas: cupola, doors: joinedDoorsOf(atlas, roomId), outside: fittingsOf(pose),
  });
}
