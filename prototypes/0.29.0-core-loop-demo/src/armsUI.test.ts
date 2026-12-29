/**
 * ✋ Picking something up and setting it down, on the screen, and 🛒 lifting it with a pallet
 * jack: a real fox that walks round a furnished room, sent by clicks, by the key and by the
 * bar's buttons.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as Y from 'yjs';
import { stubDom } from './computedCrapsUiKit';

/** What the player was told last, and for how long, ms. */
const said = vi.hoisted(() => ({ hints: [] as string[], long: 0 }));
vi.mock('./hud', () => ({ showHint: (text: string, ms: number) => { said.hints.push(text); said.long = ms; }, updateDebugHUD: () => undefined }));
vi.mock('./identity', () => ({ getPlayerId: () => 'ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));
/** Which of the player's tabs has their arms (armsTab.ts), and whether this one said it is done
 *  with them. */
const tab = vi.hoisted(() => ({ has: true, tell: () => {}, done: [] as boolean[] }));
vi.mock('./armsTab', () => ({ hasArms: () => tab.has, subscribeArms: (tell: () => void) => { tab.tell = tell; }, tendArms: (settled: boolean) => { tab.done.push(settled); } }));

import { JACK, cargo } from './arms';
import { MANY_CRATES } from './armsBar';
import { SLIM, boxAt } from './armsFloor';
import { jackHere, quoteFor } from './armsHere';
import type { ArmsUI } from './armsUI';
import { bindCratesDoc, crateOf, noteCrateCount, writeCrate } from './cratesDoc';
import { MAX_CRATES, shareIdOf } from './crates';
import { moveCargo, newCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { frontToFox } from './heldView';
import type { Holding } from './holding';
import type { InputManager } from './input';
import { isAlong, standingJack, underLoad } from './jackFloor';
import { HANDLE } from './jackTrail';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { NOT_FOR_YOU } from './warehouse';
import { bindWarehouseDoc } from './warehouseDoc';
import { askShare, letUse, roomsShare } from './warehouseHere';
import { noOre, oreOf } from './ore';
import { inArms, readPack } from './orePack';
import { rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid } from './pathfinding';
import { bayOf, highOf } from './racks';
import { SEATS, rebuildSeats } from './seats';
import type { World } from './world';

const IDLE = { getMoveDirection: () => new THREE.Vector3() } as unknown as InputManager;
const store = new Map<string, string>();
let player: import('./player').Player;
let Arms: typeof ArmsUI;
let scene: THREE.Scene;
let arms: ArmsUI;
let bar: { innerHTML: string; style: Record<string, string>; press(what: string): Promise<void> };
/** What this game's room is like for the player. */
let [edits, atHand, vat, isThere] = [true, true, false, false];
let changes = 0;
let otherTab: (e: unknown) => void = () => undefined;
let comesOrGoes = (): void => undefined;
let clock = 0;
const groups = new Map<string, THREE.Group>();

const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });

/** The room's furniture as its records have it, as World.reconcileFurniture does: what was there
 *  already is still the same object. */
function follow(): void {
  const items = [...readAllFurniture()].map(([id, { kind, x, z, rot, movable, bay }]): FurnitureItem =>
    Object.assign(FURNITURE.find((one) => one.id === id && one.kind === kind) ?? {}, { id, kind, pos: { x, z }, rot, movable, bay }));
  FURNITURE.splice(0, FURNITURE.length, ...items);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
  groups.clear();
  for (const item of items) {
    const { id, pos } = item;
    const group = new THREE.Group();
    group.name = id;
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8)));
    group.children[0].position.y = 0.4;
    group.position.set(pos.x, highOf(item), pos.z);
    group.updateMatrixWorld(true);
    groups.set(id, group);
  }
}
function enter(id: string, ...items: FurnitureItem[]): void {
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, id);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  doc.getMap('furniture').observe(follow);
  // (Every module has a computer on its wall.)
  for (const item of [...items, piece('computer', 'wall-computer', 5, 5.97, 2)]) writeFurnitureItem(item);
}
function standAt(x: number, z: number, facing = 0): void {
  (player as unknown as { _giveUpWalk(): void })._giveUpWalk();
  player.releaseDevice();
  player.mesh.position.set(x, 0, z);
  (player as unknown as { logicalAngle: number }).logicalAngle = facing;
}
/** Time goes by, in frames of so many ms, until `there` or for so long. */
async function run(seconds: number, there: () => boolean = () => false, frame = 50): Promise<void> {
  for (const end = clock + seconds * 1000; clock < end && !there();) {
    clock += frame;
    player.update(frame / 1000, IDLE);
    arms.update(clock);
    await Promise.resolve();
    await Promise.resolve();
  }
}
const says = (): string => (bar.style.display === 'none' ? '' : bar.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
/** The frames on the floor: where their middle is, and their colour. */
const frames = (): string[] => scene.children.filter((it) => it instanceof THREE.Mesh && it.visible && it.material.opacity < 0.5)
  .map((it) => `${it.position.x},${it.position.z} ${(it as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.getHexString()}`).sort();
const TOO_BIG = 'That is too big to carry in your arms. A pallet jack can lift it: get one on the PACK page of your phone.';
const AMBER = 'f0c060';
const GREEN = '2fe6a0';
/** A click along this ray, with a door so far away on it. */
const clickOn = (ray: THREE.Raycaster, door = Infinity): boolean => arms.click(ray, () => door);
/** A click straight down on the floor there, or on what stands on it. */
const click = (x: number, z: number, door?: number): boolean => clickOn(new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0)), door);
const holds = (): boolean => !!(player as unknown as { character: { held: unknown } }).character.held;

beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
  vi.stubGlobal('navigator', {});
  stubDom({ addEventListener: (type: string, heard: typeof otherTab) => { if (type === 'storage') otherTab = heard; } });
  const makeElement = document.createElement.bind(document);
  const paint = new Proxy({}, { get: () => () => ({ addColorStop: () => {}, width: 10 }), set: () => true });
  Object.assign(document, {
    getElementById: () => null,
    addEventListener: (type: string, heard: typeof comesOrGoes) => { if (type === 'visibilitychange') comesOrGoes = heard; },
    createElement: (tag: string) => {
      if (tag !== 'div') return Object.assign(makeElement(tag), { getContext: () => paint });
      let on: ((e: unknown) => Promise<void>) | undefined;
      bar = {
        innerHTML: '', style: {},
        press: async (what) => { await on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } }); },
        ...{ addEventListener: (_: string, heard: typeof on) => { on = heard; }, contains: () => false, querySelector: () => null },
      };
      return bar;
    },
  });
  const [{ Player }, { ArmsUI: Class }] = await Promise.all([import('./player'), import('./armsUI')]);
  player = new Player(new THREE.Scene());
  player.isVatSpawning = () => vat;
  Arms = Class;
});

beforeEach(() => {
  store.clear();
  [edits, atHand, vat, isThere, changes] = [true, true, false, false, 0];
  [tab.has, tab.done] = [true, []];
  setRoomStateArrivedCheck(() => true);
  bindFloorPlan(new Y.Doc()); // 12 × 12 m
  bindDoorLayoutDoc(new Y.Doc());
  enter('home', piece('sofa', 'sofa-back', 0, -4), piece('chair', 'armchair-left', 2.5, 0.5), piece('flowers', 'rose-bouquet', -3, 2));
  standAt(-0.5, 0.5);
  player.hold(null);
  scene = new THREE.Scene();
  const world = { getPlayer: () => player, getRemotePlayerPositions: () => [], furnitureGroups: groups } as unknown as World;
  arms = new Arms({
    world, scene, atHand: () => atHand, changed: () => { changes++; },
    around: { editsRoom: () => edits, inUse: (id) => id === 'taken', kept: () => null, barred: () => false, left: () => Infinity, isAt: () => isThere },
  });
  arms.update(clock);
  said.hints.length = 0;
});

