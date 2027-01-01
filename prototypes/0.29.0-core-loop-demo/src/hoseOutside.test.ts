/**
 * 🪢 Somebody in a space suit fits a hose between two modules (hoseOutside.ts): they take one at the hatch, clip its ends on to two ports, and work
 * it by its wheel, its collar and its nut.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { crateOf, noteCrateCount, writeCrate } from './cratesDoc';
import { buildDoorPairing } from './doorsDoc';
import { ann, beside, bo, build, docOf, enter, passTo, play, playTanks } from './gasCanTestKit';
import { HosesLook, partAt, type HosePart } from './hoseLook';
import { bareDoor, tipOf, type HoseEnd, type HoseOn, type HoseWord } from './hoseLine';
import { hosesOn } from './hosesDoc';
import { HoseOutside, type HoseDeps, type HoseTarget, type Hoser } from './hoseOutside';
import { farFromAll, hoseModules, spotsAt } from './hoseSpots';
import { noOre } from './ore';
import type { RoomOutside } from './siteRooms';
import type { V3 } from './spacewalk';
import { harvestIntoAtlas, readAtlas } from './stationAtlas';

playTanks(player);

const line = { up: new Set<string>(), called: [] as string[] };
const roomOf = (room: string): RoomOutside => ({
  room, name: room, doc: docOf(room), at: { x: 0, z: 0, rotY: 0 }, door: () => null, ...(room !== 'lock' && { tell: (change: (doc: Y.Doc) => void) => change(docOf(room)) }),
});
let me = { at: { x: 0, y: 2, z: 0 } as V3, yaw: 0, pitch: 0 };
let [isAtHatch, isBusy, edits] = [true, false, true];
let people: Hoser[] = [];
let said: string[] = [];
let carried: Array<object | null> = [];
let out: HoseOutside;
const outside = (over: Partial<HoseDeps> = {}): HoseOutside => new HoseOutside({
  roomId: 'lock', rooms: { now: () => ['lock', ...line.up].map(roomOf), call: (rooms) => void line.called.push(...rooms), close: () => {} },
  me: () => me, atHatch: () => isAtHatch, people: () => people, paws: (at) => at, say: (text) => void said.push(text), far: farFromAll(hoseModules('lock')),
  carries: (one) => void carried.push(one ?? null), isBusy: () => isBusy, find: beside, edits: () => edits, ...over,
});
const crateWith = (id: string, hoses: number): void => {
  writeCrate(id, { by: ann, at: 1, opens: [] }, { id, kind: 'cargo-crate', pos: { x: 1, z: 2 }, rot: 0, movable: true });
  noteCrateCount(id, 'stock', { in: { ...noOre(), hose: hoses }, out: noOre() });
};
const inCrate = (): number => crateOf('crate-a')!.ore.hose ?? 0;
const spot = (end: HoseEnd) => spotsAt(hoseModules('lock'))(end)!;
/** Two metres before that port. */
const goTo = (end: HoseEnd): void => { [me, isAtHatch] = [{ ...me, at: tipOf(spot(end), 2.5) }, false]; };
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)); };
const click = async (target: HoseTarget): Promise<void> => { goTo(target.end); out.click(target); await settle(); out.tick(1); };
const port = (end: HoseEnd): HoseTarget => ({ end, part: 'port' });
const at = (end: HoseEnd, part: HosePart): HoseTarget => ({ end, part });
const fitted = (): HoseOn[] => hosesOn('ferry', docOf('ferry'));
const [B, HERE]: HoseEnd[] = [{ room: 'ferry', port: 0 }, { room: 'lock', port: 1 }];
async function fit(a = HERE, b = B): Promise<void> {
  isAtHatch = true;
  out.press();
  await click(port(a));
  await click(port(b));
}

beforeEach(() => {
  Object.assign(line, { up: new Set(['shuttle', 'ferry']), called: [] });
  [people, said, carried, isAtHatch, isBusy, edits] = [[], [], [], true, false, true];
  build('lock');
  for (const room of ['shuttle', 'ferry']) {
    docOf(room).getMap('players').set('Ann', { keyB64: 'ann-key' });
    docOf(room).getMap('roomInfo').set('owner', 'Ann');
  }
  station();
  crateWith('crate-a', 2);
  me = { at: { x: 0, y: 2, z: 9 }, yaw: 0, pitch: 0 };
  out = outside();
});
function station(isShip = false, hoses: HoseWord[] = []): void {
  const door = (doorId: string, to: string, farDoor: string) => ({ doorId, targetSeed: buildDoorPairing(passTo(to)).connectedRoomAddress, farDoor, ...(isShip && { transient: true }) }) as never;
  const dims = { cols: 1, rows: 1 };
  harvestIntoAtlas({ roomId: 'lock', name: 'Lock', dims, doors: [door('east', 'ferry', 'west'), door('west', 'shuttle', 'east')], hoses });
  harvestIntoAtlas({ roomId: 'ferry', name: 'Ferry', dims, doors: [door('west', 'lock', 'east')] });
  harvestIntoAtlas({ roomId: 'shuttle', name: 'Shuttle', dims, doors: [door('east', 'lock', 'west')] });
}

