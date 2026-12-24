/**
 * 🥽 The flight goggles (flightGoggles.ts): the red line drawing of the craft
 * and the planet (goggleScene.ts), the craft's frame, and the HUD's figures
 * (goggleHud.ts). The visor itself needs a page and WebGL, so it is checked in
 * the running game; what it draws from is checked here.
 */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  GOGGLE_RED,
  GOGGLE_RED_DIM,
  GOGGLE_RED_MID,
  PLANET_GRID_DEG,
  buildCraft,
  buildPlanetGrid,
  buildStars,
  chasePose,
  craftExtent,
  farFog,
  headingOf,
  limbCircle,
  lineDrawing,
  occluderRadius,
  planetPoseIn,
  toCraftFrame,
  velocityInCraftFrame,
} from './goggleScene';
import {
  edgeCaret,
  fuelGauge,
  headingTicks,
  hudPeriod,
  hudRange,
  hudSpeed,
  inLenses,
  modeFor,
  modeLabel,
  statusLines,
  tapeStep,
  tapeTicks,
} from './goggleHud';
import type { GoggleHudData } from './goggleHud';
import { inStationFrame, orbitForSlot, stationPointAt, toPlanetFrame } from './orbits';
import { gogglesWorn, gogglesWornFrom, setGogglesWorn } from './goggleState';

const lineColors = (g: THREE.Object3D): number[] => {
  const out: number[] = [];
  g.traverse((o) => {
    const l = o as THREE.LineSegments;
    if (l.isLineSegments) out.push((l.material as THREE.LineBasicMaterial).color.getHex());
  });
  return out;
};

describe('the line drawing', () => {
  it('turns a solid into a black fill under red edges, two draws', () => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
    box.position.set(5, 0, 0);
    const holder = new THREE.Group();
    holder.add(box);
    const drawn = lineDrawing(holder, GOGGLE_RED);
    const meshes = drawn.children.filter((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh[];
    const lines = drawn.children.filter((c) => (c as THREE.LineSegments).isLineSegments) as THREE.LineSegments[];
    expect(meshes).toHaveLength(1);
    expect(lines).toHaveLength(1);
    expect((meshes[0].material as THREE.MeshBasicMaterial).color.getHex()).toBe(0x000000);
    // The fill sits behind its own lines.
    expect((meshes[0].material as THREE.MeshBasicMaterial).polygonOffset).toBe(true);
    // A cube's 12 edges, not its triangles' diagonals.
    expect(lines[0].geometry.getAttribute('position').count).toBe(24);
    // Placed where the source mesh was.
    lines[0].geometry.computeBoundingBox();
    expect(lines[0].geometry.boundingBox!.min.x).toBeCloseTo(4);
  });

  it('draws every module of a craft and each link, the room stood in brightest', () => {
    const craft = buildCraft(
      [
        { x: 0, z: 0, rotY: 0, halfX: 6, halfZ: 6, here: true },
        { x: 20, z: 0, rotY: Math.PI / 2, halfX: 6, halfZ: 9 },
        { x: 0, z: 22, rotY: 0, halfX: 6, halfZ: 6, ship: true },
      ],
      [{ ax: 0, az: 0, bx: 20, bz: 0 }, { ax: 0, az: 0, bx: 0, bz: 22 }],
    );
    expect(craft.children).toHaveLength(5);
    const colors = craft.children.map((c) => lineColors(c)[0]);
    expect(colors.slice(0, 3)).toEqual([GOGGLE_RED, GOGGLE_RED_MID, GOGGLE_RED_DIM]);
    expect(craft.children[0].userData.here).toBe(true);
    // The tube between the first two runs along +x at their midpoint.
    const tube = craft.children[3];
    expect(tube.position.x).toBeCloseTo(10);
    expect(tube.position.z).toBeCloseTo(0);
    expect(tube.rotation.y).toBeCloseTo(0);
    // The one toward +z is turned onto +z: rotation.y = −π/2 sends +x there.
    expect(new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), craft.children[4].rotation.y).z).toBeCloseTo(1);
  });

  it('frames the craft from its footprint', () => {
    expect(craftExtent([])).toEqual({ cx: 0, cz: 0, radius: 6 });
    const e = craftExtent([
      { x: -10, z: 0, rotY: 0, halfX: 3, halfZ: 4 },
      { x: 10, z: 0, rotY: 0, halfX: 3, halfZ: 4 },
    ]);
    expect(e.cx).toBeCloseTo(0);
    expect(e.cz).toBeCloseTo(0);
    // Each module counted by its corner reach (a turned one may reach that far).
    expect(e.radius).toBeCloseTo(Math.hypot(15, 5));
  });
});

