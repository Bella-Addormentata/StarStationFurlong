/**
 * 🛰️ A module's plated hull, drawn where octagonHull.ts's plain shell would
 * be: the same way round, with its windows, doors and cupolas in the same
 * places.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { CupolaWall } from './cupola';
import { bindDoorLayoutDoc, markDoorSetAuthoritative, type DoorWall } from './doorLayoutDoc';
import { bindDoorsDoc, writeDoorPairing } from './doorsDoc';
import { bindExteriorDoc, putOnHull } from './exteriorDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { SURFACES, computeOctagonProfile, middleOfSide, sectionToWorld } from './hullSection';
import { tankLine } from './hullFitting';
import { startTanksOff } from './hullJob';
import { FLAT_HIGH, WING_SIDES, panelReach, type HullPanel } from './hullPanel';
import { TANK_GAP, type HullTank } from './hullTank';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { mergedPieces } from './moduleBuildView';
import { barrelOf, bulkhead } from './moduleHullParts';
import { buildOctagonShell, type HullWindows } from './octagonHull';
import { atlasHulls, buildPlatedHull, ownModule, fittingAlone, type PlatedModule } from './platedHull';
import { atlasLayout, harvestIntoAtlas } from './stationAtlas';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
};
beforeEach(() => store.clear());

/** A room of each kind: square, long one way, long the other. */
const ROOMS = [{ halfX: 6, halfZ: 6 }, { halfX: 6, halfZ: 12 }, { halfX: 12, halfZ: 6 }];
const OUT: Record<DoorWall, THREE.Vector3> = {
  'x+': new THREE.Vector3(1, 0, 0), 'x-': new THREE.Vector3(-1, 0, 0), 'y+': new THREE.Vector3(0, 0, 1), 'y-': new THREE.Vector3(0, 0, -1),
};

function hull(m: Partial<PlatedModule>) {
  const shell = buildPlatedHull({ halfX: 6, halfZ: 6, cupolas: [], doors: [], ...m });
  shell.group.updateMatrixWorld(true);
  return shell;
}
const mesh = (group: THREE.Group, name: string) => group.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

/** What a ray meets first, coming from `far` metres out at `point`. */
function firstAt(group: THREE.Group, point: THREE.Vector3, out: THREE.Vector3, far = 5) {
  return new THREE.Raycaster(point.clone().addScaledVector(out, far), out.clone().negate()).intersectObject(group, true)[0];
}

