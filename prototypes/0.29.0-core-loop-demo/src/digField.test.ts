// digField.ts tests: the rocks stand around a ship at the Ring, on the ground
// under one on the moon, and nowhere else, with what is dug and who is digging.

import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { ON_TTL_MS, bindOreDoc } from './oreDoc';
import { digField, siteAhead, tickDigField } from './digField';
import { bindFloorPlan, writeRoomDims } from './floorPlanDoc';
import { rockDay } from './oreRocks';
import { bindRobotDigDoc, robotsDigging, tendRobotDig } from './robotDigDoc';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import { APPROACH_MS, SITES } from './digSites';
import type { FlightRecord } from './shipDoc';
import { siteAt } from './stations';

vi.mock('./exteriorView', () => ({ frameDigField: () => {} }));
vi.mock('./identity', () => ({ getPlayerId: () => 'me' }));

const [RING, MOON] = (['ring', 'moon'] as const).map((site) => siteAt(site, 'planet-sovereign'));
const { travelMs } = SITES.ring;
/** Noon of some day. */
const NOON = 20810 * 86_400_000 + 43_200_000;
const HOME: FlightRecord = { status: 'docked', locationId: 'furlong-station' };
const THERE: FlightRecord = { status: 'docked', locationId: RING };
const LANDED: FlightRecord = { status: 'docked', locationId: MOON };

let scene: THREE.Scene;
let planet: THREE.Object3D;
let doc: Y.Doc;
let now = NOON;

/** `n` frames, a sixtieth apart, the first `after` ms on. */
function frames(flight: FlightRecord, n = 10, after = 1000): void {
  now += after;
  for (let i = 0; i < n; i++) tickDigField(scene, () => flight, (now += 1000 / 60));
}

beforeEach(() => {
  now += 1000;
  scene = new THREE.Scene();
  planet = new THREE.Object3D();
  planet.name = 'ambientPlanet';
  scene.add(planet);
  doc = new Y.Doc();
  for (const bind of [bindRobotDoc, bindOreDoc, bindRobotDigDoc, bindFloorPlan]) bind(doc);
});
afterEach(() => frames(HOME));

const drones = (): THREE.Object3D[] => {
  const out: THREE.Object3D[] = [];
  scene.traverse((o) => { if (o.name === 'cutterDrone') out.push(o); });
  return out;
};
const nearest = (): number => Math.min(...digField()!.models.map((m) => m.group.position.length()));