describe('picking something up', () => {
  it('shows what can be picked up, till one is tapped, and walks up to that', async () => {
    expect([says(), frames()]).toEqual(['', []]);
    arms.choose();
    arms.update(clock);
    expect(says()).toBe('✋ Tap what you want to pick up. CANCEL');
    expect(frames()).toEqual([`-3,2 ${AMBER}`, `2.5,0.5 ${AMBER}`]);
    // A click beside all that is none of its business. A sofa stays, and the player hears why.
    expect([click(0, 2), said.hints.splice(0), click(0, -4), said.hints.splice(0)]).toEqual([false, [], true, [TOO_BIG]]);
    expect(frames()).toHaveLength(2);
    expect(click(2.5, 0.5)).toBe(true);
    expect(frames()).toEqual([`2.5,0.5 ${AMBER}`]);
    await run(8, () => holds());
    expect([inArms()?.id, readAllFurniture().has('chair'), arms.shown()?.kind, player.getDevicePhase(), changes]).toEqual(['chair', false, 'armchair-left', 'NONE', 1]);
    expect(player.getPosition().x).toBeGreaterThan(0.8);
    expect(says()).toMatch(/^✋ In your arms: an armchair\. ↻ TURN/);
    expect(said.hints).toHaveLength(1);
  });

  it('takes a click in the frame, where there is little to hit', () => {
    arms.choose();
    // (Beside the box that stands for the flowers.)
    groups.get('flowers')!.children[0].scale.setScalar(0.1);
    groups.get('flowers')!.updateMatrixWorld(true);
    expect(click(-2.72, 2.28)).toBe(true);
    expect(frames()).toEqual([`-3,2 ${AMBER}`]);
  });

  it('takes a click on the piece, too, where the floor behind it is not in its frame', () => {
    // (Against its side, and against its foot, which is no higher than a rug.)
    for (const [from, falls] of [[1.2, 0.2], [0.1, 0.02]]) {
      arms.choose();
      const ray = new THREE.Raycaster(new THREE.Vector3(2.5, from, 4), new THREE.Vector3(0, -falls, -1).normalize());
      expect(ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())!.z).toBeLessThan(-0.9);
      expect(clickOn(ray)).toBe(true);
      expect(frames()).toEqual([`2.5,0.5 ${AMBER}`]);
      arms.cancel();
    }
  });

  it('takes what is nearest, and nothing through that, but for a rug', () => {
    enter('home', piece('sofa', 'sofa-back', 0, -4), piece('chair', 'armchair-left', 0, 1), piece('rug', 'rug-back', 0, 0));
    groups.get('rug')!.children[0].scale.set(9, 0.03, 9);
    groups.get('rug')!.children[0].position.y = 0.012;
    groups.get('rug')!.updateMatrixWorld(true);
    // From behind the sofa it is before the chair, and from the other side the chair is.
    const across = (from: number): boolean => clickOn(new THREE.Raycaster(new THREE.Vector3(0, 0.5, from), new THREE.Vector3(0, 0, -Math.sign(from))));
    arms.choose();
    expect([across(-9), said.hints.splice(0), frames().length]).toEqual([true, [TOO_BIG], 1]);
    // Right beside the chair it is a click on its frame, though the rug is all there is to hit.
    groups.get('chair')!.children[0].scale.setScalar(0.1);
    groups.get('chair')!.updateMatrixWorld(true);
    expect([click(2, -2), click(0.3, 1.3), said.hints]).toEqual([false, true, []]);
    arms.cancel();
    arms.choose();
    groups.get('chair')!.children[0].scale.setScalar(1);
    groups.get('chair')!.updateMatrixWorld(true);
    expect([across(9), frames(), said.hints]).toEqual([true, [`0,1 ${AMBER}`], []]);
  });

  it('leaves a click on a door to the door, whatever is behind it', () => {
    arms.choose();
    // (The ray starts 5 m above the floor, and the box that stands for the chair is 0.8 m high.)
    expect([click(2.5, 0.5, 4.1), click(0, -4, 4.1), click(-2.72, 2.28, 4.1), frames().length, said.hints]).toEqual([false, false, false, 2, []]);
    expect([click(2.5, 0.5, 4.3), frames()]).toEqual([true, [`2.5,0.5 ${AMBER}`]]);
    // The same goes for the frame on the floor, where there is little to hit.
    arms.cancel();
    arms.choose();
    groups.get('flowers')!.children[0].scale.setScalar(0.1);
    groups.get('flowers')!.updateMatrixWorld(true);
    expect([click(-2.72, 2.28, 4.9), click(-2.72, 2.28, 5.1), frames()]).toEqual([false, true, [`-3,2 ${AMBER}`]]);
  });

  it('is called off by its button, by Esc, by the key, and by walking off', async () => {
    for (const off of [() => bar.press('cancel'), () => arms.cancel(), () => arms.key(), () => { atHand = false; }, () => enter('next', piece('sofa', 'sofa-back', 0, -4))]) {
      arms.choose();
      arms.update(clock);
      expect(says()).toContain('Tap');
      await off();
      arms.update(clock += 500);
      expect([says(), frames(), click(2.5, 0.5)]).toEqual(['', [], false]);
      atHand = true;
    }
    expect(arms.cancel()).toBe(false);
    enter('home', piece('sofa', 'sofa-back', 0, -4), piece('chair', 'armchair-left', 4.5, 0.5));
    arms.update(clock);
    arms.pick('chair');
    await run(0.3);
    expect(frames()).toHaveLength(1);
    player.releaseDevice();
    await run(0.1);
    expect([frames(), inArms()]).toEqual([[], null]);
    // Esc has them stop on the way there, too.
    arms.pick('chair');
    await run(0.3);
    expect([arms.cancel(), frames(), player.getDevicePhase(), arms.cancel()]).toEqual([true, [], 'NONE', false]);
    await run(3);
    expect(inArms()).toBeNull();
  });

  it('is called off by whatever else the player does on the way there', async () => {
    enter('home', piece('sofa', 'sofa-back', 0, -4), piece('chair', 'armchair-left', 4.5, 0.5), piece('flowers', 'rose-bouquet', -3, 2));
    const came: string[] = [];
    const goTo = (id: string): void => player.navigateToDevice({ id, kind: 'cargoCrate', front: { x: -3, z: -2 }, faceAngle: 0, eye: new THREE.Vector3(), anchor: new THREE.Vector3() },
      { onArrived: () => { came.push(id); }, requestRelease: () => player.releaseDevice() });
    arms.pick('chair');
    await run(0.3);
    // They go to a machine instead, and get there.
    goTo('tv');
    await run(0.1);
    expect(frames()).toEqual([]);
    await run(8, () => came.length > 0);
    expect([came, player.getDevicePhase(), inArms()]).toEqual([['tv'], 'ENGAGED', null]);
    // Or they want something else picked up, and stop where they are for as long as they choose.
    standAt(-0.5, 0.5);
    arms.pick('chair');
    await run(0.3);
    arms.choose();
    expect(player.getDevicePhase()).toBe('NONE');
    arms.update(clock);
    expect(frames()).toEqual([`-3,2 ${AMBER}`, `4.5,0.5 ${AMBER}`]);
    click(-3, 2);
    await run(8, () => holds());
    expect([inArms()?.id, readAllFurniture().has('chair')]).toEqual(['flowers', true]);
  });

  it('has whoever sits get up first, and stand there if they want nothing any more by then', async () => {
    enter('home', piece('sofa', 'sofa-back', 0, -4), piece('stool', 'armchair-left', -2, -1), piece('chair', 'armchair-left', 2.5, 0.5));
    const sit = async (): Promise<void> => {
      player.navigateToSeat(SEATS.find(({ id }) => id.startsWith('stool'))!);
      await run(8, () => player.getSeatedSeatId() !== null);
      expect(player.getSeatedSeatId()).toMatch(/^stool/);
    };
    await sit();
    arms.pick('chair');
    await run(0.1);
    expect(frames()).toEqual([`2.5,0.5 ${AMBER}`]);
    arms.choose();
    arms.cancel();
    await run(4);
    expect([player.getSeatedSeatId(), inArms(), player.getDevicePhase(), said.hints]).toEqual([null, null, 'NONE', []]);
    await sit();
    arms.pick('chair');
    await run(8, () => holds());
    expect(inArms()?.id).toBe('chair');
  });

  it('waits while another tab is at the pack, and leaves it there if the player goes on to something else', async () => {
    const queue: Array<() => void> = [];
    const tellTurn = (): void => { for (const next of queue.splice(0)) next(); };
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { queue.push(() => done(what())); }) } });
    try {
      arms.pick('chair');
      await run(8, () => queue.length > 0);
      expect([player.getDevicePhase(), inArms(), frames()]).toEqual(['ENGAGED', null, [`2.5,0.5 ${AMBER}`]]);
      // Off to a machine…
      const came = vi.fn();
      const hooks = { onArrived: came, requestRelease: () => player.releaseDevice() };
      player.navigateToDevice({ id: 'tv', kind: 'cargoCrate', front: { x: -3, z: -2 }, faceAngle: 0, eye: new THREE.Vector3(), anchor: new THREE.Vector3() }, hooks);
      tellTurn();
      await run(0.2);
      expect([inArms(), readAllFurniture().has('chair'), player.isBoundFor(hooks), said.hints]).toEqual([null, true, true, []]);
      await run(8, () => came.mock.calls.length > 0);
      expect(came).toHaveBeenCalledTimes(1);
      // …or just away.
      standAt(-0.5, 0.5);
      said.hints.length = 0;
      arms.pick('chair');
      await run(8, () => queue.length > 0);
      player.navigateTo(-3, -3);
      await run(0.2);
      expect(frames()).toEqual([]);
      tellTurn();
      await run(3);
      expect([inArms(), Math.round(player.getPosition().x), said.hints]).toEqual([null, -3, []]);
      // Or they pick out something else, and go on with that.
      arms.pick('chair');
      await run(8, () => queue.length > 0);
      arms.choose();
      tellTurn();
      await run(0.2);
      expect([inArms(), says(), frames().length]).toEqual([null, '✋ Tap what you want to pick up. CANCEL', 2]);
      arms.cancel();
      // Nothing of it is left: whoever waits gets it.
      arms.pick('chair');
      await run(8, () => queue.length > 0);
      tellTurn();
      await run(0.2);
      expect([inArms()?.id, player.getDevicePhase()]).toEqual(['chair', 'NONE']);
    } finally {
      vi.stubGlobal('navigator', {});
    }
  });

  it('keeps up with what others do meanwhile', () => {
    arms.choose();
    writeFurnitureItem(piece('lamp', 'lamp-table', -4.5, -1.5));
    arms.update(clock += 500);
    expect(frames()).toEqual([`-3,2 ${AMBER}`, `-4.5,-1.5 ${AMBER}`, `2.5,0.5 ${AMBER}`]);
    deleteFurnitureItem('chair');
    arms.update(clock += 500);
    expect(frames()).toEqual([`-3,2 ${AMBER}`, `-4.5,-1.5 ${AMBER}`]);
    edits = false;
    arms.update(clock += 500);
    expect([frames(), says()]).toEqual([[], '']);
  });

  it('says why nothing comes of it', async () => {
    edits = false;
    arms.choose();
    arms.pick('chair');
    edits = true;
    writeFurnitureItem(piece('taken', 'armchair-left', 2.5, 3.5));
    for (const id of ['sofa', 'taken', 'nothing']) arms.pick(id);
    expect(said.hints).toEqual([
      ...Array.from({ length: 2 }, () => 'Only who may edit this room can pick up its furniture.'),
      TOO_BIG, 'Somebody is sitting there.', 'Somebody else was faster.',
    ]);
    enter('next', piece('sofa', 'sofa-back', 0, -4));
    arms.choose();
    expect(said.hints.at(-1)).toBe('There is nothing here that you could carry in your arms.');
    // All round it is a wall of sofas.
    enter('home', piece('chair', 'armchair-left', 2.5, 0.5), piece('w1', 'sofa-back', 2.5, 1.7), piece('w2', 'sofa-back', 2.5, -0.7), piece('w3', 'sofa-back', 3.7, 0.5, 1), piece('w4', 'sofa-back', 1.3, 0.5, 1));
    standAt(-3, 0.5);
    arms.pick('chair');
    expect([said.hints.at(-1), frames(), inArms()]).toEqual(['There is no way to get to it.', [], null]);
    // Somebody takes it while the fox is on its way.
    enter('home', piece('sofa', 'sofa-back', 0, -4), piece('chair', 'armchair-left', 2.5, 0.5));
    arms.pick('chair');
    await run(0.2);
    writeFurnitureItem({ ...piece('chair', 'armchair-left', 2.5, 0.5), movable: false });
    await run(8, () => player.getDevicePhase() === 'NONE');
    expect([said.hints.at(-1), frames(), inArms(), says()]).toEqual(['That has to stay where it is.', [], null, '']);
  });
});