describe('the plated hull of a module', () => {
  it('lies the way the room does', () => {
    for (const room of ROOMS) {
      const size = boxOf(mesh(hull(room).group, 'plated-hull')).getSize(new THREE.Vector3());
      // A bellows stands 1.8 m off each end, a box or a lamp less off a side.
      expect(size.x).toBeGreaterThanOrEqual(2 * room.halfX);
      expect(size.x).toBeLessThan(2 * room.halfX + 4);
      expect(size.z).toBeGreaterThanOrEqual(2 * room.halfZ);
      expect(size.z).toBeLessThan(2 * room.halfZ + 4);
    }
  });

  it('has its windows where the plain hull has them', () => {
    const pane = (along: number, across: number) => [{ along, across, w: 1.6, h: 1.4, r: 0.2 }];
    const windows: HullWindows = {
      'wall-neg': pane(3, 1.8), 'roof-neg': pane(-3, 1.6), ridge: pane(2, 2.4), 'roof-pos': pane(1, 1.6), 'wall-pos': pane(-2, 1.8), 'basement-pos': pane(3, 1.5),
    };
    for (const room of ROOMS) {
      const plain = buildOctagonShell(room, {}, windows).group;
      const plated = hull({ ...room, windows }).group;
      const panes = plain.children.filter((c) => c.name === 'octagon-shell-window-glass');
      expect(panes).toHaveLength(6);
      for (const glass of panes) {
        const middle = boxOf(glass).getCenter(new THREE.Vector3());
        const out = middle.clone().sub(new THREE.Vector3(0, 2, 0)).setComponent(room.halfX > room.halfZ ? 0 : 2, 0).normalize();
        const normal = firstAt(plain, middle, out).normal!;
        const way = normal.dot(out) < 0 ? normal.clone().negate() : normal;
        const hit = firstAt(plated, middle, way);
        expect(hit.object.name).toBe('plated-hull-glow');
        expect(hit.point.distanceTo(middle)).toBeLessThan(0.2);
        // …and past its edge the plates go on.
        const beside = middle.clone().setComponent(room.halfX > room.halfZ ? 0 : 2, middle.getComponent(room.halfX > room.halfZ ? 0 : 2) + 1.1);
        expect(firstAt(plated, beside, way).object.name).toBe('plated-hull');
      }
    }
  });

  it('has a collar at each door in use, on any wall', () => {
    for (const room of ROOMS) {
      for (const wall of ['x+', 'x-', 'y+', 'y-'] as const) {
        const { group } = hull({ ...room, doors: [{ wall, lateral: 1.5 }] });
        const out = OUT[wall];
        /** How far off the wall the hull stands, `lateral` along it. */
        const off = (lateral: number) => {
          const half = out.x !== 0 ? room.halfX : room.halfZ;
          const point = out.clone().multiplyScalar(half).add(new THREE.Vector3(out.x !== 0 ? 0 : lateral, 3.7, out.x !== 0 ? lateral : 0));
          return firstAt(group, point, out).point.sub(point).dot(out);
        };
        // The collar is four metres wide and stands a little proud.
        expect(off(1.5 - 1.9)).toBeCloseTo(0.1);
        expect(off(1.5 + 1.9)).toBeCloseTo(0.1);
        expect(off(1.5 + 2.1)).not.toBeCloseTo(0.1);
        expect(off(1.5 - 2.1)).not.toBeCloseTo(0.1);
      }
    }
  });

  describe('with fuel tanks on its outside', () => {
    const tank = (side: HullTank['side'], over: Partial<HullTank> = {}): HullTank => ({ side, across: 3, long: 8, along: 0, ...over });
    /** The middle of a side of this room's module, `along` it, and the way out of it. */
    const sideAt = (room: typeof ROOMS[number], side: HullTank['side'], along: number) => {
      const profile = computeOctagonProfile(room);
      const { at, out } = middleOfSide(profile, side);
      const inRoom = (a: number, y: number, b: number) => (profile.narrowAxis === 'x' ? new THREE.Vector3(a, y, b) : new THREE.Vector3(b, y, a));
      return { at: inRoom(at.a, at.y, along), out: inRoom(out.a, out.y, 0) };
    };

    it('has them where the rules do, on every side', () => {
      for (const room of ROOMS) {
        const long = Math.max(room.halfX, room.halfZ);
        const { group } = hull({ ...room, outside: SURFACES.map((side) => tank(side, { along: 4 - long })) });
        for (const side of SURFACES) {
          const { at, out } = sideAt(room, side, 4 - long);
          const hit = firstAt(group, at, out, 9);
          // Under a strap or its foil, a tank's thickness off the plates.
          expect(hit.point.sub(at).dot(out), side).toBeGreaterThan(TANK_GAP + 2.9);
          const past = sideAt(room, side, 4 - long + 4.6);
          expect(firstAt(group, past.at, out, 9).point.sub(past.at).dot(out), side).toBeLessThan(1);
        }
      }
    });

    it('leaves the room under them free, and under those the robots have in hand', () => {
      for (const over of [{ outside: [tank('ridge'), tank('wall-pos')] }, { inHand: [tank('ridge'), tank('wall-pos')] }]) {
        for (const room of ROOMS) {
          const { group } = hull({ ...room, ...over });
          for (const side of ['ridge', 'wall-pos'] as const) {
            for (const along of [-3, -1.5, 0.4, 2, 3.4]) {
              const { at, out } = sideAt(room, side, along);
              // From between the tank and the plates, or from where it will be.
              const hit = firstAt(group, at, out, 'outside' in over ? 0.11 : 3);
              expect(Math.abs(hit.point.sub(at).dot(out)), `${side} at ${along}`).toBeLessThan(0.105);
            }
          }
        }
      }
    });

    it('draws one by itself in the same place', () => {
      for (const room of ROOMS) {
        const one = tank('roof-pos', { along: 1 });
        const { group, dispose } = fittingAlone(room, [], one);
        const { from, to, r } = tankLine(computeOctagonProfile(room), one);
        const box = boxOf(group);
        const middle = new THREE.Vector3((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
        expect(box.containsPoint(middle)).toBe(true);
        for (const out of [new THREE.Vector3(0, 1, 0), sideAt(room, 'wall-pos', 0).out]) {
          expect(box.max.dot(out) - middle.dot(out)).toBeCloseTo(r, 0);
        }
        dispose();
        expect(group.children).toHaveLength(1);
      }
    });
  });

  describe('with solar panels on its outside', () => {
    const flat = (side: HullPanel['side'], along = 0): HullPanel => ({ kind: 'flat', side, wide: 3, long: 6, along });
    const wing = (side: HullPanel['side'], along = 0): HullPanel => ({ kind: 'wing', side, wide: 6, long: 12, along });
    /** Out from the middle of a side, `along` it and `aside`. */
    const from = (room: typeof ROOMS[number], side: HullPanel['side'], along: number, off: number) => {
      const profile = computeOctagonProfile(room);
      const { at, out } = middleOfSide(profile, side);
      const { x, y, z } = sectionToWorld(profile.narrowAxis, at.a + out.a * off, at.y + out.y * off, along);
      const way = sectionToWorld(profile.narrowAxis, out.a, out.y, 0);
      return { at: new THREE.Vector3(x, y, z), out: new THREE.Vector3(way.x, way.y, way.z) };
    };

    it('has them where the rules do, on every side, and the hull bare under them', () => {
      for (const room of ROOMS) {
        const along = Math.max(room.halfX, room.halfZ) - 3;
        const { group } = hull({ ...room, outside: SURFACES.map((side) => flat(side, -along)) });
        for (const side of SURFACES) {
          const { at, out } = from(room, side, -along, 0);
          const off = firstAt(group, at, out, 9).point.sub(at).dot(out);
          expect(off, side).toBeGreaterThan(FLAT_HIGH);
          expect(off, side).toBeLessThan(panelReach(flat(side)));
          const under = from(room, side, -along + 0.7, 0);
          expect(Math.abs(firstAt(group, under.at, out, 0.3).point.sub(under.at).dot(out)), side).toBeLessThan(0.105);
        }
      }
    });

    it('has the sheets of a wing out from the hull, on both sides of its boom, and nothing under them', () => {
      for (const room of ROOMS) {
        for (const inHand of [false, true]) {
          const wings = WING_SIDES.map((side) => wing(side));
          const { group } = hull({ ...room, ...(inHand ? { inHand: wings } : { outside: wings }) });
          group.updateMatrixWorld(true);
          for (const side of WING_SIDES) {
            const cells = [-1.8, 1.8].map((along) => {
              const { at, out } = from(room, side, along, 9);
              // Across the sheet, from its face.
              const across = new THREE.Vector3(...(computeOctagonProfile(room).narrowAxis === 'x' ? [0, 0, 1] : [1, 0, 0]) as [number, number, number]).cross(out);
              return new THREE.Raycaster(at.clone().addScaledVector(across, 2), across.clone().negate(), 0, 4).intersectObject(group, true).length > 0;
            });
            expect(cells, side).toEqual([!inHand, !inHand]);
          }
        }
      }
    });
  });

  it('keeps the glass of its cupolas', () => {
    const cases: Array<[typeof ROOMS[number], CupolaWall[]]> = [[ROOMS[1], ['y+']], [ROOMS[1], ['y-', 'y+']], [ROOMS[2], ['x-']], [ROOMS[2], ['x-', 'x+']]];
    for (const [room, cupolas] of cases) {
      const plain = new THREE.Box3();
      for (const c of buildOctagonShell(room, {}, {}, cupolas).group.children) if (c.name === 'octagon-shell-cupola-glass') plain.union(boxOf(c));
      const { group } = hull({ ...room, cupolas });
      const glass = boxOf(mesh(group, 'plated-hull-glass'));
      expect(glass.min.distanceTo(plain.min)).toBeLessThan(1e-3);
      expect(glass.max.distanceTo(plain.max)).toBeLessThan(1e-3);
    }
    expect(mesh(hull({}).group, 'plated-hull-glass')).toBeUndefined();
  });

  it('comes apart in an end cap and all the rest', () => {
    const corners = (group: THREE.Group) => group.children.reduce((n, c) => n + (c as THREE.Mesh).geometry.getAttribute('position').count, 0);
    const windows: HullWindows = { 'roof-neg': [{ along: 0, across: 1.6, w: 1.6, h: 1.4, r: 0.2 }] };
    for (const room of ROOMS) {
      const ends: readonly DoorWall[] = room.halfX > room.halfZ ? ['x-', 'x+'] : ['y-', 'y+'];
      const sides: readonly DoorWall[] = room.halfX > room.halfZ ? ['y-'] : ['x-'];
      const doors = [...ends, ...sides].map((wall) => ({ wall, lateral: 0 }));
      for (const cupolas of [[], [ends[1] as CupolaWall]]) {
        // A tank to within two metres of either end: antennas make room for it.
        const whole = { ...room, cupolas, doors, windows, outside: [{ side: 'ridge', across: 3, long: 8, along: 0 } as const] };
        for (const end of ends) {
          const [cap, rest] = [hull({ ...whole, off: { end, cap: true } }).group, hull({ ...whole, off: { end, cap: false, less: 0 } }).group];
          const shut = mergedPieces(bulkhead(barrelOf(Math.min(room.halfX, room.halfZ), Math.max(room.halfX, room.halfZ)), 1)).steel.getAttribute('position').count;
          expect(corners(cap) + corners(rest)).toBe(corners(hull(whole).group) + shut);
          // Nobody looks into the module through the end that is open.
          const middle = OUT[end].clone().multiplyScalar(Math.max(room.halfX, room.halfZ) - 1).setY(2);
          const deep = (point: THREE.Vector3) => firstAt(rest, point, OUT[end], 9).point.dot(OUT[end]);
          for (const side of [-0.7, 0, 0.7]) {
            const aside = new THREE.Vector3(OUT[end].z, 0, OUT[end].x).multiplyScalar(side * Math.min(room.halfX, room.halfZ));
            expect(deep(middle.clone().add(aside))).toBeGreaterThan(Math.max(room.halfX, room.halfZ) - 2.6);
          }
          // The cap is at its own end; the rest reaches to it, or less far.
          const outermost = (group: THREE.Group) => {
            const box = boxOf(group);
            return Math.max(box.min.dot(OUT[end]), box.max.dot(OUT[end]));
          };
          const half = Math.max(room.halfX, room.halfZ);
          const innermost = Math.min(boxOf(cap).min.dot(OUT[end]), boxOf(cap).max.dot(OUT[end]));
          expect(innermost).toBeGreaterThan(half - 2.6);
          const [long, shorter] = [0, 1].map((less) => hull({ ...whole, outside: [], off: { end, cap: false, less } }).group);
          expect(outermost(long) - outermost(shorter)).toBeCloseTo(1, 1);
        }
      }
    }
  });

  it('is drawn once for modules alike, and fades one at a time', () => {
    const [a, b, other] = [hull({ doors: [{ wall: 'x-', lateral: 0 }] }), hull({ doors: [{ wall: 'x-', lateral: 0 }] }), hull({})].map((s) => ({ ...s, steel: mesh(s.group, 'plated-hull') }));
    expect(b.steel.geometry).toBe(a.steel.geometry);
    expect(other.steel.geometry).not.toBe(a.steel.geometry);
    expect(b.steel.material).not.toBe(a.steel.material);
    let gone = 0;
    a.steel.geometry.addEventListener('dispose', () => { gone++; });
    a.steel.material.addEventListener('dispose', () => { gone += 10; });
    a.dispose();
    expect(gone).toBe(10); // its paint; b still needs the plates
    expect(a.group.children).toEqual([]);
    expect(b.group.children.length).toBeGreaterThan(0);
  });
});

describe("the hull of this room's own module", () => {
  it('has a collar at each joined door, in a room from before doors had records too', () => {
    const doc = new Y.Doc();
    for (const bind of [bindFloorPlan, bindDoorsDoc, bindDoorLayoutDoc]) bind(doc);
    writeDoorPairing('east', 'ssf://room#room=shed');
    expect(ownModule().doors).toEqual([{ wall: 'x+', lateral: 0 }]);
    // An empty set of records that says so is a room without doors.
    markDoorSetAuthoritative();
    expect(ownModule().doors).toEqual([]);
  });

  it('has the tanks that stand, and leaves out those the robots are taking off', () => {
    const doc = new Y.Doc();
    for (const bind of [bindFloorPlan, bindDoorsDoc, bindDoorLayoutDoc, bindExteriorDoc, bindModuleBuildDoc]) bind(doc);
    const tank = (side: HullTank['side']) => ({ side, across: 3, long: 12, along: 0 });
    for (const side of ['ridge', 'roof-pos', 'floor'] as const) putOnHull(doc, { ...tank(side), took: noMaterials(), job: 'home@1' });
    expect(ownModule()).toMatchObject({ outside: [tank('ridge'), tank('roof-pos'), tank('floor')], inHand: [] });
    expect(startTanksOff('home', ['ridge', 'roof-pos'])).toBeNull();
    expect(ownModule()).toMatchObject({ outside: [tank('floor')], inHand: [tank('ridge'), tank('roof-pos')] });
    // One that another player's game puts in the place of one is not coming off.
    putOnHull(doc, { ...tank('ridge'), took: noMaterials(), job: 'home@2' });
    expect(ownModule()).toMatchObject({ outside: [tank('ridge'), tank('floor')], inHand: [tank('roof-pos')] });
  });
});

describe('the hulls of the other modules', () => {
  it('are plated too, at their own size, with a collar where they join', () => {
    const seed = (id: string) => `ssf://room#room=${id}`;
    harvestIntoAtlas({
      roomId: 'long', name: 'LONG', dims: { cols: 2, rows: 4 },
      doors: [{ doorId: 'd:2', targetSeed: seed('home'), farDoor: 'west', farWall: 'x-', farLateral: 0, wall: 'x+', lateral: 5 }],
    });
    harvestIntoAtlas({
      roomId: 'home', name: 'HOME', dims: { cols: 2, rows: 2 }, tanks: [{ side: 'ridge', across: 4.5, long: 12, along: 0 }],
      panels: [{ side: 'floor', kind: 'wing', wide: 6, long: 12, along: 0 }],
      doors: [
        { doorId: 'east', targetSeed: seed('new'), farDoor: 'd:1', farWall: 'x-', farLateral: 0, wall: 'x+', lateral: 0 },
        { doorId: 'west', targetSeed: seed('long'), farDoor: 'd:2', farWall: 'x+', farLateral: 5, wall: 'x-', lateral: 0 },
      ],
    });
    const hullOf = atlasHulls();
    const hulls = new Map(atlasLayout('home', 8).map((pose) => [pose.roomId, hullOf(pose).group]));
    expect([...hulls.values()].map((group) => group.name)).toEqual(['platedHull', 'platedHull']);
    expect(boxOf(mesh(hulls.get('long')!, 'plated-hull')).getSize(new THREE.Vector3()).z).toBeGreaterThan(24);
    // …with the fuel tanks and the solar panels on it, seen from another room of the station.
    const seen = atlasLayout('long', 8).find(({ roomId }) => roomId === 'home')!;
    expect(boxOf(hullOf(seen).group).max.y).toBeGreaterThan(computeOctagonProfile({ halfX: 6, halfZ: 6 }).ridgeY + 4.5);
    expect(boxOf(hullOf(seen).group).min.y).toBeLessThan(-14);
    // Nobody has been in the new module: its collar is where home says it joins.
    const group = hulls.get('new')!;
    group.updateMatrixWorld(true);
    const collar = firstAt(group, new THREE.Vector3(-6, 3.7, 1.9), OUT['x-']);
    expect(collar.point.x).toBeCloseTo(-6.1);
  });
});