describe('the planet and sky', () => {
  it('draws the globe as a grid over a black ball just under it', () => {
    const R = 6371;
    const planet = buildPlanetGrid(R);
    const ball = planet.getObjectByName('goggleOccluder') as THREE.Mesh;
    expect(ball).toBeTruthy();
    const ballR = (ball.geometry as THREE.SphereGeometry).parameters.radius;
    expect(ballR).toBe(occluderRadius(R));
    // Under every grid chord (sagging R(1 − cos 1°) at 180 segments a
    // circle), yet within a few km of the surface: the far side's lines show
    // only in a sliver at the very limb (under 0.2° from low orbit).
    const sag = R * (1 - Math.cos(Math.PI / 180));
    expect(R - ballR).toBeGreaterThan(sag * 3);
    expect(R - ballR).toBeLessThan(5);
    const D = R + 400;
    const sliverDeg = (Math.asin(R / D) - Math.asin(ballR / D)) * 180 / Math.PI;
    expect(sliverDeg).toBeLessThan(0.2);
    // Every grid point lies on the surface.
    const grid = planet.children.find((c) => (c as THREE.LineSegments).isLineSegments) as THREE.LineSegments;
    const pos = grid.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i += 97) {
      expect(Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i))).toBeCloseTo(R, 0);
    }
    // A line every PLANET_GRID_DEG: the equator apart, brighter.
    expect(lineColors(planet)).toEqual([GOGGLE_RED_MID, GOGGLE_RED]);
    expect(PLANET_GRID_DEG).toBeGreaterThan(0);
  });

  it('sees the planet\'s edge where sight lines graze it', () => {
    expect(limbCircle(6371, 6000)).toBeNull();
    const limb = limbCircle(6371, 6771)!;
    // From 400 km up the edge is ~2,300 km off and the globe ~70° wide each way.
    expect(Math.hypot(6771 - limb.along, limb.radius)).toBeCloseTo(Math.sqrt(6771 ** 2 - 6371 ** 2), 3);
    expect(Math.asin(limb.radius / Math.hypot(6771 - limb.along, limb.radius)) * 180 / Math.PI).toBeCloseTo(70.2, 0);
  });

  it('fogs the far scene by the orbit, so a high one still sees its planet', () => {
    const R = 6371;
    const low = farFog(R, R + 400);
    expect(low.near).toBe(200);
    expect(low.far).toBeGreaterThan(5_000);
    expect(low.far).toBeLessThan(5_200);
    // From 30,000 km up the nearest ground and the horizon are both in the fog's range.
    const D = R + 30_000;
    const high = farFog(R, D);
    expect(high.near).toBeLessThan(30_000);
    expect(high.far).toBeGreaterThan(Math.sqrt(D * D - R * R) * 2);
  });

  it('puts the same stars up every time', () => {
    const a = buildStars(50, 1000).geometry.getAttribute('position').array;
    const b = buildStars(50, 1000).geometry.getAttribute('position').array;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Math.hypot(a[0], a[1], a[2])).toBeCloseTo(1000);
  });
});

