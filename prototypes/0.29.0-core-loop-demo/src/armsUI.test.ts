/**
 * ✋ Picking something up and setting it down, on the screen: a real fox that walks round a
 * furnished room, sent by clicks, by the key and by the bar's buttons.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as Y from 'yjs';
import { stubDom } from './computedCrapsUiKit';

const said = vi.hoisted(() => ({ hints: [] as string[] }));
vi.mock('./hud', () => ({ showHint: (text: string) => { said.hints.push(text); }, updateDebugHUD: () => undefined }));
vi.mock('./identity', () => ({ getPlayerId: () => 'ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key' }));
/** Which of the player's tabs has their arms (armsTab.ts), and whether this one said it is done
 *  with them. */
const tab = vi.hoisted(() => ({ has: true, tell: () => {}, done: [] as boolean[] }));
vi.mock('./armsTab', () => ({ hasArms: () => tab.has, subscribeArms: (tell: () => void) => { tab.tell = tell; }, tendArms: (settled: boolean) => { tab.done.push(settled); } }));

import { SLIM } from './armsFloor';
import type { ArmsUI } from './armsUI';
import { bindCratesDoc, crateOf } from './cratesDoc';
import { moveOre, newCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { frontToFox } from './heldView';
import type { InputManager } from './input';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre } from './ore';
import { inArms } from './orePack';
import { rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid } from './pathfinding';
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
let [edits, atHand, vat] = [true, true, false];
let changes = 0;
let otherTab: (e: unknown) => void = () => undefined;
let comesOrGoes = (): void => undefined;
let clock = 0;
const groups = new Map<string, THREE.Group>();

const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });

/** The room's furniture as its records have it, as World.reconcileFurniture does. */
function follow(): void {
  const items = [...readAllFurniture()].map(([id, { kind, x, z, rot, movable }]): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable }));
  FURNITURE.splice(0, FURNITURE.length, ...items);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
  groups.clear();
  for (const { id, pos } of items) {
    const group = new THREE.Group();
    group.name = id;
    group.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8)));
    group.children[0].position.y = 0.4;
    group.position.set(pos.x, 0, pos.z);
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
/** Time goes by, in frames, until `there` or for so long. */
async function run(seconds: number, there: () => boolean = () => false): Promise<void> {
  for (const end = clock + seconds * 1000; clock < end && !there();) {
    clock += 50;
    player.update(0.05, IDLE);
    arms.update(clock);
    await Promise.resolve();
    await Promise.resolve();
  }
}
const says = (): string => (bar.style.display === 'none' ? '' : bar.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
/** The frames on the floor: where their middle is, and their colour. */
const frames = (): string[] => scene.children.filter((it) => it instanceof THREE.Mesh && it.visible && it.material.opacity < 0.5)
  .map((it) => `${it.position.x},${it.position.z} ${(it as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.getHexString()}`).sort();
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
  [edits, atHand, vat, changes] = [true, true, false, 0];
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
    around: { editsRoom: () => edits, inUse: (id) => id === 'taken', left: () => Infinity },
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
    expect([click(0, 2), said.hints.splice(0), click(0, -4), said.hints.splice(0)]).toEqual([false, [], true, ['That is too big to carry in your arms.']]);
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
    expect([across(-9), said.hints.splice(0), frames().length]).toEqual([true, ['That is too big to carry in your arms.'], 1]);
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
      'That is too big to carry in your arms.', 'Somebody is sitting there.', 'Somebody else was faster.',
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
    expect([said.hints.at(-1), frames(), inArms(), says()]).toEqual(['That is too big to carry in your arms.', [], null, '']);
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
    arms = new Arms({ world, scene, atHand: () => true, changed: () => {}, around: { editsRoom: () => true, inUse: () => false, left: () => 0 } });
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
    await moveOre(id, 'in', 'iron', 9, { left: () => Infinity, back: noOre() });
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

it('has its bar under the buttons at the top on a narrow screen', () => {
  arms.choose();
  for (const [width, top] of [[1000, '16px'], [390, '122px']] as const) {
    (window as { innerWidth: number }).innerWidth = width;
    arms.update(clock += 50);
    expect(bar.style.top).toBe(top);
  }
  (window as { innerWidth: number }).innerWidth = 1000;
});