describe('something in the arms', () => {
  const pickUpChair = async (): Promise<void> => {
    arms.pick('chair');
    await run(8, () => holds());
    await run(0.6, () => player.getDevicePhase() === 'NONE');
  };

  it('is set down where the green frame is, turned as it is in the arms, and the fox looks at it', async () => {
    await pickUpChair();
    // An armchair on the left looks to +x, and is held with its front to the fox.
    const front = arms.shown()!.turn ?? 0;
    expect([front, front > 0]).toEqual([frontToFox('armchair-left'), true]);
    standAt(-1.5, -0.5, Math.PI / 2);
    arms.update(clock += 100);
    expect(frames()).toEqual([`-0.5,-0.5 ${GREEN}`]);
    await bar.press('turn');
    expect((arms.shown()!.turn ?? 0)).toBe((front + 1) % 4);
    // By its key as well, but not while the room is out of sight.
    for (let i = 0; i < 4; i++) arms.turnIt();
    atHand = false;
    arms.turnIt();
    atHand = true;
    expect((arms.shown()!.turn ?? 0)).toBe((front + 1) % 4);
    // Whatever else happens to the pack.
    otherTab({ key: 'ssf-ore-pack' });
    arms.update(clock += 100);
    expect((arms.shown()!.turn ?? 0)).toBe((front + 1) % 4);
    expect(changes).toBe(2);
    await bar.press('down');
    arms.update(clock += 100);
    expect(readAllFurniture().get('chair')).toEqual({ kind: 'armchair-left', x: -0.5, z: -0.5, rot: (1 + front + 1) % 4, movable: true });
    expect([inArms(), holds(), says(), frames(), changes]).toEqual([null, false, '', [], 3]);
    // Where that is not right before it, the fox turns to it. (By now it knows how all this goes.)
    const told = () => said.hints.filter((hint) => hint.startsWith('✋'));
    expect(told()).toHaveLength(1);
    arms.key();
    await run(3, () => holds());
    await run(0.6, () => player.getDevicePhase() === 'NONE');
    writeFurnitureItem(piece('wall', 'sofa-back', 2.4, 2.5, 1));
    standAt(1.4, 2.5, Math.PI / 2);
    arms.update(clock += 500);
    arms.key();
    await run(0.1);
    const { x, z } = readAllFurniture().get('chair')!;
    const [facing, me] = [player.getFacing(), player.getPosition()];
    expect(Math.sin(facing) * (x - me.x) + Math.cos(facing) * (z - me.z)).toBeGreaterThan(0.9 * Math.hypot(x - me.x, z - me.z));
    expect(told()).toHaveLength(1);
  });

  it('is set down once, however fast the button is pressed', async () => {
    await pickUpChair();
    await Promise.all([arms.setItDown(), arms.setItDown()]);
    expect([inArms(), said.hints.length]).toEqual([null, 1]);
  });

  it('does not stand in a sofa, though nobody bumps into flowers', async () => {
    arms.pick('flowers');
    await run(8, () => holds());
    await run(0.6, () => player.getDevicePhase() === 'NONE');
    standAt(0, -2.9, Math.PI);
    arms.update(clock += 500);
    arms.key();
    await run(0.1);
    const { x, z } = readAllFurniture().get('flowers')!;
    // (The sofa takes up three metres by one.)
    expect(Math.abs(x) >= 1.5 + SLIM || Math.abs(z + 4) >= 0.5 + SLIM).toBe(true);
  });

  it('goes along, and says why it cannot be set down', async () => {
    await pickUpChair();
    edits = false;
    enter('next', piece('sofa', 'sofa-back', 0, -4));
    arms.update(clock += 500);
    expect([says(), frames()]).toEqual(['✋ In your arms: an armchair. Only who may edit this room can set furniture down in it. ↻ TURN', []]);
    arms.key();
    await run(0.1);
    expect(said.hints.at(-1)).toBe('Only who may edit this room can set furniture down in it.');
    edits = true;
    arms.update(clock += 500);
    expect(frames()).toHaveLength(1);
    arms.key();
    await run(0.1);
    expect([...readAllFurniture().values()].map(({ kind }) => kind)).toEqual(['sofa-back', 'wall-computer', 'armchair-left']);
  });

  it('has no spot where there is no floor within reach', async () => {
    await pickUpChair();
    const walls = [[0, 1.2, 0], [0, -1.2, 0], [1.2, 0, 1], [-1.2, 0, 1]].map(([x, z, rot], i) => piece(`w${i}`, 'sofa-back', x, z, rot as Rot));
    enter('next', ...walls, piece('table', 'air-hockey-table', 3, 0), piece('table2', 'air-hockey-table', -3, 0));
    standAt(0, 0);
    arms.update(clock += 500);
    expect([says(), frames()]).toEqual(['✋ In your arms: an armchair. There is no room for it here. ↻ TURN', []]);
    await arms.setItDown();
    expect([said.hints.at(-1), inArms()?.id]).toEqual(['There is no room for it here.', 'chair']);
  });

  it('is not seen in the clone vat, nor its bar on the way to somewhere else', async () => {
    await pickUpChair();
    vat = true;
    arms.update(clock += 50);
    expect([holds(), arms.shown()?.kind]).toEqual([false, 'armchair-left']);
    vat = false;
    arms.update(clock += 50);
    expect(holds()).toBe(true);
    atHand = false;
    arms.update(clock += 500);
    expect([says(), frames()]).toEqual(['', []]);
    arms.key();
    await run(0.1);
    expect(inArms()?.id).toBe('chair');
  });

  it('is gone when another tab sets it down', async () => {
    await pickUpChair();
    store.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(store.get('ssf-ore-pack')!), arms: null }));
    arms.update(clock += 50);
    expect(holds()).toBe(true);
    otherTab({ key: 'ssf-ore-pack' });
    arms.update(clock += 50);
    expect([holds(), says(), arms.shown()]).toEqual([false, '', null]);
  });

  it('stays there while the player’s arms are in use in another tab', async () => {
    await pickUpChair();
    await run(1);
    const [bar, spot, told] = [says(), frames(), changes];
    expect([bar, spot.length]).toEqual([expect.stringContaining('SET IT DOWN'), 1]);
    tab.has = false;
    await run(1);
    expect([says(), frames()]).toEqual(['✋ In your arms: an armchair. You are using your arms in another tab with this game. Go on there, or close that one. ↻ TURN', []]);
    expect([holds(), arms.shown()?.kind, changes]).toEqual([true, 'armchair-left', told]);
    arms.key();
    await run(0.1);
    expect([inArms()?.id, said.hints.at(-1)]).toEqual(['chair', expect.stringContaining('in another tab')]);
    // It is its turn, and the next frame knows.
    arms.update(clock += 500);
    tab.has = true;
    arms.update(clock += 50);
    expect(frames()).toEqual([]);
    tab.tell();
    arms.update(clock += 50);
    expect([says(), frames()]).toEqual([bar, spot]);
  });

  it('is held as before when the player comes back to the game', async () => {
    await pickUpChair();
    const before = arms.shown();
    const { world } = (arms as unknown as { deps: { world: World } }).deps;
    arms = new Arms({ world, scene, atHand: () => true, changed: () => {}, around: { editsRoom: () => true, inUse: () => false, kept: () => null, barred: () => false, left: () => 0, isAt: () => false } });
    arms.update(clock += 50);
    expect(arms.shown()).toEqual(before);
    expect(before?.turn).toBe(frontToFox('armchair-left'));
  });

  it('has another tab wait until its room has it for good, and that is looked at as the player comes and goes, too', async () => {
    comesOrGoes();
    arms.tend();
    expect(tab.done).toEqual([true, true, true]);
    await pickUpChair();
    comesOrGoes();
    expect(tab.done.slice(3)).toEqual([false]);
  });
});

describe('the key', () => {
  it('picks up what is right before the fox, the nearest of it, and else asks what', async () => {
    // (It is not the first in the list.)
    enter('home', piece('lamp', 'lamp-table', 1.5, 1.5), piece('chair', 'armchair-left', 2.5, 0.5));
    standAt(1.5, 0.45, Math.PI / 2);
    arms.update(clock += 500);
    arms.key();
    await run(4, () => holds());
    expect(inArms()?.id).toBe('chair');
    await run(0.6, () => player.getDevicePhase() === 'NONE');
    standAt(-4, -3, 0);
    arms.update(clock += 500);
    arms.key();
    await run(0.1);
    expect(inArms()).toBeNull();
    // With its back to it, too far for its paws.
    standAt(1.2, -3.5, Math.PI);
    arms.key();
    arms.update(clock += 500);
    expect(says()).toContain('Tap what you want to pick up');
  });

  it('does nothing while the fox is on its way to something', async () => {
    arms.pick('chair');
    arms.key();
    await run(0.1);
    expect([says(), frames()]).toEqual(['', [`2.5,0.5 ${AMBER}`]]);
  });

  it('has a crate with what is in it seen by others, and set down with it', async () => {
    store.set('ssf-ore-pack', JSON.stringify({ iron: 9, id: 'pack1' }));
    const { id } = newCrate(() => ({ x: 0.5, z: 0.5 })) as { id: string };
    await moveCargo(id, 'in', 'iron', 9, { left: () => Infinity, editsRoom: () => true, back: noOre() });
    standAt(-0.6, 0.5, Math.PI / 2);
    arms.update(clock += 500);
    arms.key();
    await run(4, () => holds());
    expect(arms.shown()).toMatchObject({ kind: 'cargo-crate', crate: { ore: { iron: 9 }, label: { by: { name: 'Ann' } } } });
    expect(says()).toContain('a crate with 9 iron ore');
    await run(0.6, () => player.getDevicePhase() === 'NONE');
    arms.key();
    await run(0.1);
    expect(crateOf(id)).toMatchObject({ stands: true, ore: { iron: 9 } });
  });
});

describe('📮 a crate that somebody sends to a stop', () => {
  const to = { station: 'moon', room: 'moon-dock', name: 'Moon base', at: 9 };
  const bo = { key: 'bo-key', name: 'Bo' };
  const down = async (): Promise<void> => {
    await run(0.6, () => player.getDevicePhase() === 'NONE');
    arms.key();
    await run(0.1);
  };

  it('is carried there by anybody, who is told as they come there, and thanked', async () => {
    writeCrate('crate-b', { by: bo, at: 1, opens: [], to }, piece('crate-b', 'cargo-crate', 0.5, 0.5));
    edits = false;
    standAt(-0.6, 0.5, Math.PI / 2);
    arms.key();
    await run(4, () => holds());
    expect(arms.shown()).toMatchObject({ kind: 'cargo-crate', crate: { label: { by: bo, to } } });
    await run(0.6);
    expect(says()).toBe('✋ In your arms: an empty crate for Moon base. ↻ TURN SET IT DOWN');
    said.hints.length = 0;
    await down();
    expect([crateOf('crate-b')?.label.came, said.hints]).toEqual([undefined, []]);
    arms.key();
    await run(4, () => holds());
    enter('moon-dock', piece('sofa', 'sofa-back', 0, -4));
    isThere = true;
    await run(0.6);
    expect(says()).toBe('✋ In your arms: an empty crate for Moon base. It goes here: set it down anywhere in this station. ↻ TURN SET IT DOWN');
    said.hints.length = 0;
    await down();
    const [there] = [...readAllFurniture()].flatMap(([id, { kind }]) => (kind === 'cargo-crate' ? [id] : []));
    expect([crateOf(there)?.label.came, said.hints, said.long, says()]).toEqual([{ key: 'ann-key', name: 'Ann' }, ["📮 Bo's crate has arrived. Thank you for bringing it!"], 5000, '']);
    // The next thing in their arms goes nowhere.
    writeFurnitureItem(piece('chair', 'armchair-left', 2.5, 0.5));
    edits = true;
    arms.pick('chair');
    await run(6, () => holds());
    await run(0.6);
    expect(says()).toBe('✋ In your arms: an armchair. ↻ TURN SET IT DOWN');
  });

  it('pays them there, as they are told before, and what they have no room for waits', async () => {
    writeCrate('crate-b', { by: bo, at: 1, opens: [], to, pays: oreOf({ iron: 5 }) }, piece('crate-b', 'cargo-crate', 0.5, 0.5));
    noteCrateCount('crate-b', 'packBo', { in: oreOf({ iron: 9 }), out: noOre() });
    standAt(-0.6, 0.5, Math.PI / 2);
    arms.key();
    await run(4, () => holds());
    expect(says()).toBe('✋ In your arms: a crate with 9 iron ore for Moon base. ↻ TURN SET IT DOWN');
    enter('moon-dock', piece('sofa', 'sofa-back', 0, -4));
    isThere = true;
    await run(0.6);
    expect(says()).toBe('✋ In your arms: a crate with 9 iron ore for Moon base. It goes here: set it down anywhere in this station. You get 5 iron ore for bringing it. ↻ TURN SET IT DOWN');
    localStorage.setItem('ssf-ore-pack', JSON.stringify({ ...JSON.parse(localStorage.getItem('ssf-ore-pack')!), ice: 48 }));
    said.hints.length = 0;
    await down();
    expect(said.hints).toEqual(["📮 Bo's crate has arrived. Thank you for bringing it! You got 2 iron ore for that. Your pack is full: 3 iron ore that you earned wait for you here, on the PACK page of your phone."]);
    expect([readPack(), said.long]).toEqual([oreOf({ iron: 2, ice: 48 }), 8000]);
  });
});