describe('the craft\'s frame', () => {
  const station = { planetId: 'planet-sovereign', orbitSlot: 2 };
  const t = Date.UTC(2026, 11, 19, 14, 0, 0);

  it('places a point as the station\'s own frame does (planet off −X, travel −Z)', () => {
    const here = stationPointAt(station, t);
    const other = stationPointAt({ planetId: 'planet-sovereign', orbitSlot: 5 }, t);
    const mine = toCraftFrame(here, toPlanetFrame(other));
    const theirs = inStationFrame(station, t, other);
    expect(mine.x).toBeCloseTo(theirs.x, 6);
    expect(mine.z).toBeCloseTo(theirs.z, 6);
    // The planet's centre is −r along X.
    const centre = toCraftFrame(here, { x: 0, y: 0, z: 0 });
    expect(centre.x).toBeCloseTo(-here.radiusKm, 6);
    expect(centre.z).toBeCloseTo(0, 6);
  });

  it('poses the planet\'s frame so its points land where toCraftFrame puts them', () => {
    const here = stationPointAt(station, t);
    const pose = planetPoseIn(here);
    const g = new THREE.Group();
    g.position.set(pose.x, 0, 0);
    g.rotation.y = pose.rotY;
    g.updateMatrixWorld();
    const p = toPlanetFrame({ radiusKm: 9000, angle: 1.234 });
    const v = new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(g.matrixWorld);
    const want = toCraftFrame(here, p);
    expect(v.x).toBeCloseTo(want.x, 4);
    expect(v.z).toBeCloseTo(want.z, 4);
  });

  it('reads an orbit\'s motion as straight ahead, a nose at zero heading', () => {
    const orbit = orbitForSlot('planet-sovereign', 0);
    const a = stationPointAt(station, t);
    const b = stationPointAt(station, t + 10);
    const pa = toPlanetFrame(a);
    const pb = toPlanetFrame(b);
    const v = velocityInCraftFrame(a, { x: pb.x - pa.x, y: 0, z: pb.z - pa.z });
    expect(v.z).toBeLessThan(0);
    expect(Math.abs(v.x / v.z)).toBeLessThan(1e-3);
    expect(headingOf(v)).toBeCloseTo(0, 3);
    // Toward radial-out is a positive heading (freeFlight's convention).
    expect(headingOf({ x: 1, z: 0 })).toBeCloseTo(Math.PI / 2);
    expect(orbit.speedKmS).toBeGreaterThan(7);
  });

  it('stands the chase camera behind the nose, swinging and lifting as asked', () => {
    const base = { yaw: 0, pitch: 0, distance: 100, centre: { x: 0, z: 0 } };
    const behind = chasePose({ ...base, heading: 0 });
    expect(behind.position.z).toBeCloseTo(100);
    expect(behind.position.x).toBeCloseTo(0);
    // A nose turned toward radial-out (+X) puts the camera behind it, at −X.
    const turned = chasePose({ ...base, heading: Math.PI / 2 });
    expect(turned.position.x).toBeCloseTo(-100);
    const swung = chasePose({ ...base, heading: 0, yaw: 0.5 });
    expect(swung.position.x).toBeGreaterThan(0);
    const lifted = chasePose({ ...base, heading: 0, pitch: 0.5 });
    expect(lifted.position.y).toBeGreaterThan(behind.position.y);
  });
});

