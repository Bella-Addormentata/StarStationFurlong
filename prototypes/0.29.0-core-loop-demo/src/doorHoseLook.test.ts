/** 🔗 The hoses along the station's tubes, as they are drawn outside, and the ones of the docking ports (doorHoseLook.ts). */
import { beforeEach, expect, it } from 'vitest';
import * as THREE from 'three';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

import { dockChain } from './adapter';
import { DoorHosesLook, doorHoses } from './doorHoseLook';
import { buildDoorPairing } from './doorsDoc';
import { passTo } from './gasCanTestKit';
import { bareDoor, doorHoseId, type HoseWord } from './hoseLine';
import { harvestIntoAtlas, type AtlasPose } from './stationAtlas';

const dims = { cols: 1, rows: 1 };
const door = (doorId: string, wall: string, to: string, farDoor: string, isDock = false) =>
  ({ doorId, wall, lateral: 0, targetSeed: buildDoorPairing(passTo(to)).connectedRoomAddress, farDoor, transient: isDock, ...(isDock && { segments: dockChain() }) }) as never;
/** hub and lab side by side, and a ship at the hub's other door. */
function station(hoses: HoseWord[] = [], ship = true): void {
  harvestIntoAtlas({ roomId: 'hub', name: 'Hub', dims, hoses, doors: [door('east', 'x+', 'lab', 'west'), ...(ship ? [door('west', 'x-', 'ship', 'east', true)] : [])] });
  harvestIntoAtlas({ roomId: 'lab', name: 'Lab', dims, doors: [door('west', 'x-', 'hub', 'east')] });
  harvestIntoAtlas({ roomId: 'ship', name: 'Ship', dims, doors: ship ? [door('east', 'x+', 'hub', 'west', true)] : [] });
}
// (Each module is 6 m across, and 3.2 m from the next.)
const poses = [{ roomId: 'lab', x: 9.2, z: 0, rotY: 0, dims }, { roomId: 'ship', x: -9.2, z: 0, rotY: 0, dims }] as AtlasPose[];
const all = (): ReturnType<typeof doorHoses> => doorHoses('hub', poses);

beforeEach(() => {
  store.clear();
  station();
});

it('goes from wall to wall beside each tube, clear of it, and from the gate to the ship', () => {
  const [lab, ship] = ['lab', 'ship'].map((room) => all().find(({ id }) => id === doorHoseId('hub', room))!);
  expect([all().length, lab.isDock, ship.isDock]).toEqual([2, false, true]);
  for (const { points } of [lab, ship]) {
    expect(points.every(({ y, z }) => y > 2.5 && Math.abs(z) >= 1.95 && Math.abs(z) < 2.5)).toBe(true);
    // (The one between the two modules may start at either.)
    expect([points[0], points.at(-1)!].map(({ x }) => Math.abs(x)).sort()).toEqual([expect.closeTo(3, 0), expect.closeTo(6.2, 0)]);
  }
  expect(ship.points.at(-1)!.x).toBeCloseTo(-6.2, 1);
  // Straight off the walls: what is on its ends sits on it.
  for (const { points } of [lab, ship]) {
    const line = new THREE.CatmullRomCurve3(points);
    for (const from of [0, 1]) expect(Math.abs(line.getPointAt(Math.abs(from - 0.7 / line.getLength())).z - line.getPointAt(from).z)).toBeLessThan(0.02);
  }
});

it('is not there where players built the module all by hand, but always at a dock', () => {
  station([bareDoor('hub', 'lab', 5), bareDoor('hub', 'ship', 5)]);
  expect(all().map(({ id }) => id)).toEqual([doorHoseId('hub', 'ship')]);
});

it('reaches from the gate of a station that is down as one, however small, and of two ships from the bigger one’s', () => {
  const from = (): number => Math.round(all().find(({ isDock }) => isDock)!.points[0].x);
  const ofTwo = (): void => harvestIntoAtlas({ roomId: 'ship', name: 'Ship', dims, doors: [door('east', 'x+', 'hub', 'west', true), ...['y-', 'y+'].map((wall) => door(wall, wall, `cabin${wall}`, 'd'))] });
  expect(from()).toBe(-3);
  ofTwo(); // (two cabins, against one lab)
  expect(from()).toBe(-6);
  store.set('ssf-stations', JSON.stringify([{ id: 'hubs', name: 'Hubs', planetId: 'planet-aris', orbitSlot: 3, welcomeRoomId: 'hub' }]));
  expect(from()).toBe(-3);
});

it('couples by itself as a ship docks while somebody looks on, and is on already for who comes later', () => {
  const dock = (): ReturnType<typeof all> => all().filter(({ isDock }) => isDock);
  const front = (look: DoorHosesLook): number => look.group.children.filter((one) => one instanceof THREE.Group).at(-1)!.position.x;
  const on = front(new DoorHosesLook(dock(), 1_000_000));
  expect(on).toBeCloseTo(-6.1, 0);
  // It leaves, and comes back a moment later.
  station([], false);
  new DoorHosesLook(dock(), 1_001_000);
  station();
  const look = new DoorHosesLook(dock(), 1_002_000);
  const way = [front(look), ...[500, 1200, 1900, 2500].map((ms) => { look.tick(1_002_000 + ms); return front(look); })];
  expect(way).toEqual([...way].sort((a, b) => b - a));
  expect([way[0] > -4.2, way.at(-1)]).toEqual([true, expect.closeTo(on, 5)]);
  look.dispose();
});