describe('a hose out there', () => {
  it('is taken at the hatch, clipped on to two modules, and out of its crate only then', async () => {
    expect([out.button, out.words()]).toEqual(['TAKE A HOSE (H)', null]);
    out.press();
    expect([out.has, carried, inCrate(), out.words()?.state]).toEqual([true, [{}], 2, 'IN YOUR PAWS']);
    await click(port(HERE));
    expect([carried.at(-1), inCrate(), fitted()]).toEqual([{ from: HERE }, 2, []]);
    expect(out.words()).toMatchObject({ rows: [['ONE END IS ON', 'Lock']] });
    // Not on the same module, and not without a line to the other.
    await click(port({ room: 'lock', port: 3 }));
    expect(said.at(-1)).toMatch(/on this module already/);
    line.up.delete('ferry');
    await click(port(B));
    expect([said.at(-1), line.called.includes('ferry'), out.has]).toEqual(['Ferry doesn’t answer yet. Try again in a moment.', true, true]);
    line.up.add('ferry');
    await click(port(B));
    expect([out.has, carried.at(-1), inCrate()]).toEqual([false, null, 1]);
    expect([fitted(), hosesOn('lock', docOf('lock'))].map(([hose]) => hose)).toMatchObject([{ ends: [HERE, B], carries: 'all', to: null, by: ann }, { ends: [HERE, B] }]);
    expect(said.at(-1)).toMatch(/still shut.*then the two have water and CO₂ together/);
    // The whole station can see it.
    expect(readAtlas().ferry.hoses).toHaveLength(1);
  });
  it('says where there is none yet: between modules that players built by hand', async () => {
    station(false, [bareDoor('lock', 'ferry', 5)]);
    me = { ...me, at: tipOf(spot(B), 3) };
    out.tick(1);
    expect(out.words()).toEqual({ name: '🪢 NO WATER, FUEL OR CO₂', state: '', rows: [['Ferry ↔ Lock', 'NO HOSE']] });
    out.press();
    expect(out.words()).toMatchObject({ state: 'IN YOUR PAWS', rows: [['Ferry ↔ Lock', 'NO HOSE']] });
  });
  it('is put on by H alone as well, at the nearest port', async () => {
    out.press();
    goTo(HERE);
    expect(out.button).toBe('CLIP IT ON (H)');
    out.press();
    await settle();
    // Too far off for the other end: they hear how far, and turn to it.
    me = { ...me, at: { x: 0, y: 14, z: 0 } };
    expect(out.button).toBeNull();
    out.press();
    expect(said.at(-1)).toMatch(/^That port is \d+ m off/);
    expect(out.sought).not.toBeNull();
    goTo(B);
    out.press();
    await settle();
    out.tick(1);
    expect(fitted()).toMatchObject([{ ends: [HERE, B] }]);
    // And then it is its valve.
    expect(out.button).toBe('OPEN THE HOSE (H)');
    out.press();
    await settle();
    out.tick(1);
    expect([fitted()[0].to, out.button]).toEqual([0, 'SHUT THE HOSE (H)']);
  });
  it('holds them back at its other end, and lets go of nothing: it is in its crate if they go in with it', async () => {
    out.press();
    await click(port(HERE));
    const from = tipOf(spot(HERE));
    const walk = { at: { x: from.x + 30, y: from.y, z: from.z }, v: { x: 2, y: 1, z: 0 } };
    out.hold(walk);
    expect([walk.at.x - from.x, walk.v]).toEqual([20, { x: 0, y: 1, z: 0 }]);
    await click(port(HERE));
    expect([carried.at(-1), out.has]).toEqual([{}, true]);
    out.dispose();
    expect([carried.at(-1), inCrate(), fitted()]).toEqual([null, 2, []]);
  });
  it('is one of those that nobody else has in their paws, and none beside parts for a module', () => {
    people = ['x', 'y'].map((id) => ({ id, at: me.at, yaw: 0, pitch: 0, fits: { kinds: [], hose: { from: HERE } } }));
    out.tick(1);
    expect(out.button).toBeNull();
    people = [];
    isBusy = true;
    out.press();
    expect([out.button, out.has, said.at(-1)]).toEqual([null, false, expect.stringMatching(/^You have no paw free/)]);
    isBusy = false;
    isAtHatch = false;
    out.press();
    expect(said.at(-1)).toMatch(/^There is a hose in the airlock/);
  });
});

