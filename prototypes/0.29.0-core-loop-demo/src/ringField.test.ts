// ringField.ts tests: the rocks stand around a ship at the Ring and nowhere
// else, with what is dug and who is digging.

import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { ON_TTL_MS, bindOreDoc } from './oreDoc';
import { ringAhead, ringField, tickRingField } from './ringField';
import { ringDay } from './ringRocks';
import { bindRobotDigDoc, robotsDigging, tendRobotDig } from './robotDigDoc';
import { bindRobotDoc, writeRobotConfig } from './robotDoc';
import { RING_APPROACH_MS, RING_TRAVEL_MS } from './silentRing';
import type { FlightRecord } from './shipDoc';
import { ringAt } from './stations';

vi.mock('./exteriorView', () => ({ frameRingField: () => {} }));
vi.mock('./identity', () => ({ getPlayerId: () => 'me' }));

const RING = ringAt('planet-sovereign');
/** Noon of a day at the Ring. */
const NOON = 20810 * 86_400_000 + 43_200_000;
const HOME: FlightRecord = { status: 'docked', locationId: 'furlong-station' };
const THERE: FlightRecord = { status: 'docked', locationId: RING };

let scene: THREE.Scene;
let planet: THREE.Object3D;
let doc: Y.Doc;
let now = NOON;

/** `n` frames, a sixtieth apart, the first `after` ms on. */
function frames(flight: FlightRecord, n = 10, after = 1000): void {
  now += after;
  for (let i = 0; i < n; i++) tickRingField(scene, () => flight, (now += 1000 / 60));
}

beforeEach(() => {
  now += 1000;
  scene = new THREE.Scene();
  planet = new THREE.Object3D();
  planet.name = 'ambientPlanet';
  scene.add(planet);
  doc = new Y.Doc();
  for (const bind of [bindRobotDoc, bindOreDoc, bindRobotDigDoc]) bind(doc);
});
afterEach(() => frames(HOME));

const drones = (): THREE.Object3D[] => {
  const out: THREE.Object3D[] = [];
  scene.traverse((o) => { if (o.name === 'cutterDrone') out.push(o); });
  return out;
};
const nearest = (): number => Math.min(...ringField()!.models.map((m) => m.group.position.length()));

describe('the rocks around a ship', () => {
  it('are there at the Ring, a rock a frame, and nowhere else', () => {
    frames(HOME);
    expect(ringField()).toBeNull();
    expect(ringAhead()).toBe(false);
    frames(THERE, 3);
    expect(ringField()!.models).toHaveLength(3);
    expect(ringField()!.settled).toBe(false);
    frames(THERE, 3);
    expect(ringField()).toMatchObject({ settled: true, day: ringDay(now) });
    expect(ringAhead()).toBe(true);
    expect(planet.scale.x).toBeLessThan(0.01);
    frames(HOME);
    expect(ringField()).toBeNull();
    expect(scene.children).toEqual([planet]);
    expect(planet.scale.x).toBe(1);
  });

  it('close in as it arrives, and draw off as it leaves', () => {
    const out: FlightRecord = { status: 'in-flight', locationId: 'furlong-station', destinationId: RING, departedAt: now, etaAt: now + RING_TRAVEL_MS };
    frames(out);
    expect(ringField()).toBeNull();
    expect(ringAhead()).toBe(true);
    now = out.etaAt! - RING_APPROACH_MS / 2;
    frames(out, 10, 0);
    expect(ringField()!.settled).toBe(false);
    const coming = nearest();
    now = out.etaAt!;
    frames(out);
    expect(ringField()!.settled).toBe(true);
    const there = nearest();
    expect(coming).toBeGreaterThan(2 * there);

    const home: FlightRecord = { ...out, locationId: RING, destinationId: 'furlong-station', departedAt: now, etaAt: now + RING_TRAVEL_MS };
    frames(home, 10, RING_APPROACH_MS / 2);
    expect(ringAhead()).toBe(false);
    expect(ringField()!.settled).toBe(false);
    expect(nearest()).toBeGreaterThan(2 * there);
    frames(home, 10, RING_APPROACH_MS);
    expect(ringField()).toBeNull();
  });

  it('are new ones after midnight UTC, closing in while the ship waits', () => {
    frames(THERE);
    const { day, models } = ringField()!;
    const there = nearest();
    now = (day + 1) * 86_400_000;
    frames(THERE, 10, 0);
    expect(ringField()!.day).toBe(day + 1);
    expect(ringField()!.settled).toBe(false);
    expect(ringField()!.models[0]).not.toBe(models[0]);
    expect(nearest()).toBeGreaterThan(5 * there);
    frames(THERE, 10, 9000);
    expect(ringField()!.settled).toBe(true);
    now = NOON;
  });

  it('show what anyone aboard dug, as it is dug', () => {
    frames(THERE);
    const { day, models } = ringField()!;
    const seam = models[1].rock.seams[2];
    const shown = vi.spyOn(models[1], 'setGone');
    doc.getMap('oreDig').set(`d${day}:ben:1`, { v: 1, at: now, n: { [seam.id]: 2 } });
    // The cutter reads it before the next frame.
    expect(ringField()!.dug().get(seam.id)).toBe(2);
    frames(THERE, 1);
    expect(shown).toHaveBeenCalledWith(2, 2);
  });

  it('have a drone at the seam another player cuts, for as long as they do, and none for this player', () => {
    frames(THERE);
    const { day, models } = ringField()!;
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
    const { models } = ringField()!;
    for (const id of ['a', 'b']) {
      doc.getMap('furniture').set(id, { kind: 'charging-dock', x: 0, z: 0, rot: 0, movable: true });
      writeRobotConfig(id, { routine: 'dig' });
    }
    tendRobotDig({}, now);
    frames(THERE, 1);
    const seams = [...robotsDigging(now).values()];
    const rockOf = (seam: string) => models[Number(seam.split(':')[0])].group;
    expect(new Set(seams).size).toBe(2);
    expect(drones().map((d) => d.parent).sort()).toEqual(seams.map(rockOf).sort());
    expect(ringField()!.dug().size).toBe(0);
    frames(THERE, 1, 3 * 60_000);
    expect(ringField()!.dug()).toEqual(new Map(seams.map((s) => [s, 3])));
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