describe('a pallet jack', () => {
  const jack = () => (arms as unknown as { holding: Holding }).holding.jack!;
  const high = (id = 'sofa'): number => groups.get(id)?.position.y ?? 0;
  const place = (id = 'sofa'): number[] => groups.get(id)!.position.toArray().map((n) => n + 0);
  const freeAgain = async (): Promise<void> => { await run(1, () => player.getDevicePhase() === 'NONE'); await run(0.05); };
  /** How the sofa on it is turned. */
  const turned = (): Rot => arms.shown()!.load!.turn ?? 0;
  const get = async (): Promise<void> => { await arms.getJack(); await run(0.1); };
  const lift = async (id = 'sofa'): Promise<void> => {
    await get();
    arms.pick(id);
    await run(12, () => !!inArms()?.load);
    await freeAgain();
  };
  const last = (): string | undefined => said.hints.splice(0).at(-1);
  /** Where what is on it would stand if it went straight down. */
  const under = () => underLoad(jack().pose!, 'sofa-back', turned());

  it('is there at once, and lifts what is clicked on: the fox walks to its end, and pumps', async () => {
    await get();
    const { a, ...wheels } = jack().pose!;
    expect([says(), arms.shown()]).toEqual(['🛒 You have a pallet jack. LET GO LIFT SOMETHING', { kind: JACK, at: { ...wheels, a } }]);
    await bar.press('choose');
    arms.update(clock);
    // Small things as well as big ones.
    expect([says(), frames()]).toEqual(['🛒 Tap what you want to lift. CANCEL', [`-3,2 ${AMBER}`, `0,-4 ${AMBER}`, `2.5,0.5 ${AMBER}`]]);
    expect(click(0, -4)).toBe(true);
    arms.update(clock);
    expect([says(), frames()]).toEqual(['🛒 Lifting a sofa… CANCEL', [`0,-4 ${AMBER}`]]);
    let most = 0;
    await run(12, () => { most = Math.max(most, high()); return !!inArms()?.load; });
    expect(most).toBeGreaterThan(0.15);
    // It stands at the end of the sofa by then, and the forks are under that.
    const { x, z } = player.getPosition();
    expect([Math.abs(x) > 2, Math.abs(z + 4) < 0.05]).toEqual([true, true]);
    expect([inArms()?.load?.id, readAllFurniture().has('sofa'), arms.shown()?.load]).toEqual(['sofa', false, { kind: 'sofa-back', turn: expect.any(Number) }]);
    const { rot, ...at } = under();
    expect([Math.abs(at.x) < 0.05, Math.abs(at.z + 4) < 0.05, rot, isAlong('sofa-back', turned())]).toEqual([true, true, 0, true]);
    await freeAgain();
    expect([jack().under, jack().up]).toEqual([null, null]);
    expect([says(), frames().length, told()]).toEqual(['🛒 On your pallet jack: a sofa. ↻ TURN SET IT DOWN', 1, 1]);
  });
  const told = (): number => said.hints.filter((hint) => hint.startsWith('✋')).length;

  it('has the sofa on it as it stood, from whichever end or side it came, and then along the forks', async () => {
    const lifted = async (x: number, z: number): Promise<Array<number | boolean>> => {
      standAt(x, z);
      arms.pick('sofa');
      let was = 0;
      await run(12, () => { was = jack().under?.turn ?? was; return !!inArms()?.load; });
      const { rot } = under();
      // (As it is up, and right after that.)
      const seen = [isAlong('sofa-back', was as Rot), rot, turned() === was];
      await run(0.1);
      seen.push(isAlong('sofa-back', turned()));
      await freeAgain();
      await arms.setItDown();
      writeFurnitureItem(piece('sofa', 'sofa-back', 0, -4));
      await run(0.6);
      return seen;
    };
    await get();
    expect([await lifted(4, -4), await lifted(-4, -4)]).toEqual([[true, 0, true, true], [true, 0, true, true]]);
    // There is no room at its ends any more.
    for (const x of [-3, 3]) writeFurnitureItem(piece(`table${x}`, 'game-table', x, -4));
    expect(await lifted(0, 0)).toEqual([false, 0, true, true]);
  });

  it('lets one thing down as it goes on to lift another', async () => {
    // The fox stands between two chairs, and gets to the one just by turning round.
    enter('home', piece('chair', 'armchair-left', 2.5, 0.5), piece('other', 'armchair-left', -1.5, 0.5));
    await get();
    standAt(0.5, 0.5, Math.PI / 2);
    arms.pick('chair');
    await run(12, () => jack().up! > 0.95, 10);
    const { x } = player.getPosition();
    // (Its stand is right there, whichever of them it is for, and the fox sooner than the chair is down by itself.)
    writeFurnitureItem(piece('other', 'armchair-left', 2 * x - 2.5, 0.5));
    arms.pick('other');
    await run(12, () => high('other') > 0, 10);
    expect([high('chair'), inArms()?.load]).toEqual([0, undefined]);
    await run(12, () => !!inArms()?.load);
    expect([inArms()?.load?.id, high('chair')]).toEqual(['other', 0]);
  });

  it('asks for a piece only once, however long another tab is at the pack', async () => {
    await get();
    const queue: Array<() => void> = [];
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { queue.push(() => done(what())); }) } });
    try {
      arms.pick('sofa');
      await run(12, () => queue.length > 0);
      await run(1);
      expect([queue.length, high() > 0.2, says()]).toEqual([1, true, '🛒 Lifting a sofa… CANCEL']);
      queue[0]();
      await run(0.1);
      expect(inArms()?.load?.id).toBe('sofa');
    } finally {
      vi.stubGlobal('navigator', {});
    }
  });

  it('lifts at its own pace, whatever the frames are like', async () => {
    await get();
    arms.pick('sofa');
    await run(12, () => high() > 0.02);
    const was = high();
    arms.update(clock);
    expect(high()).toBe(was);
    // (The game was out of sight for a while.)
    arms.update(clock += 60_000);
    expect(high() - was).toBeLessThan(0.1);
  });

  it('sets it down where the green frame is, under the forks, and it goes down there from those', async () => {
    await lift();
    standAt(-3.5, -1.5, 0);
    await run(1);
    const [green] = frames();
    expect(green).toContain(GREEN);
    const drawn = jack().drawn()!;
    await arms.setItDown();
    // (The fox has it behind it, and goes on looking where it looks.)
    expect(player.getFacing()).toBe(0);
    await run(0.05);
    const { x, z, rot } = readAllFurniture().get('sofa')!;
    const box = boxAt('sofa-back', { x, z }, rot);
    expect(green).toBe(`${(box.x0 + box.x1) / 2},${(box.z0 + box.z1) / 2} ${GREEN}`);
    expect(Math.hypot(x - drawn.x, z - drawn.z)).toBeLessThan(1);
    expect(high()).toBeGreaterThan(0.1);
    await run(0.6);
    expect(place()).toEqual([x + 0, 0, z + 0]);
    // The jack stays in the paws, with nothing on it.
    expect([says(), inArms()?.load, jack().pose !== null]).toEqual(['🛒 You have a pallet jack. LET GO LIFT SOMETHING', undefined, true]);
    // And it gets it up again as before.
    arms.pick('sofa');
    await run(12, () => high() > 0.15);
    expect(high()).toBeGreaterThan(0.15);
  });

  it('sets it down as near to its forks as can be, however far from the fox, but not further away than that', async () => {
    await lift();
    /** The fox has pushed it up to there. */
    const push = async (z: number): Promise<void> => {
      standAt(-3.5, z);
      jack().pose = { x: -3.5, z: z + HANDLE, a: 0 };
      await run(1);
    };
    deleteFurnitureItem('flowers');
    writeFurnitureItem(piece('other', 'armchair-left', -3.5, -1.5));
    await push(-3.2);
    expect(frames()).toEqual([`-3.5,0.5 ${GREEN}`]);
    // Its forks are at the wall, and what is on them is halfway through that.
    await push(3);
    expect([frames(), says()]).toEqual([[], '🛒 On your pallet jack: a sofa. There is no room for it here. ↻ TURN']);
  });

  it('turns what is on it, and has that along its forks again in the next room', async () => {
    await lift();
    const was = turned();
    await bar.press('turn');
    expect([turned(), isAlong('sofa-back', turned())]).toEqual([(was + 1) % 4, false]);
    enter('next', piece('table', 'game-table', 0, -4));
    arms.update(clock += 500);
    expect([isAlong('sofa-back', turned()), arms.shown()!.at]).toEqual([true, undefined]);
    arms.key();
    await run(0.1);
    expect([...readAllFurniture().values()].map(({ kind }) => kind)).toEqual(['game-table', 'wall-computer', 'sofa-back']);
  });

  it('has that along its forks for a player who comes back to the game, too', async () => {
    await lift();
    const { deps } = arms as unknown as { deps: ConstructorParameters<typeof ArmsUI>[0] };
    arms = new Arms({ ...deps, scene: new THREE.Scene() });
    arms.update(clock += 50);
    expect([arms.shown()!.load!.kind, isAlong('sofa-back', turned())]).toEqual(['sofa-back', true]);
  });

  it('stands in the room once the player lets go of it, and a click on it has it back', async () => {
    await get();
    standAt(-0.7, 1.7, 0.4);
    await run(0.5);
    const was = jack().drawn()!;
    arms.key(true);
    await run(0.2);
    const id = jackHere()!;
    const item = FURNITURE.find((one) => one.id === id)!;
    expect([inArms(), holds(), says(), Math.hypot(item.pos.x - was.x, item.pos.z - was.z) < 1]).toEqual([null, false, '', true]);
    // It goes there from where it was, little by little.
    const seen = place(id);
    expect(Math.hypot(seen[0] - was.x, seen[2] - was.z)).toBeLessThan(Math.hypot(seen[0] - item.pos.x, seen[2] - item.pos.z) / 2);
    await run(0.6);
    expect(place(id)).toEqual([item.pos.x + 0, 0, item.pos.z + 0]);
    // It is a piece like any other for the key and for a click, small ones being picked out.
    arms.choose();
    arms.update(clock);
    expect(frames()).toHaveLength(3);
    arms.pick(id);
    await run(6, () => inArms() !== null);
    expect([inArms(), arms.shown(), readAllFurniture().has(id)]).toEqual([{ kind: JACK, id, room: 'home' }, { kind: JACK, at: standingJack(item) }, false]);
    // Without Shift the key does something else, and with it nothing else.
    await freeAgain();
    arms.key();
    arms.update(clock += 500);
    expect(says()).toContain('Tap what you want to lift');
    arms.cancel();
    // (Taking hold of it is nothing to say anything about.)
    expect(told()).toBe(0);
    await bar.press('leave');
    last();
    arms.key(true);
    await run(0.1);
    expect([inArms(), jackHere(), last()]).toEqual([null, id, undefined]);
  });

  it('is put away where one stands already, or what is on it stays', async () => {
    await get();
    writeFurnitureItem(piece('other', JACK, 4, 4));
    last();
    arms.key(true);
    await run(0.1);
    expect([inArms(), jackHere(), last()]).toEqual([null, 'other', '🛒 It is put away. There is another one on the PACK page of your phone whenever you need it.']);
    deleteFurnitureItem('other');
    await lift('chair');
    last();
    arms.key(true);
    await run(0.1);
    expect([inArms()?.load?.id, last()]).toEqual(['chair', 'There is something on your pallet jack. Set that down first.']);
  });

  it('is fetched if one stands in this room, and else there is a new one', async () => {
    writeFurnitureItem(piece('other', JACK, 3, 4));
    await arms.getJack();
    expect([inArms(), player.getDevicePhase()]).toEqual([null, 'APPROACH']);
    await run(8, () => inArms() !== null);
    expect(inArms()?.id).toBe('other');
    await freeAgain();
    // With one in hand there is no other, and that stays where it is.
    const { at } = arms.shown()!;
    standAt(-3, 3);
    await arms.getJack();
    expect([inArms()?.id, last(), arms.shown()!.at]).toEqual(['other', 'Your arms are full. Set down what you have in them first.', at]);
    await arms.setItDown();
    expect(last()).toBe('You have nothing in your arms.');
    // One that nobody can get to stays there.
    store.clear();
    otherTab({ key: null });
    const wall = ([[0, 1.5, 0], [0, -1.5, 0], [1.5, 0, 1], [-1.5, 0, 1]] as const).map(([x, z, rot], i) => piece(`w${i}`, 'sofa-back', 3 + x, 3 + z, rot));
    enter('home', piece('other', JACK, 3, 3), ...wall);
    await get();
    expect([inArms()?.kind, inArms()?.id === 'other', readAllFurniture().has('other')]).toEqual([JACK, false, true]);
    // Nor does the last thing in a room go.
    store.clear();
    otherTab({ key: null });
    enter('store', piece('other', JACK, 3, 3));
    deleteFurnitureItem('computer');
    await get();
    expect([inArms()?.kind, readAllFurniture().has('other'), said.hints]).toEqual([JACK, true, []]);
  });

  it('is nothing for who sits or swims', async () => {
    for (const how of [() => vi.spyOn(player, 'getSeatedSeatId').mockReturnValue('chair'), () => vi.spyOn(player, 'isSwimming').mockReturnValue(true)]) {
      const mocked = how();
      await arms.getJack();
      expect([inArms(), last()]).toEqual([null, 'Get up first, and then get your pallet jack.']);
      mocked.mockRestore();
    }
  });

  it('lets down what it was lifting if the player walks off or calls it off, or somebody else is faster', async () => {
    await get();
    for (const ends of ['walks off', 'Esc', 'its button', 'gone'] as const) {
      arms.pick('sofa');
      await run(12, () => high() > 0.1);
      expect([ends, inArms()?.load, says()]).toEqual([ends, undefined, '🛒 Lifting a sofa… CANCEL']);
      if (ends === 'gone') deleteFurnitureItem('sofa');
      else if (ends === 'Esc') expect(arms.cancel()).toBe(true);
      else if (ends === 'its button') await bar.press('cancel');
      else player.releaseDevice();
      await run(0.3);
      if (ends !== 'gone') expect([high(), readAllFurniture().has('sofa'), last()]).toEqual([0, true, undefined]);
      await run(2);
      expect([ends, inArms()?.load, says(), frames(), jack().up]).toEqual([ends, undefined, '🛒 You have a pallet jack. LET GO LIFT SOMETHING', [], null]);
    }
    expect([last(), player.getDevicePhase()]).toEqual(['Somebody else was faster.', 'NONE']);
  });

  it('leaves nothing in the air in the next room that is called the same, whether it was just lifted or set down', async () => {
    /** Into another room, with a sofa in the same place: World takes that as it is. */
    const go = (id: string): void => {
      const [sofa, { x, z, rot }] = [groups.get('sofa')!, readAllFurniture().get('sofa')!];
      enter(id, piece('sofa', 'sofa-back', x, z, rot));
      groups.set('sofa', sofa);
    };
    const stands = async (): Promise<void> => {
      const { x, z } = readAllFurniture().get('sofa')!;
      for (let i = 0; i < 12; i++) {
        await run(0.05);
        expect([place(), jack().under, jack().up, jack().stroke]).toEqual([[x, 0, z], null, null, 0]);
      }
    };
    const putDown = async (): Promise<void> => {
      await lift();
      standAt(-3.5, -1.5, 0);
      await run(1);
      await arms.setItDown();
      await run(0.1);
      expect(high()).toBeGreaterThan(0.1);
    };
    await get();
    arms.pick('sofa');
    await run(12, () => high() > 0.1);
    go('next');
    await stands();
    await putDown();
    go('home');
    await stands();
    // Or it stands somewhere else in there.
    await putDown();
    enter('next', piece('sofa', 'sofa-back', 3, 3));
    await stands();
  });

  it('has what was set down on the floor, though the player lets go of the jack right after that', async () => {
    await lift();
    standAt(-3.5, -1.5, 0);
    await run(1);
    await arms.setItDown();
    await run(0.1);
    expect(high()).toBeGreaterThan(0.1);
    arms.key(true);
    await run(0.1);
    const left = jackHere()!;
    expect([high() > 0, inArms()]).toEqual([true, null]);
    await run(0.6);
    const { x, z } = readAllFurniture().get('sofa')!;
    const { x: jackX, z: jackZ } = readAllFurniture().get(left)!;
    expect([place(), place(left)]).toEqual([[x, 0, z], [jackX, 0, jackZ]]);
  });

  it('has nothing to do any more with what goes into the arms after that', async () => {
    await get();
    standAt(-4, -4);
    arms.pick('sofa');
    await run(12, () => high() > 0.1);
    // (That lies on the forks another way than a chair is held.)
    expect(jack().under!.turn).not.toBe(frontToFox('armchair-left'));
    player.releaseDevice();
    await run(1);
    arms.key(true);
    await run(0.1);
    // (As in a browser, where whoever wants the pack is told when it is theirs.)
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { setTimeout(() => done(what())); }) } });
    try {
      arms.pick('chair');
      await run(8, () => player.getDevicePhase() === 'ENGAGED');
      await new Promise((done) => { setTimeout(done, 5); });
      arms.update(clock += 50);
      expect(arms.shown()).toEqual({ kind: 'armchair-left', turn: frontToFox('armchair-left') });
    } finally {
      vi.stubGlobal('navigator', {});
    }
  });

  it('says why it does not lift something', async () => {
    writeFurnitureItem(piece('other', JACK, 4, 4));
    writeFurnitureItem(piece('trunk', 'storage-trunk', 4, -4));
    await arms.getJack();
    player.releaseDevice();
    await run(0.1);
    // (They fetched none, so there is one in the room.)
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: { kind: JACK, id: 'jack', room: 'home' } }));
    otherTab({ key: 'ssf-ore-pack' });
    await run(0.1);
    for (const [id, why] of [['other', 'You have a pallet jack already.'], ['trunk', 'That has to stay where it is.']]) {
      arms.pick(id);
      expect(last()).toBe(why);
    }
    const wall = ([[0, 1.5, 0], [0, -1.5, 0], [2.5, 0, 1], [-2.5, 0, 1]] as const).map(([x, z, rot], i) => piece(`w${i}`, 'storage-trunk', x, z, rot));
    enter('home', piece('sofa', 'sofa-back', 0, 0), ...wall, ...wall.map((one) => ({ ...one, id: `${one.id}b`, pos: { x: one.pos.x + (one.rot ? 0 : 1), z: one.pos.z } })), ...wall.map((one) => ({ ...one, id: `${one.id}c`, pos: { x: one.pos.x - (one.rot ? 0 : 1), z: one.pos.z } })));
    standAt(4, 4);
    arms.pick('sofa');
    expect([last(), frames()]).toEqual(['There is no room there to get your pallet jack under it.', []]);
    enter('bare walls', piece('trunk', 'storage-trunk', 4, -4));
    arms.choose();
    expect(last()).toBe('There is nothing here to lift with it.');
  });
});