describe('its parts', () => {
  beforeEach(() => fit());
  it('turn it on and off, set what goes through it, and take it off', async () => {
    // Joined for good, the two have together what it carries.
    await click(at(HERE, 'valve'));
    expect([fitted()[0].to, said.at(-1), out.words()]).toMatchObject([1, 'Open: Lock and Ferry have water and CO₂ together now, and ships that fill up get fuel out of both.', { state: 'OPEN', rows: [['Lock', expect.any(String)], ['▲▼ FOR BOTH', ''], ['Ferry', expect.any(String)]] }]);
    await click(at(HERE, 'valve'));
    await click(at(B, 'collar'));
    await click(at(B, 'collar'));
    expect(fitted()[0].carries).toBe('water');
    for (let i = 0; i < 3; i++) await click(at(B, 'collar'));
    await click(at(HERE, 'valve'));
    expect([fitted()[0], out.words()?.state]).toMatchObject([{ carries: 'fuel', to: 1 }, 'OPEN']);
    await click(at(HERE, 'collar'));
    expect([fitted()[0].carries, said.at(-1)]).toEqual(['fuel', expect.stringMatching(/^Shut the valve first/)]);
    // From the other side it is shut, too, and opened the other way.
    await click(at(B, 'valve'));
    await click(at(B, 'valve'));
    expect(fitted()[0].to).toBe(0);
    await click(at(B, 'nut'));
    expect([fitted(), inCrate(), carried.at(-1), out.has]).toEqual([[], 2, { from: HERE }, true]);
    // The end in their paws goes on somewhere else.
    await click(port({ room: 'ferry', port: 2 }));
    expect(fitted()).toMatchObject([{ ends: [HERE, { room: 'ferry', port: 2 }] }]);
  });
  it('🚀 let all three through to a ship that is docked, and say what of it goes', async () => {
    station(true);
    out = outside();
    await click(at(HERE, 'valve'));
    expect([fitted()[0], said.at(-1), out.words()?.rows[1]]).toMatchObject([{ carries: 'all', to: 1 }, expect.stringMatching(/^(Open: .* from Lock to Ferry by |It is open, but )/), ['▼', '']]);
  });
  it('are out of reach from far off, and nobody’s who may edit neither module', async () => {
    me = { ...me, at: { x: 0, y: 30, z: 0 } };
    out.click(at(B, 'valve'));
    expect(said.at(-1)).toMatch(/ m off/);
    play(bo);
    station();
    edits = false;
    await click(at(B, 'valve'));
    expect([fitted()[0].to, said.at(-1)]).toEqual([null, expect.stringMatching(/^Only who may edit .+ lets something out of it\.$/)]);
  });
  it('are found under the pointer, but not through a hull', () => {
    const ray = (from: V3, to: THREE.Vector3): THREE.Ray => { const start = new THREE.Vector3(from.x, from.y, from.z); return new THREE.Ray(start, to.clone().sub(start).normalize()); };
    for (const part of ['valve', 'collar', 'nut'] as const) {
      const target = partAt(spot(B), part);
      // (From the side: straight on the nut is before the collar.)
      expect(out.pick(ray({ ...tipOf(spot(B), 3), z: spot(B).at.z + 3 }, target))).toEqual({ end: B, part });
      expect(out.pick(ray({ ...tipOf(spot(B), 3), z: spot(B).at.z - 3 }, target))).toEqual({ end: B, part });
    }
    const free = { room: 'ferry', port: 3 };
    const [tip, above] = [new THREE.Vector3().copy(tipOf(spot(free)) as THREE.Vector3), tipOf(spot(free), 4)];
    expect(out.pick(ray(above, tip))).toEqual({ end: free, part: 'port' });
    // (From below, on the other side of the module.)
    const [x, z] = [2 * spot(B).at.x - tip.x, tip.z];
    expect(out.pick(ray({ x, y: -3, z }, tip))).toBeNull();
    expect(out.point({ end: B, part: 'nut' })).toMatch(/take the hose off/);
  });
});

it('hangs at one of its ports while the other is not near, and is drawn on both else', async () => {
  await fit();
  const modules = hoseModules('lock');
  const look = new HosesLook(modules, true);
  look.show(fitted());
  look.glow(new Set(['1 ferry']));
  look.tick(0.1);
  const count = (group: THREE.Object3D): number => { let n = 0; group.traverse(() => { n += 1; }); return n; };
  const whole = count(look.group);
  look.show([]);
  expect(count(look.group)).toBeLessThan(whole);
  const alone = new HosesLook(modules.filter(({ room }) => room === 'lock'), true);
  alone.show(fitted());
  alone.tick(0.1);
  expect(count(alone.group)).toBeGreaterThan(count(look.group));
  look.dispose();
  alone.dispose();
  // The ferry has left: only its nut does anything.
  enter('lock');
  for (const id of ['lock', 'ferry']) harvestIntoAtlas({ roomId: id, name: id, dims: { cols: 1, rows: 1 }, doors: [] });
  out = outside();
  await click(at(HERE, 'valve'));
  expect(said.at(-1)).toMatch(/^Its other end is on a module that isn’t near/);
  await click(at(HERE, 'nut'));
  expect([carried.at(-1), inCrate()]).toEqual([{}, 2]);
});