describe('the rocks around a ship', () => {
  it('are there at the Ring, a rock a frame, and nowhere else', () => {
    frames(HOME);
    expect(digField()).toBeNull();
    expect(siteAhead()).toBeNull();
    frames(THERE, 3);
    expect(digField()!.models).toHaveLength(3);
    expect(digField()!.settled).toBe(false);
    frames(THERE, 3);
    expect(digField()).toMatchObject({ settled: true, day: rockDay(now), site: 'ring' });
    expect(siteAhead()).toBe('ring');
    expect(planet.scale.x).toBeLessThan(0.01);
    frames(HOME);
    expect(digField()).toBeNull();
    expect(scene.children).toEqual([planet]);
    expect(planet.scale.x).toBe(1);
  });

  it('close in as it arrives, and draw off as it leaves', () => {
    const out: FlightRecord = { status: 'in-flight', locationId: 'furlong-station', destinationId: RING, departedAt: now, etaAt: now + travelMs };
    frames(out);
    expect(digField()).toBeNull();
    expect(siteAhead()).toBe('ring');
    now = out.etaAt! - APPROACH_MS / 2;
    frames(out, 10, 0);
    expect(digField()!.settled).toBe(false);
    const coming = nearest();
    now = out.etaAt!;
    frames(out);
    expect(digField()!.settled).toBe(true);
    const there = nearest();
    expect(coming).toBeGreaterThan(2 * there);

    const home: FlightRecord = { ...out, locationId: RING, destinationId: 'furlong-station', departedAt: now, etaAt: now + travelMs };
    frames(home, 10, APPROACH_MS / 2);
    expect(siteAhead()).toBeNull();
    expect(digField()!.settled).toBe(false);
    expect(nearest()).toBeGreaterThan(2 * there);
    frames(home, 10, APPROACH_MS);
    expect(digField()).toBeNull();
  });

  it('are new ones after midnight UTC, closing in while the ship waits', () => {
    frames(THERE);
    const { day, models } = digField()!;
    const there = nearest();
    now = (day + 1) * 86_400_000;
    frames(THERE, 10, 0);
    expect(digField()!.day).toBe(day + 1);
    expect(digField()!.settled).toBe(false);
    expect(digField()!.models[0]).not.toBe(models[0]);
    expect(nearest()).toBeGreaterThan(5 * there);
    frames(THERE, 10, 9000);
    expect(digField()!.settled).toBe(true);
    now = NOON;
  });

  it('stand on the ground on the moon, with the ship on its legs over it and the planet in the sky', () => {
    const named = (name: string) => scene.getObjectByName(name);
    frames(LANDED);
    expect(siteAhead()).toBe('moon');
    expect(digField()).toMatchObject({ site: 'moon', settled: true });
    scene.updateMatrixWorld(true);
    const sight = new THREE.Raycaster();
    /** How high the ground is at a place. */
    const groundAt = (x: number, z: number): number => {
      sight.set(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
      return sight.intersectObject(named('moonDust')!)[0].point.y;
    };
    // The feet are on the ground, a good way under the floor.
    const feet = new THREE.Box3().setFromObject(named('landingLegs')!);
    expect(feet.min.y).toBeLessThan(-3);
    expect(feet.min.y).toBeCloseTo(groundAt(0, 0), 1);
    // Every rock is sunk in it all the way round, but not up to its middle.
    for (const { rock, group, body } of digField()!.models) {
      const { min } = new THREE.Box3().setFromObject(body);
      for (let turn = 0; turn < 2 * Math.PI; turn += Math.PI / 4) {
        const y = groundAt(group.position.x + rock.radius * Math.cos(turn), group.position.z + rock.radius * Math.sin(turn));
        expect(y).toBeGreaterThan(min.y);
        expect(y).toBeLessThan(group.position.y + 1.5);
      }
    }
    expect(named('planetInSky')!.position.length()).toBeGreaterThan(200);
    frames(HOME);
    expect([digField(), scene.children]).toEqual([null, [planet]]);
  });

  it('are on a small moon far below as the ship comes down, which grows until it stands on it', () => {
    const { travelMs: ms } = SITES.moon;
    const out: FlightRecord = { status: 'in-flight', locationId: 'furlong-station', destinationId: MOON, departedAt: now, etaAt: now + ms };
    const seen = [0.9, 0.5, 0.2, 0].map((left) => {
      now = out.etaAt! - left * APPROACH_MS;
      frames(out, 10, 0);
      scene.updateMatrixWorld(true);
      const ball = new THREE.Box3().setFromObject(scene.getObjectByName('moonGround')!);
      return { wide: ball.max.x - ball.min.x, top: ball.max.y, legs: scene.getObjectByName('landingLegs')!.visible, settled: digField()!.settled };
    });
    expect(seen.map((s) => s.wide)).toEqual(seen.map((s) => s.wide).sort((a, b) => a - b));
    expect(seen[0].wide).toBeLessThan(100);
    expect(seen[3].wide).toBeGreaterThan(2900);
    expect(seen.map((s) => s.top)).toEqual(seen.map((s) => s.top).sort((a, b) => a - b));
    expect(seen.map((s) => [s.legs, s.settled])).toEqual([[false, false], [false, false], [true, false], [true, true]]);
  });

  it('come up out of the ground of the moon after midnight UTC, and the ground stays', () => {
    frames(LANDED);
    const ground = scene.getObjectByName('moonGround');
    const { day } = digField()!;
    const there = digField()!.models.map((m) => m.group.position.y);
    now = (day + 1) * 86_400_000;
    frames(LANDED, 10, 0);
    expect(digField()).toMatchObject({ day: day + 1, settled: false });
    expect(Math.max(...digField()!.models.map((m) => m.group.position.y))).toBeLessThan(Math.min(...there) - 5);
    frames(LANDED, 10, 9000);
    expect(digField()!.settled).toBe(true);
    expect(scene.getObjectByName('moonGround')).toBe(ground);
    now = NOON;
  });

  it('have other ground under them once the hull has grown', () => {
    frames(LANDED);
    const ground = scene.getObjectByName('moonGround');
    frames(LANDED);
    expect(scene.getObjectByName('moonGround')).toBe(ground);
    writeRoomDims(2, 4);
    frames(LANDED);
    expect(scene.getObjectByName('moonGround')).not.toBe(ground);
    expect(ground!.parent).toBeNull();
  });

  it('show what anyone aboard dug, as it is dug', () => {
    frames(THERE);
    const { day, models } = digField()!;
    const seam = models[1].rock.seams[2];
    const shown = vi.spyOn(models[1], 'setGone');
    doc.getMap('oreDig').set(`d${day}:ben:1`, { v: 1, at: now, n: { [seam.id]: 2 } });
    // The cutter reads it before the next frame.
    expect(digField()!.dug().get(seam.id)).toBe(2);
    frames(THERE, 1);
    expect(shown).toHaveBeenCalledWith(2, 2);
  });

  it('have a drone at the seam another player cuts, for as long as they do, and none for this player', () => {
    frames(THERE);
    const { day, models } = digField()!;
    const cut = (player: string, on?: string) => doc.getMap('oreDig').set(`d${day}:${player}:1`, { v: 1, at: now, ...(on ? { on } : {}), n: {} });
    cut('me', '0:0');
    cut('ben', '3:1');
    frames(THERE, 1);
    expect(drones()).toHaveLength(1);
    expect(drones()[0].parent).toBe(models[3].group);
    expect(drones()[0].position.length()).toBeGreaterThan(models[3].rock.radius);
    cut('ben', '4:0');
    frames(THERE, 1);
    expect(drones().map((d) => d.parent)).toEqual([models[4].group]);
    frames(THERE, 1, ON_TTL_MS + 1000); // gone quiet
    expect(drones()).toEqual([]);
    cut('ben', '4:0');
    frames(THERE, 1);
    expect(drones()).toHaveLength(1);
    cut('ben');
    frames(THERE, 1);
    expect(drones()).toEqual([]);
  });

  it('show what the robots dig as the minutes go by, each with a drone of its own', () => {
    frames(THERE);
    const { models } = digField()!;
    for (const id of ['a', 'b']) {
      doc.getMap('furniture').set(id, { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
      writeRobotConfig(id, { routine: 'dig' });
    }
    tendRobotDig({ site: 'ring' }, now);
    frames(THERE, 1);
    const seams = [...robotsDigging(now).values()];
    const rockOf = (seam: string) => models[Number(seam.split(':')[0])].group;
    expect(new Set(seams).size).toBe(2);
    expect(drones().map((d) => d.parent).sort()).toEqual(seams.map(rockOf).sort());
    expect(digField()!.dug().size).toBe(0);
    frames(THERE, 1, 3 * 60_000);
    expect(digField()!.dug()).toEqual(new Map(seams.map((s) => [s, 3])));
    // Each goes on to another seam once its own is dug out.
    frames(THERE, 1, 13 * 60_000);
    const after = [...robotsDigging(now).values()];
    expect(after.some((s) => seams.includes(s))).toBe(false);
    expect(drones().map((d) => d.parent).sort()).toEqual(after.map(rockOf).sort());
    tendRobotDig(null, now);
    frames(THERE, 1);
    expect(drones()).toEqual([]);
  });
});