describe('🏬 a rack', () => {
  /** (It stands in the middle, with its front to −z, where its left is at +x.) */
  const rack = piece('rack', 'cargo-rack', 0, 0);
  const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
  /** A crate in this bay, or on the floor there. */
  const crate = (id: string, at: number | { x: number; z: number }): void =>
    writeCrate(id, label, { ...piece(id, 'cargo-crate', 4, 4), ...(typeof at === 'number' ? { bay: bayOf('rack', at) } : { pos: at }) });
  /** One in the arms, or on a jack. */
  const bring = async (how: 'arms' | 'jack', room = 'home'): Promise<void> => {
    const one = { kind: 'cargo-crate', id: 'crate-x', room, crate: { label, ore: { iron: 3 } } };
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: how === 'arms' ? one : { kind: JACK, id: 'jack', room, load: one } }));
    otherTab({ key: null });
    await run(0.1);
  };
  /** The boxes in the racks, with how high their middle is, and the frames on the floor. */
  const boxes = (): string[] => scene.children.filter((it) => it instanceof THREE.Mesh && it.visible && it.material.opacity < 0.5)
    .map((it) => `${[it.position.x, it.position.y, it.position.z].map((n) => Math.round(n * 100) / 100 + 0).join()} ${(it as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.getHexString()}`).sort();
  const last = (): string | undefined => said.hints.splice(0).at(-1);
  const bayNow = (id = 'crate-x'): string | undefined => readAllFurniture().get(id)?.bay;
  /** How much is in the crate in this bay. */
  const crateIn = (bay: string): number | undefined => {
    const id = [...readAllFurniture()].find(([, item]) => item.bay === bay)?.[0];
    return id === undefined ? undefined : crateOf(id)!.ore.iron;
  };
  const place = (id = 'crate-x'): number[] => groups.get(id)!.position.toArray().map((n) => Math.round(n * 1000) / 1000 + 0);
  /** (The walk that this gives up says so.) */
  const stand = (x: number, z: number, facing = 0): void => {
    standAt(x, z, facing);
    said.hints.length = 0;
  };
  beforeEach(() => {
    enter('home', rack, piece('sofa', 'sofa-back', 0, -5));
    stand(2.5, -2);
    arms.update(clock += 500);
  });

  it('has a crate from the arms in the bay that the fox looks at, or in the next one', async () => {
    await bring('arms');
    stand(0.5, -1.2, 0);
    await run(0.6);
    expect([boxes(), says()]).toEqual([[`0.5,0.52,0 ${GREEN}`], '✋ In your arms: a crate with 3 iron ore. ↻ ANOTHER BAY PUT IT IN BAY 1']);
    const seen = [];
    for (let i = 0; i < 4; i++) {
      await bar.press('turn');
      await run(0.1);
      seen.push(boxes()[0], says().slice(-5));
    }
    expect(seen).toEqual([`0.5,1.52,0 ${GREEN}`, 'BAY 3', `-0.5,0.52,0 ${GREEN}`, 'BAY 2', `-0.5,1.52,0 ${GREEN}`, 'BAY 4', `0.5,0.52,0 ${GREEN}`, 'BAY 1']);
    // Turned on, and away from the rack and back again, it is the first one again.
    await bar.press('turn');
    const { turn } = arms.shown()!;
    stand(0.5, -1.2, Math.PI);
    await run(0.6);
    expect([boxes()[0].split(',')[1], says()]).toEqual(['0.03', expect.stringMatching(/↻ TURN SET IT DOWN$/)]);
    stand(-0.5, -1.2, 0);
    await run(0.6);
    expect([boxes(), arms.shown()!.turn]).toEqual([[`-0.5,0.52,0 ${GREEN}`], turn]);
    // There it goes, and the fox stays where it is.
    arms.key();
    await run(0.1);
    expect([inArms(), readAllFurniture().get('crate-x'), says(), boxes()]).toEqual([
      null, { kind: 'cargo-crate', x: -0.5, z: 0, rot: 0, movable: true, bay: 'rack:1' }, '', []]);
    expect([crateOf('crate-x')!.ore.iron, player.getDevicePhase(), player.getPosition().z, Math.abs(player.getFacing()) < 0.01]).toEqual([3, 'NONE', -1.2, true]);
  });

  it('has only its free bays shown, and none for anything but a crate', async () => {
    for (const no of [0, 1, 2]) crate(`crate-${no}`, no);
    await bring('arms');
    stand(0.5, 1.2, Math.PI);
    await run(0.6);
    expect(boxes()).toEqual([`-0.5,1.52,0 ${GREEN}`]);
    await bar.press('turn');
    await run(0.1);
    expect([boxes(), says().slice(-5)]).toEqual([[`-0.5,1.52,0 ${GREEN}`], 'BAY 4']);
    // Somebody else puts one there: with none left it goes on the floor.
    crate('crate-3', 3);
    await run(0.6);
    expect([boxes()[0].split(',')[1], says()]).toEqual(['0.03', expect.stringMatching(/SET IT DOWN$/)]);
    deleteFurnitureItem('crate-0');
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: { kind: 'parasol', id: 'a', room: 'home' } }));
    otherTab({ key: null });
    await run(0.6);
    expect([boxes()[0].split(',')[1], says()]).toEqual(['0.03', expect.stringMatching(/a parasol\. ↻ TURN SET IT DOWN$/)]);
  });

  it('has room for a crate where the floor of the room has none', async () => {
    for (let i = 0; i < MAX_CRATES; i++) crate(`crate-${i}`, { x: -5 + (i % 11), z: i < 12 ? 4 : 5 });
    await bring('arms');
    stand(3, -2, Math.PI / 2);
    await run(0.6);
    expect([boxes(), says()]).toEqual([[], `✋ In your arms: a crate with 3 iron ore. ${MANY_CRATES} ↻ TURN`]);
    await arms.setItDown();
    expect([last(), inArms()?.id]).toEqual([MANY_CRATES, 'crate-x']);
    stand(0.5, -1.2, 0);
    await run(0.6);
    expect(says()).toMatch(/3 iron ore\. ↻ ANOTHER BAY PUT IT IN BAY 1$/);
    await arms.setItDown();
    expect([bayNow(), inArms(), last()]).toEqual(['rack:0', null, undefined]);
  });

  it('gets a crate only from who is still there by the time that the pack is theirs, and nothing else', async () => {
    const queue: Array<() => void> = [];
    const late = async (then: () => void): Promise<unknown[]> => {
      await bring('arms');
      stand(0.5, -1.2, 0);
      await run(0.6);
      vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { queue.push(() => done(what())); }) } });
      void arms.setItDown();
      then();
      queue.splice(0).forEach((next) => next());
      await run(0.1);
      vi.stubGlobal('navigator', {});
      return [inArms()?.id, bayNow(), last()];
    };
    try {
      expect(await late(() => stand(3, -3, 1))).toEqual(['crate-x', undefined, undefined]);
      // (A step to the side is nothing.)
      expect(await late(() => stand(0.9, -1.4, 1))).toEqual([undefined, 'rack:0', undefined]);
      deleteFurnitureItem('crate-x');
      // Nor does it go where somebody else has taken the rack meanwhile, or turned it.
      for (const moved of [{ pos: { x: 3, z: 0 } }, { pos: { x: 0, z: 3 } }, { pos: { x: 1, z: 0 }, rot: 2 as const }]) {
        expect(await late(() => writeFurnitureItem({ ...rack, ...moved }))).toEqual(['crate-x', undefined, 'Somebody else was faster.']);
        writeFurnitureItem(rack);
      }
      const parasol = (): void => { store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: { kind: 'parasol', id: 'parasol', room: 'home' } })); };
      expect([await late(parasol), readAllFurniture().has('parasol')]).toEqual([['parasol', undefined, undefined], false]);
      // On the floor it is set down wherever the fox is by then.
      await bring('arms');
      stand(-3, 3, 0);
      await run(0.6);
      vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { queue.push(() => done(what())); }) } });
      void arms.setItDown();
      stand(3, 3, 0);
      queue.splice(0).forEach((next) => next());
      await run(0.1);
      expect([inArms(), readAllFurniture().get('crate-x')!.x > 2]).toEqual([null, true]);
    } finally {
      vi.stubGlobal('navigator', {});
    }
  });

  it('takes a crate in the bay that its frame was in, or not at all, for as long as the player has not seen it change', async () => {
    const ends = [
      ['another crate is in there', [], () => crate('crate-y', 0)],
      // (Then there is none left, and the frame would go on the floor.)
      ['that was the last one', [1, 2, 3], () => crate('crate-y', 0)],
      ['the rack stands elsewhere', [], () => writeFurnitureItem({ ...rack, pos: { x: 3, z: 3 } })],
      ['the rack is a little further on', [], () => writeFurnitureItem({ ...rack, pos: { x: 0.5, z: 0 } })],
      ['the rack is turned round', [], () => writeFurnitureItem({ ...rack, rot: 2 })],
      ['the rack is gone', [], () => deleteFurnitureItem('rack')],
    ] as const;
    for (const what of ['arms', 'jack'] as const) {
      for (const how of ['by the button', 'by the key'] as const) {
        for (const [why, others, then] of ends) {
          store.clear();
          otherTab({ key: null });
          enter('home', rack);
          for (const no of others) crate(`crate-${no}`, no);
          await bring(what);
          stand(0.5, -1.3, 0);
          await run(0.6);
          expect([why, boxes()]).toEqual([why, [`0.5,0.52,0 ${GREEN}`]]);
          then();
          if (how === 'by the key') arms.key();
          else void bar.press('down');
          await run(0.1);
          expect([what, how, why, last(), readAllFurniture().has('crate-x')]).toEqual([what, how, why, 'Somebody else was faster.', false]);
          await run(2);
          expect([what, how, why, cargo(inArms())?.id, last(), player.getDevicePhase()]).toEqual([what, how, why, 'crate-x', undefined, 'NONE']);
        }
      }
    }
  });

  it('takes none in a bay that had something in it as it was picked at the rack, whatever comes of that then', async () => {
    crate('crate-y', 0);
    const queue: Array<() => void> = [];
    await bring('arms');
    stand(0.5, -1.2, 0);
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { queue.push(() => done(what())); }) } });
    try {
      void arms.setItDown('rack:0');
      deleteFurnitureItem('crate-y');
      writeFurnitureItem({ ...rack, pos: { x: 3, z: 3 } });
      queue.splice(0).forEach((next) => next());
      await run(0.1);
      expect([inArms()?.id, bayNow(), last()]).toEqual(['crate-x', undefined, 'Somebody else was faster.']);
    } finally {
      vi.stubGlobal('navigator', {});
    }
  });

  it('has the frame in the next bay by the time that the player can press another key', async () => {
    await bring('arms');
    stand(0.5, -1.2, 0);
    await run(0.6);
    // (They took a step just now, so that everything was looked at.)
    stand(0.45, -1.2, 0);
    await run(0.12);
    for (const [bay, box] of [['BAY 3', '0.5,1.52,0'], ['BAY 2', '-0.5,0.52,0'], ['BAY 4', '-0.5,1.52,0']]) {
      arms.turnIt();
      arms.update(clock += 16);
      expect([says().slice(-5), boxes()]).toEqual([bay, [`${box} ${GREEN}`]]);
    }
    arms.key();
    await run(0.1);
    expect([inArms(), bayNow()]).toEqual([null, 'rack:3']);
  });

  it('forgets the frame that is not to be seen any more', async () => {
    await bring('arms');
    stand(0.5, -1.2, 0);
    await run(0.6);
    atHand = false;
    await run(0.1);
    stand(-3, 3, 0);
    atHand = true;
    arms.key();
    await run(0.1);
    expect([inArms(), bayNow(), readAllFurniture().get('crate-x')!.x < -2]).toEqual([null, undefined, true]);
  });

  it('takes nothing of who may not use the racks: there is no frame in it, and the bar says why', async () => {
    letUse('nobody', true);
    edits = false;
    for (const what of ['arms', 'jack'] as const) {
      await bring(what);
      stand(0.5, -1.2, 0);
      await run(0.6);
      expect([boxes(), says()]).toEqual([[], expect.stringMatching(new RegExp(`a crate with 3 iron ore\\. ${NOT_FOR_YOU} ↻ TURN$`))]);
      // Nor is it set down on the floor there by who tries all the same, nor put in from the panel.
      for (const bay of [undefined, 'rack:0']) {
        if (bay === undefined) arms.key();
        else void arms.setItDown(bay);
        await run(0.1);
        expect([what, bay, last(), readAllFurniture().has('crate-x'), player.getDevicePhase()]).toEqual([what, bay, NOT_FOR_YOU, false, 'NONE']);
      }
    }
    // Turned away from it, they have their frame on the floor.
    await bring('arms');
    stand(0.5, -1.2, Math.PI);
    await run(0.6);
    expect([boxes()[0].split(',')[1], says()]).toEqual(['0.03', expect.stringMatching(/3 iron ore\. ↻ TURN SET IT DOWN$/)]);
    // And who may edit the room uses its racks whatever that says.
    edits = true;
    stand(0.5, -1.2, 0);
    await run(0.6);
    expect(says()).toMatch(/PUT IT IN BAY 1$/);
  });

  it('gives the room its share of what is in a crate, as the bar says, and not if that is another by then', async () => {
    askShare(10, true);
    const heavy = async (how: 'arms' | 'jack'): Promise<void> => {
      const one = { kind: 'cargo-crate', id: 'crate-x', room: 'other', crate: { label, ore: { iron: 21 } } };
      store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: how === 'arms' ? one : { kind: JACK, id: 'jack', room: 'other', load: one } }));
      otherTab({ key: null });
      await run(0.1);
      stand(0.5, -1.2, 0);
      await run(0.6);
    };
    await heavy('arms');
    expect(says()).toMatch(/a crate with 21 iron ore\. ↻ ANOTHER BAY PUT IT IN BAY 1$/);
    edits = false;
    await run(0.1);
    expect(says()).toMatch(/21 iron ore\. 2 units of that are for this room\. ↻ ANOTHER BAY PUT IT IN BAY 1$/);
    const shares = (): unknown[] => [inArms() !== null, roomsShare().ore.iron, last()];
    // The panel said so, and then somebody asked for less, or while another tab has the pack.
    const told = quoteFor(inArms(), { editsRoom: () => edits, isAt: () => false });
    askShare(20, true);
    await run(0.1);
    void arms.setItDown('rack:0', told);
    await run(0.1);
    expect(shares()).toEqual([true, 0, undefined]);
    askShare(10, true);
    await run(0.1);
    const queue: Array<() => void> = [];
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { queue.push(() => done(what())); }) } });
    try {
      arms.key();
      askShare(20, true);
      queue.splice(0).forEach((next) => next());
      await run(0.1);
    } finally {
      vi.stubGlobal('navigator', {});
    }
    expect(shares()).toEqual([true, 0, undefined]);
    expect(says()).toContain('1 unit of that is for this room.');
    arms.key();
    await run(0.1);
    expect([...shares(), crateIn('rack:0')]).toEqual([false, 1, undefined, 20]);
    // On the floor none of it is, so that is all the same there.
    askShare(10, true);
    await heavy('arms');
    stand(0, 3, 0);
    await run(0.6);
    expect(says()).toMatch(/21 iron ore\. ↻ TURN SET IT DOWN$/);
    vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { queue.push(() => done(what())); }) } });
    try {
      arms.key();
      askShare(20, true);
      queue.splice(0).forEach((next) => next());
      await run(0.1);
    } finally {
      vi.stubGlobal('navigator', {});
    }
    expect(shares()).toEqual([false, 1, undefined]);
    // On the way there with a jack, too.
    askShare(10, true);
    for (const share of [20, 10] as const) {
      await heavy('jack');
      void bar.press('down');
      await run(0.3);
      expect(says()).toMatch(/Putting it in bay/);
      askShare(share, true);
      await run(12, () => player.getDevicePhase() === 'NONE');
      expect([share, inArms()!.load === undefined, roomsShare().ore.iron]).toEqual(share === 20 ? [20, false, 1] : [10, true, 3]);
      askShare(10, true);
      last();
    }
  });

  it('puts in what the bar said last, or nothing: no other crate, nothing else in it, and for no other share', async () => {
    edits = false;
    const has = (ore: Record<string, number>, id = 'crate-x'): void => {
      store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: { kind: 'cargo-crate', id, room: 'other', crate: { label, ore } } }));
    };
    const nineAtTen = async (): Promise<void> => {
      askShare(10, true);
      has({ iron: 9 });
      otherTab({ key: null });
      await run(0.1);
      stand(0.5, -1.2, 0);
      await run(0.6);
      expect(says()).toMatch(/a crate with 9 iron ore\. ↻ ANOTHER BAY PUT IT IN BAY 1$/);
    };
    // (None of it is for the room, neither before nor after, but it counts for the units that come next.)
    const changes: Array<[string, () => void]> = [
      ['a tenth, and then a twentieth', () => askShare(20, true)], ['a tenth, and then nothing', () => askShare(0, true)],
      ['fewer in it', () => has({ iron: 4 })], ['something else in it', () => has({ ice: 9 })], ['another crate', () => has({ iron: 9 }, 'crate-y')],
    ];
    for (const by of [() => arms.key(), () => void bar.press('down')]) {
      for (const [what, change] of changes) {
        await nineAtTen();
        // The screen has yet to say so.
        change();
        by();
        await run(0.1);
        expect([what, inArms() !== null, crateIn('rack:0'), last()]).toEqual([what, true, undefined, undefined]);
      }
    }
    // Nor for who could edit the room until then, so that nothing was asked of them.
    edits = true;
    await nineAtTen();
    edits = false;
    arms.key();
    await run(0.1);
    expect([inArms() !== null, crateIn('rack:0'), last()]).toEqual([true, undefined, undefined]);
    // Or one of them is for the room by then: that player put something in at another computer, too.
    await nineAtTen();
    noteCrateCount(shareIdOf('home'), 'other', { in: noOre(), out: noOre(), tally: 10 });
    arms.key();
    await run(0.1);
    expect([inArms() !== null, crateIn('rack:0'), last()]).toEqual([true, undefined, undefined]);
    expect(says()).toContain('9 iron ore. 1 unit of that is for this room.');
    // What the bar says after a press of another button holds, too, before there is a frame.
    has({ iron: 40 });
    otherTab({ key: null });
    await run(0.1);
    expect(says()).toContain('40 iron ore. 4 units of that are for this room.');
    askShare(20, true);
    await bar.press('turn');
    expect(says()).toContain('40 iron ore. 2 units of that are for this room.');
    await bar.press('down');
    expect([inArms(), crateIn('rack:0'), roomsShare().ore.iron]).toEqual([null, 38, 2]);
  });

  it('gives a crate to whoever clicks on it, or stands before it, the upper of two first', async () => {
    crate('crate-a', 0);
    crate('crate-b', 2);
    crate('crate-c', 1);
    // A click on the one that is up there, along the floor behind it.
    arms.choose();
    arms.update(clock);
    expect(boxes()).toEqual([`-0.5,0.52,0 ${AMBER}`, `0.5,0.52,0 ${AMBER}`, `0.5,1.52,0 ${AMBER}`]);
    // (A frame up there says nothing of the floor under it.)
    groups.get('rack')!.children[0].scale.setScalar(0.01);
    groups.get('rack')!.updateMatrixWorld(true);
    expect(clickOn(new THREE.Raycaster(new THREE.Vector3(-0.95, 5, 0), new THREE.Vector3(0, -1, 0)))).toBe(false);
    expect(clickOn(new THREE.Raycaster(new THREE.Vector3(0.5, 1.4, -4), new THREE.Vector3(0, 0, 1)))).toBe(true);
    expect(boxes()).toEqual([`0.5,1.52,0 ${AMBER}`]);
    await run(8, () => holds());
    expect([inArms()?.id, Math.abs(player.getPosition().x - 0.5) < 0.7, player.getPosition().z < -0.5]).toEqual(['crate-b', true, true]);
    await run(0.6, () => player.getDevicePhase() === 'NONE');
    await arms.setItDown('rack:2');
    await run(0.1);
    // From behind, by the key.
    stand(0.4, 1.1, Math.PI);
    arms.key();
    await run(4, () => holds());
    expect([inArms()?.id, player.getPosition().z > 0.5, Math.cos(player.getFacing()) < -0.9]).toEqual(['crate-b', true, true]);
    await run(0.6, () => player.getDevicePhase() === 'NONE');
    await arms.setItDown('rack:3');
    await run(0.1);
    stand(0.5, 1.1, Math.PI);
    arms.key();
    await run(4, () => holds());
    expect(inArms()?.id).toBe('crate-a');
  });

  describe('🗄️ for machines', () => {
    const slots = piece('slots', 'machine-rack', 0.5, 0.5);
    const inSlot = (id: string, kind: FurnitureItem['kind'], no: number): void => writeFurnitureItem({ ...piece(id, kind, 0, 0), bay: bayOf('slots', no) });
    /** What is in the slots from this one up. (It has another name, coming from another room.) */
    const from = (no: number): string | undefined => [...readAllFurniture()].find(([, { bay }]) => bay === bayOf('slots', no))?.[0];
    const hold = async (arms_: object): Promise<void> => {
      store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: arms_ }));
      otherTab({ key: null });
      await run(0.1);
    };
    beforeEach(() => {
      enter('home', slots, piece('sofa', 'sofa-back', 0, -5));
      stand(3, -2.5);
      arms.update(clock += 500);
    });

    it('has a small one from the arms in whichever slot is free, and out of that again', async () => {
      inSlot('cell', 'fuel-cell', 0);
      await hold({ kind: 'scrubber-small', id: 'x', room: 'other' });
      stand(0.5, -0.7, 0);
      await run(0.6);
      expect([boxes(), says()]).toEqual([[`0.5,1.34,0.5 ${GREEN}`], '✋ In your arms: a small air scrubber. ↻ ANOTHER SLOT PUT IT IN SLOT 3']);
      await bar.press('turn');
      await run(0.1);
      expect([boxes(), says().slice(-6)]).toEqual([[`0.5,1.84,0.5 ${GREEN}`], 'SLOT 4']);
      arms.key();
      await run(0.1);
      const id = from(3)!;
      expect([inArms(), readAllFurniture().get(id)]).toEqual([null, { kind: 'scrubber-small', x: 0.5, z: 0.5, rot: 0, movable: true, bay: 'slots:3' }]);
      // Behind the rack it goes on the floor.
      await hold({ kind: 'scrubber-small', id: 'y', room: 'other' });
      stand(0.5, 1.7, Math.PI);
      await run(0.6);
      expect(says()).toMatch(/↻ TURN SET IT DOWN$|There is no room/);
      await hold({});
      // Out it comes from the front, too, whichever side the fox is on.
      stand(0.5, 1.7, Math.PI);
      arms.pick(id);
      await run(9, () => holds());
      expect([inArms()?.id, readAllFurniture().has(id), player.getPosition().z < 0]).toEqual([id, false, true]);
    });

    it('has a bigger one on a jack in the slots that are free together, and in no others', async () => {
      inSlot('small', 'fuel-cell-small', 1);
      await hold({ kind: JACK, id: 'jack', room: 'home', load: { kind: 'air-scrubber', id: 'x', room: 'other' } });
      stand(0.5, -0.8, 0);
      await run(0.6);
      expect(says()).toBe('🛒 On your pallet jack: an air scrubber. ↻ ANOTHER SLOT PUT IT IN SLOTS 3 TO 4');
      void arms.setItDown('slots:0');
      await run(0.1);
      expect([last(), inArms()?.load?.id]).toEqual(['Somebody else was faster.', 'x']);
      void arms.setItDown('slots:2');
      await run(0.2);
      expect(says()).toBe('🏬 Putting it in slots 3 to 4… CANCEL');
      await run(12, () => inArms()?.load === undefined);
      expect([inArms()?.load, readAllFurniture().get(from(2)!)?.kind, from(1)]).toEqual([undefined, 'air-scrubber', 'small']);
    });

    it('lets no click through to what is behind it: it is closed there', async () => {
      writeFurnitureItem(piece('chair', 'armchair-left', 0.5, 3));
      const click = async (): Promise<unknown[]> => {
        arms.choose();
        arms.update(clock);
        const at = new THREE.Raycaster(new THREE.Vector3(0.3, 0.5, -3), new THREE.Vector3(0, 0, 1));
        const did = [clickOn(at), player.getDevicePhase()];
        arms.cancel();
        return [...did, last()];
      };
      groups.get('slots')!.children[0].scale.setScalar(1.2);
      groups.get('slots')!.updateMatrixWorld(true);
      expect(await click()).toEqual([true, 'NONE', TOO_BIG]);
      // (There it stands, for whoever clicks past the rack.)
      groups.get('slots')!.children[0].scale.setScalar(0.01);
      groups.get('slots')!.updateMatrixWorld(true);
      expect((await click())[1]).not.toBe('NONE');
    });

    it('is not lifted itself with something in it, and one of its machines not without a jack, if that is too big', async () => {
      inSlot('cell', 'fuel-cell', 0);
      arms.pick('cell');
      await run(0.1);
      expect([last(), inArms()]).toEqual([TOO_BIG, null]);
      await hold({ kind: JACK, id: 'jack', room: 'home' });
      arms.pick('slots');
      await run(0.1);
      expect(last()).toBe('There is something in that rack. Take that out first.');
      deleteFurnitureItem('cell');
      arms.pick('slots');
      await run(12, () => inArms()?.load !== undefined);
      expect([inArms()?.load?.kind, readAllFurniture().has('slots')]).toEqual(['machine-rack', false]);
    });
  });

  it('lets a click on one of its bars through to what is right behind that, if it has to stay itself', async () => {
    crate('crate-a', 0);
    writeFurnitureItem(piece('trunk', 'storage-trunk', -0.5, 2));
    writeFurnitureItem(piece('chair', 'armchair-left', -0.5, 4));
    /** What the player goes to after a click through the rack, or what they hear of it. */
    const through = (x: number): string | undefined => {
      // (It has its box before the crate in it, and the free bay beside that.)
      groups.get('rack')!.children[0].scale.set(1.5, 1, 1.1);
      groups.get('rack')!.updateMatrixWorld(true);
      arms.choose();
      arms.update(clock);
      expect(clickOn(new THREE.Raycaster(new THREE.Vector3(x, 0.5, -3), new THREE.Vector3(0, 0, 1)))).toBe(true);
      const goes = player.getDevicePhase() === 'NONE' ? [] : boxes();
      arms.cancel();
      return goes.at(0) ?? last();
    };
    expect(through(0.3)).toBe(`0.5,0.52,0 ${AMBER}`);
    // Nothing shines through the trunk, nor did they mean that.
    expect(through(-0.3)).toBe(TOO_BIG);
    deleteFurnitureItem('trunk');
    expect(through(-0.3)).toBe(`-0.5,0.03,4 ${AMBER}`);
    await arms.getJack();
    await run(0.1);
    expect(through(0.3)).toBe(`0.5,0.52,0 ${AMBER}`);
    deleteFurnitureItem('chair');
    expect(through(-0.3)).toBe('There is something in that rack. Take that out first.');
    // One that can go is meant itself.
    crate('crate-a', { x: 0.3, z: 2 });
    expect(through(0.3)).toBe(`0,0.03,0 ${AMBER}`);
  });

  it('stays where it is with something in it, and moves on a jack with nothing', async () => {
    crate('crate-a', 0);
    await arms.getJack();
    await run(0.1);
    arms.pick('rack');
    expect(last()).toBe('There is something in that rack. Take that out first.');
    deleteFurnitureItem('crate-a');
    arms.pick('rack');
    await run(12, () => !!inArms()?.load);
    expect(inArms()?.load).toMatchObject({ kind: 'cargo-rack', id: 'rack' });
  });

  describe('and a pallet jack', () => {
    const onIt = (): string | undefined => inArms()?.load?.id;
    const freeAgain = async (): Promise<void> => { await run(1, () => player.getDevicePhase() === 'NONE'); await run(0.05); };

    it('has a crate come out over the floor before it, and go back in there, with the fox behind the jack', async () => {
      crate('crate-a', 2);
      await arms.getJack();
      await run(0.1);
      stand(3, -3);
      arms.pick('crate-a');
      arms.update(clock);
      expect([boxes(), says()]).toEqual([[`0.5,1.52,0 ${AMBER}`], '🛒 Lifting a crate… CANCEL']);
      const way: number[][] = [];
      await run(12, () => { if (groups.has('crate-a')) way.push(place('crate-a')); return !!onIt(); });
      // It is out before the rack before it goes down.
      const moved = way.filter(([, y, z]) => y !== 1.1 || z !== 0);
      expect(moved.length).toBeGreaterThan(5);
      for (const [x, y, z] of moved) expect([x, y > 1.09 || z < -0.95]).toEqual([0.5, true]);
      expect([onIt(), readAllFurniture().has('crate-a'), moved.at(-1)![1] < 0.4]).toEqual(['crate-a', false, true]);
      const { x, z } = player.getPosition();
      expect([Math.abs(x - 0.5) < 0.05, z < -2.5, isAlong('cargo-crate', arms.shown()!.load!.turn ?? 0)]).toEqual([true, true, true]);
      await freeAgain();
      // From anywhere before the rack it goes back to where it can swing round to the bay.
      stand(-0.4, -1.3, 0);
      await run(1);
      expect([boxes(), says()]).toEqual([[`-0.5,0.52,0 ${GREEN}`], expect.stringMatching(/PUT IT IN BAY 2$/)]);
      await bar.press('turn');
      await run(0.1);
      await bar.press('down');
      arms.update(clock);
      expect([says(), boxes(), onIt()]).toEqual(['🏬 Putting it in bay 4… CANCEL', [`-0.5,1.52,0 ${GREEN}`], 'crate-a']);
      await run(12, () => !onIt());
      expect([inArms(), bayNow('crate-a'), Math.abs(player.getPosition().x + 0.5) < 0.05, player.getPosition().z < -2.5]).toEqual([
        { kind: JACK, id: expect.any(String), room: 'home' }, 'rack:3', true, true]);
      // Up first, then in.
      way.length = 0;
      await run(1, () => { way.push(place('crate-a')); return false; });
      expect(way.at(-1)).toEqual([-0.5, 1.1, 0]);
      for (const [x, y, z] of way) expect([Math.abs(x + 0.5) < 0.06, y > 1.09 || z < -0.95]).toEqual([true, true]);
      expect([player.getDevicePhase(), boxes(), says(), last()]).toEqual(['NONE', [], '🛒 You have a pallet jack. LET GO LIFT SOMETHING', undefined]);
    });

    it('goes where the player last wanted it, and points there before it lets anything go', async () => {
      await bring('jack');
      stand(0.5, -1.3, 0);
      await run(0.6);
      void arms.setItDown('rack:0');
      await run(0.3);
      void arms.setItDown('rack:1');
      await run(12, () => !onIt());
      expect([bayNow(), Math.abs(player.getPosition().x + 0.5) < 0.05]).toEqual(['rack:1', true]);
      // From the side the jack comes after the fox, and has to swing round first, also to where it
      // was the time before.
      for (const time of ['first', 'second']) {
        deleteFurnitureItem('crate-x');
        await bring('jack');
        stand(4.5, -2.8, -Math.PI / 2);
        await run(0.1);
        void arms.setItDown('rack:0');
        await run(12, () => !onIt());
        const way: number[][] = [];
        await run(1, () => { way.push(place()); return false; });
        expect([time, bayNow(), way.every(([x]) => Math.abs(x - 0.5) < 0.06), Math.min(...way.map(([, , z]) => z)) < -0.95]).toEqual([time, 'rack:0', true, true]);
      }
    });

    it('is not turned on the way there, nor is another bay picked', async () => {
      await bring('jack');
      stand(0.5, -1.3, 0);
      await run(0.6);
      void bar.press('down');
      await run(0.1);
      arms.turnIt();
      arms.cancel();
      stand(0.5, -1.3, 0);
      await run(0.6);
      expect(says()).toMatch(/PUT IT IN BAY 1$/);
    });

    it('goes on having it if the player calls that off, or walks off, or somebody else is faster', async () => {
      for (const ends of ['its button', 'Esc', 'walks off', 'taken', 'gone', 'moved'] as const) {
        store.clear();
        otherTab({ key: null });
        enter('home', rack, piece('sofa', 'sofa-back', 0, -5));
        await bring('jack');
        stand(0.5, -1.3, 0);
        await run(0.6);
        void bar.press('down');
        await run(0.3);
        expect([ends, says(), onIt()]).toEqual([ends, '🏬 Putting it in bay 1… CANCEL', 'crate-x']);
        last();
        if (ends === 'its button') await bar.press('cancel');
        else if (ends === 'Esc') expect(arms.cancel()).toBe(true);
        else if (ends === 'walks off') player.releaseDevice();
        else if (ends === 'taken') crate('crate-y', 0);
        else if (ends === 'moved') writeFurnitureItem({ ...rack, pos: { x: 3, z: 3 } });
        else deleteFurnitureItem('rack');
        await run(0.1);
        expect([ends, last()]).toEqual([ends, ['taken', 'gone', 'moved'].includes(ends) ? 'Somebody else was faster.' : undefined]);
        await run(8);
        expect([ends, onIt(), bayNow(), last(), player.getDevicePhase()]).toEqual([ends, 'crate-x', undefined, undefined, 'NONE']);
        expect(says()).toMatch(/^🛒 On your pallet jack: a crate with 3 iron ore\./);
      }
    });

    it('lifts nothing that somebody else moves in the meantime, nor out of a rack that they do', async () => {
      const elsewhere = [
        ['crate-a', { ...rack, pos: { x: -3, z: 3 } }, [-2.5, 1.1, 3]], ['sofa', piece('sofa', 'sofa-back', 3, 4), [3, 0, 4]], ['sofa', piece('sofa', 'sofa-back', 0, -5, 2), [0, 0, -5]],
      ] as const;
      for (const [id, item, there] of elsewhere) {
        for (const until of ['it is up a little', 'the pack is theirs'] as const) {
          store.clear();
          otherTab({ key: null });
          enter('home', rack, piece('sofa', 'sofa-back', 0, -5));
          crate('crate-a', 2);
          await arms.getJack();
          await run(0.1);
          stand(3, -3);
          const queue: Array<() => void> = [];
          vi.stubGlobal('navigator', { locks: { request: (_: string, then: () => unknown) => new Promise((done) => { queue.push(() => done(then())); }) } });
          try {
            const was = place(id);
            arms.pick(id);
            await run(12, () => (until === 'the pack is theirs' ? queue.length > 0 : place(id).some((n, i) => Math.abs(n - was[i]) > 0.03)));
            writeFurnitureItem(item);
            queue[0]?.();
            await run(0.2);
            expect([item, until, onIt(), last(), says()]).toEqual([item, until, undefined, 'Somebody else was faster.', '🛒 You have a pallet jack. LET GO LIFT SOMETHING']);
            await run(1);
            expect([item, until, place(id), player.getDevicePhase(), queue.length]).toEqual([item, until, there, 'NONE', until === 'the pack is theirs' ? 1 : 0]);
          } finally {
            vi.stubGlobal('navigator', {});
          }
        }
      }
    });

    it('puts it in from right there where there is no room to swing round', async () => {
      // (A wall of sofas, with room for a fox between that and the rack.)
      for (const x of [-4, -2, 0, 2, 4]) for (const z of [-2.5, 2.5]) writeFurnitureItem(piece(`w${x}${z}`, 'sofa-back', x, z));
      await bring('jack');
      stand(0.5, -1.2, 0);
      await run(0.6);
      expect(says()).toMatch(/PUT IT IN BAY 1$/);
      await arms.setItDown();
      expect([onIt(), bayNow(), player.getDevicePhase()]).toEqual([undefined, 'rack:0', 'NONE']);
      await run(1);
      expect(place()).toEqual([0.5, 0.1, 0]);
      // And takes it out by paw, onto the jack.
      arms.pick('crate-x');
      await run(8, () => !!onIt());
      expect([onIt(), last()]).toEqual(['crate-x', expect.stringContaining('Walk to where it should go')]);
    });

    it('does nothing any more once the player has gone on to something else, however late the pack is theirs', async () => {
      await bring('jack');
      stand(0.5, -1.3, 0);
      await run(0.6);
      const queue: Array<() => void> = [];
      vi.stubGlobal('navigator', { locks: { request: (_: string, what: () => unknown) => new Promise((done) => { queue.push(() => done(what())); }) } });
      try {
        void arms.setItDown();
        await run(12, () => queue.length > 0);
        await run(0.5);
        expect([queue.length, says()]).toEqual([1, '🏬 Putting it in bay 1… CANCEL']);
        arms.cancel();
        queue[0]();
        await run(0.2);
        expect([onIt(), bayNow(), last()]).toEqual(['crate-x', undefined, undefined]);
        // Nor once somebody else has moved the rack.
        stand(0.5, -1.3, 0);
        await run(0.6);
        void arms.setItDown();
        await run(12, () => queue.length > 1);
        writeFurnitureItem({ ...rack, pos: { x: 3, z: 3 } });
        queue[1]();
        await run(0.2);
        expect([onIt(), bayNow(), last(), player.getDevicePhase()]).toEqual(['crate-x', undefined, 'Somebody else was faster.', 'NONE']);
      } finally {
        vi.stubGlobal('navigator', {});
      }
    });

    it('asks nobody to walk there with what can not be put in', async () => {
      await bring('jack', 'other');
      const { deps } = arms as unknown as { deps: ConstructorParameters<typeof ArmsUI>[0] };
      const { left } = deps.around;
      deps.around.left = () => 2;
      stand(0.5, -1.3, 0);
      await run(0.6);
      expect(says()).toMatch(/The ship cannot carry what is in it\. ↻ TURN$/);
      const was = arms.shown()!.load!.turn ?? 0;
      await bar.press('turn');
      expect(arms.shown()!.load!.turn).toBe((was + 1) % 4);
      await arms.setItDown('rack:0');
      expect([player.getDevicePhase(), last(), onIt()]).toEqual(['NONE', 'The ship cannot carry what is in it.', 'crate-x']);
      deps.around.left = left;
    });
  });
});

it('has its bar under the buttons at the top on a narrow screen', () => {
  arms.choose();
  for (const [width, top] of [[1000, '16px'], [390, '122px']] as const) {
    (window as { innerWidth: number }).innerWidth = width;
    arms.update(clock += 50);
    expect(bar.style.top).toBe(top);
  }
  (window as { innerWidth: number }).innerWidth = 1000;
});