describe('the HUD', () => {
  const data = (over: Partial<GoggleHudData> = {}): GoggleHudData => ({
    craft: 'Furlong',
    mode: 'station',
    planet: 'Sovereign II',
    altitudeKm: 412,
    speedKms: 7.66,
    headingDeg: 12,
    periodS: 5555,
    fuel: 150,
    capacity: 200,
    tanks: [{ kind: 'fuel', holds: 100 }, { kind: 'fuel', holds: 100 }],
    engines: 1,
    ...over,
  });

  it('says speeds, ranges and periods as a HUD does', () => {
    expect(hudSpeed(7.664)).toBe('7.66 KM/S');
    expect(hudSpeed(0.085)).toBe('85 M/S');
    expect(hudRange(0.4)).toBe('400 M');
    expect(hudRange(12.34)).toBe('12.3 KM');
    expect(hudRange(2345.6)).toBe('2,346 KM');
    expect(hudPeriod(5555)).toBe('92.6 MIN');
    expect(hudPeriod(36_000 * 2)).toBe('20.0 H');
  });

  it('reads the fuel gauge, low under a fifth, and no tanks as empty', () => {
    expect(fuelGauge(150, 200)).toEqual({ share: 0.75, text: '75%  150/200', low: false });
    expect(fuelGauge(30, 200).low).toBe(true);
    expect(fuelGauge(500, 200).share).toBe(1);
    expect(fuelGauge(Number.NaN, 200).share).toBe(0);
    expect(fuelGauge(10, 0)).toEqual({ share: 0, text: 'NO TANKS', low: true });
  });

  it('lists the flight\'s status for each mode', () => {
    expect(statusLines(data())).toEqual(['MODE STATION KEEPING', 'PLANET SOVEREIGN II', 'PERIOD 92.6 MIN']);
    expect(statusLines(data({ trim: { dRadiusKm: 4, dPhaseDeg: -0.5 } }))).toContain('TRIM +4 KM −0.5°');
    expect(statusLines(data({ trim: { dRadiusKm: 0, dPhaseDeg: 0 } }))).not.toContainEqual(expect.stringMatching(/^TRIM/));
    const free = statusLines(data({
      mode: 'free',
      free: { zone: 'approach', relSpeedKms: 0.05, capKms: 0.1, nearest: 'Yard', parked: false, stick: false },
    }));
    expect(free).toEqual([
      'MODE FREE FLIGHT', 'PLANET SOVEREIGN II', 'APPROACH ZONE', 'REL 50 M/S / CAP 100 M/S', 'NEAREST YARD', 'STICK FREE · T TAKES IT',
    ]);
    const flying = statusLines(data({ mode: 'transfer', flight: { to: 'Yard', phase: 'fly', wait: 0, remaining: 42, pct: 30 } }));
    expect(flying).toEqual(['MODE TRANSFER', 'PLANET SOVEREIGN II', 'TO YARD', 'ETA 42 S']);
    expect(statusLines(data({ mode: 'transfer', flight: { to: 'Yard', phase: 'hold', wait: 9, remaining: 60, pct: 0 } }))).toContain('BURN IN 9 S');
    expect(modeLabel('unknown')).toBe('NO FIX');
  });

  it('names the mode by what placed the far view\'s viewer', () => {
    const at = (viewerFrom: 'transfer' | 'free' | 'adrift' | 'station') => ({ mode: 'planet' as const, viewerFrom });
    expect(modeFor(null, null, false, false)).toBe('unknown');
    expect(modeFor({ mode: 'sun' }, null, false, true)).toBe('interplanetary');
    // A free-flight record the far view did not fly (a module bolted in
    // since) is no free flight.
    expect(modeFor(at('station'), { status: 'free-flight' }, false, true)).toBe('station');
    expect(modeFor(at('free'), { status: 'free-flight' }, true, false)).toBe('free');
    expect(modeFor(at('transfer'), { status: 'in-flight' }, true, false)).toBe('transfer');
    expect(modeFor(at('adrift'), { status: 'redocking' }, true, false)).toBe('redocking');
    expect(modeFor(at('station'), { status: 'redocking' }, false, false)).toBe('docked');
    // At rest in open orbit, though its room is listed as a one-room station.
    expect(modeFor(at('adrift'), { status: 'docked' }, false, false)).toBe('orbit');
    expect(modeFor(at('station'), { status: 'docked' }, false, false)).toBe('docked');
    expect(modeFor(at('station'), null, false, true)).toBe('station');
  });

  it('runs its tapes on round steps around the value', () => {
    const ticks = tapeTicks(412, 10, 50, 2);
    expect(ticks[0].value).toBe(370);
    expect(ticks.at(-1)!.value).toBe(460);
    expect(ticks.every((t) => Math.abs(t.offset) <= 1)).toBe(true);
    expect(ticks.filter((t) => t.label).map((t) => t.value)).toEqual([380, 400, 420, 440, 460]);
    expect(tapeTicks(1, 0, 1)).toEqual([]);
    expect(tapeStep(100)).toBe(20);
    expect(tapeStep(1)).toBe(0.2);
  });

  it('labels the heading tape every ten degrees across north', () => {
    const ticks = headingTicks(355, 30);
    const labels = ticks.filter((t) => t.label).map((t) => t.label);
    expect(labels).toEqual(['33', '34', '35', '00', '01', '02']);
    expect(ticks.find((t) => t.deg === 0)!.offset).toBeCloseTo(5 / 30);
  });

  it('marks only inside the lenses, never in a corner the frame covers', () => {
    expect(inLenses(0, 0)).toBe(true);
    expect(inLenses(0.85, 0)).toBe(true);
    expect(inLenses(0, 0.78)).toBe(true);
    expect(inLenses(0.8, 0.7)).toBe(false);
    expect(inLenses(0.95, 0)).toBe(false);
    // Not behind the nose bridge, but beside it.
    expect(inLenses(0, -0.75)).toBe(false);
    expect(inLenses(0, -0.45)).toBe(true);
    expect(inLenses(0.35, -0.7)).toBe(true);
  });

  it('puts an off-screen caret on its ellipse', () => {
    const p = edgeCaret(100, 50, 40, 20, Math.PI);
    expect(p.x).toBeCloseTo(60);
    expect(p.y).toBeCloseTo(50);
  });
});

describe('wearing them', () => {
  it('is local and starts off', () => {
    expect(gogglesWorn()).toBe(false);
    setGogglesWorn(true);
    expect(gogglesWorn()).toBe(true);
    setGogglesWorn(false);
    expect(gogglesWorn()).toBe(false);
  });

  it("takes only the pair of the console they were put on at off its desk", () => {
    setGogglesWorn(true, 'helm-a');
    expect(gogglesWornFrom('helm-a')).toBe(true);
    expect(gogglesWornFrom('helm-b')).toBe(false);
    setGogglesWorn(false);
    expect(gogglesWornFrom('helm-a')).toBe(false);
    // From a helm with no known id, every pair counts as worn (as before).
    setGogglesWorn(true);
    expect(gogglesWornFrom('helm-b')).toBe(true);
    setGogglesWorn(false);
  });
});
