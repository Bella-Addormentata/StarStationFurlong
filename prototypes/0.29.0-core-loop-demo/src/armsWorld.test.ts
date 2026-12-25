/**
 * ✋ What the room makes of full arms, and 🛒 of pallet jacks: others' foxes have with them what
 * their entries say, 🎒 on their backs as well, nobody sits down with something in their arms,
 * and the page's loop, clicks and keys get there.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JACK, type Held } from './arms';
import type { PackLook } from './backpack';
import { stubDom } from './computedCrapsUiKit';
import { rebuildDevices } from './devices';
import { FURNITURE } from './furniture';
import type { Seat } from './seats';

const said = vi.hoisted(() => ({ hints: [] as string[] }));
vi.mock('./hud', () => ({ showHint: (text: string) => { said.hints.push(text); }, updateDebugHUD: () => undefined }));

type Room = Record<string, (...given: unknown[]) => unknown>;
const store = new Map<string, string>();
let room: Room;
let VoxelCharacter: typeof import('./voxelCharacter').VoxelCharacter;
let Holding: typeof import('./holding').Holding;

beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
  stubDom();
  const makeElement = document.createElement.bind(document);
  const paint = new Proxy({}, { get: () => () => ({ addColorStop: () => {}, width: 10 }), set: () => true });
  Object.assign(document, { getElementById: () => null, createElement: (tag: string) => Object.assign(makeElement(tag), { getContext: () => paint }) });
  // (All of the game comes with it.)
  room = (await import('./world')).World.prototype as unknown as Room;
  ({ VoxelCharacter } = await import('./voxelCharacter'));
  ({ Holding } = await import('./holding'));
}, 60_000);
beforeEach(() => {
  store.clear();
  said.hints.length = 0;
});

describe('another player’s fox', () => {
  const peer = () => {
    const rig = new VoxelCharacter(new THREE.Scene());
    const avatar = { rig, look: undefined as string | null | undefined, holding: new Holding(rig) };
    let arms: Held | undefined;
    let pack: PackLook | undefined;
    const at = { peerLook: () => ({ outfit: null, look: null, ...(arms && { arms }), ...(pack && { pack }) }), removePeerTint: () => undefined, remotePlayers: new Map([['bo', avatar]]) };
    const held = () => (rig as unknown as { held: { group: THREE.Group } | null }).held;
    const wearPack = vi.spyOn(rig, 'wearPack');
    return {
      at, held, wearPack,
      wears(look?: PackLook) {
        pack = look;
        room.dressPeer.call(at as never, avatar, 'bo');
      },
      has(what?: Held) {
        arms = what;
        room.dressPeer.call(at as never, avatar, 'bo');
        return held();
      },
    };
  };

  it('has in its arms what its entry says, made anew only when that changes', () => {
    const { has } = peer();
    expect(has()).toBeNull();
    const chair = has({ kind: 'armchair-left' });
    expect(chair).not.toBeNull();
    expect(has({ kind: 'armchair-left' })).toBe(chair);
    const turned = has({ kind: 'armchair-left', turn: 1 });
    expect(turned).not.toBe(chair);
    expect(chair!.group.parent).toBeNull();
    expect(has()).toBeNull();
  });

  it('has a pallet jack by the handle that stays the same one, whatever is put on it', () => {
    const { has } = peer();
    const jack = has({ kind: JACK });
    expect(has({ kind: JACK, load: { kind: 'sofa-back' } })).toBe(jack);
    expect(has({ kind: JACK, at: { x: 1, z: 1, a: 0 } })).toBe(jack);
    expect(has({ kind: 'sofa-back' } as Held)).not.toBe(jack);
  });

  it('has the backpack on that its entry speaks of, told only of what is new about it', () => {
    const { wearPack, wears } = peer();
    wears();
    expect(wearPack).not.toHaveBeenCalled();
    for (const look of [['iron'], ['iron'], ['iron', 'ice'], undefined, undefined] as const) wears(look);
    expect(wearPack.mock.calls).toEqual([[['iron']], [['iron', 'ice']], [null]]);
  });

  it('leaves nothing of it behind when it goes', () => {
    const { at, held, has, wearPack, wears } = peer();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { group } = has({ kind: 'gift-box' })!;
    wears(['iron']);
    room.removeRemotePlayer.call(at as never, 'bo');
    expect([held(), group.parent, at.remotePlayers.size]).toEqual([null, null, 0]);
    expect(wearPack).toHaveBeenLastCalledWith(null);
  });
});

it('knows who sits on what: the player, and the others', () => {
  const at = { player: { getSeatedSeatId: () => 'chair:0' }, seatsTakenByOthers: () => new Set(['sofa:1', 'bunk-2:0']) };
  expect(['chair', 'sofa', 'bunk-2', 'bunk', 'chair:0', 'lamp'].map((id) => room.isInUse.call(at as never, id))).toEqual([true, true, true, false, false, false]);
  expect(room.isInUse.call({ ...at, player: { getSeatedSeatId: () => null } } as never, 'chair')).toBe(false);
});

it('has nobody sit, lie or swim with their arms full', () => {
  const navigateToSeat = vi.fn();
  const at = { notFilled: () => false, freeSeatForLocal: (seat: Seat) => seat, player: { navigateToSeat } };
  const sit = (over: Partial<Seat> = {}) => room.takeSeat.call(at as never, { id: 'chair:0', ...over });
  sit();
  expect(navigateToSeat).toHaveBeenCalledOnce();
  store.set('ssf-ore-pack', JSON.stringify({ id: 'pack1', arms: { kind: 'parasol', id: 'a', room: 'home' } }));
  for (const over of [{}, { lie: true }, { swim: true }]) sit(over as Partial<Seat>);
  expect(navigateToSeat).toHaveBeenCalledOnce();
  expect(said.hints.splice(0)).toEqual(['sit down', 'lie down', 'get in'].map((what) => `Your arms are full. Set down what you have in them before you ${what}.`));
  store.set('ssf-ore-pack', JSON.stringify({ id: 'pack1', arms: { kind: JACK, id: 'a', room: 'home' } }));
  sit();
  expect([navigateToSeat.mock.calls.length, said.hints]).toEqual([1, ['Let go of your pallet jack before you sit down.']]);
});

it('has whoever clicks on a pallet jack take hold of it, and opens no panel for it', () => {
  const onPickUp = vi.fn();
  const jack = { id: 'jack', kind: JACK, pos: { x: 2, z: 2 }, rot: 0, movable: true } as const;
  FURNITURE.push(jack);
  rebuildDevices();
  let there = true;
  const at = { isPlayerActive: () => there, hasPower: () => true, onPickUp };
  room.requestDeviceFocus.call(at as never, 'jack');
  there = false;
  room.requestDeviceFocus.call(at as never, 'jack');
  expect(onPickUp.mock.calls).toEqual([['jack']]);
  FURNITURE.pop();
  rebuildDevices();
});

it('is in the page’s loop, its clicks, its keys and the player’s entry', () => {
  const [main, world] = ['./main.ts', './world.ts'].map((file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'));
  const from = (text: string): string => main.slice(main.indexOf(text));
  expect(main).toMatch(/world\.update\(deltaTime, inputManager\);\s+arms\?\.update\(\);/);
  // Before any click on a door, a device or a seat, but in the room as it is walked in only.
  expect(from('function onCanvasClick(')).toMatch(/^[\s\S]*?isEditModeActive\(\)[\s\S]*?if \(arms\?\.click\(raycaster, \(\) => farToDoor\(scene, raycaster\)\)\) return;[\s\S]*?#328/);
  // (In the room view the player sees the chairs through the doors on the near side.)
  expect(from('function farToDoor(')).toMatch(/^[^\n]+\n  if \(multiScaleZoom\?\.getLevel\(\) !== 1\) return Infinity;/);
  expect(main).toContain('...(held ? { arms: held } : {}),');
  expect(main).toContain('...(found.arms ? { arms: found.arms } : {})');
  expect(from('arms = new ArmsUI({')).toMatch(/^[\s\S]{0,700}world\.onPickUp = \(id\) => arms\?\.pick\(id\);/);
  expect(main).toMatch(/if \(e\.key\.toLowerCase\(\) === "g"\) arms\?\.key\(e\.shiftKey\);\s+else if \(e\.key\.toLowerCase\(\) === "r"\) arms\?\.turnIt\(\);\s+else if \(e\.key === "Escape" && [^)]+\)\) arms\?\.cancel\(\);/);
  // From the phone it is put away first.
  expect(main).toMatch(/pick: \(\) => \{\s+putPhoneAway\(\);\s+arms\?\.choose\(\);\s+\},\s+jack: \(\) => \{\s+putPhoneAway\(\);\s+void arms\?\.getJack\(\);\s+\},/);
  // What hangs outside stays there, and so does what the ship's route needs aboard.
  expect(world).toContain('return item && isExteriorItem(item) ? "fixed" : routeKeeps(id) ? "route" : null;');
  // A jack rolls along with everybody else's fox as well, once that has moved.
  expect(world).toMatch(/avatar\.rig\.update\(\);[^\n]*\n[^\n]*\n\s+avatar\.holding\.jack\?\.step\(/);
  // From its panel a crate is picked up once the camera is back with the fox.
  expect(world).toContain('pickUp: () => deviceFocus.releaseThen(() => this.onPickUp?.(deviceId)),');
  // The room's record of the moves goes with its other records, and is looked after with them.
  expect(main).toMatch(/bindCratesDoc\(sync\.doc\);[\s\S]{0,200}bindMovesDoc\(sync\.doc\);|bindMovesDoc\(sync\.doc\);[\s\S]{0,200}bindCratesDoc\(sync\.doc\);/);
  const tended = from('function tendBuilds(').slice(0, 2500);
  expect(tended).toMatch(/settleMoves\(\);\s+void confirmMoves\(async \(others\) => \(await yjsSync\?\.confirmOwnWrites\(undefined, undefined, others\)\) \?\? false\);/);
  // So is which of the player's tabs has their arms, once that is done.
  expect(main).toMatch(/\n    tendBuilds\(\);\n    arms\?\.tend\(\);\n/);
  // And a fox that is on its way to a seat is asked once more as it gets there.
  expect(world).toContain('seatGate = (seat) => (World.armsHint(seat) ? null : this.freeSeatForLocal(seat));');
  expect(world).toContain('onSeatRefused = (seat) => showHint(World.armsHint(seat) ?? World.seatTakenHint(seat));');
});
