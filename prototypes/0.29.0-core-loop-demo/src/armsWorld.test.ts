/**
 * ✋ What the room makes of full arms, and 🛒 of pallet jacks: others' foxes have with them what
 * their entries say, 🎒 on their backs as well, nobody sits down with something in their arms,
 * and the page's loop, clicks and keys get there. 🎁 And to a sack, or a friend to give something
 * to, 🗄️ and to a drawer under a bunk bed.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { JACK, type Held } from './arms';
import type { PackLook } from './backpack';
import { stubDom } from './computedCrapsUiKit';
import { bindCratesDoc, writeCrate } from './cratesDoc';
import { rebuildDevices } from './devices';
import { drawersUnder } from './drawerBuild';
import { FURNITURE, buildItemGroup, type FurnitureItem } from './furniture';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid } from './pathfinding';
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

it('🎁 knows whose fox a click meets, the first of them, and one that a finger only just misses', () => {
  const fox = (x: number, z: number) => ({ rig: { masterGroup: { position: new THREE.Vector3(x, 0, z) } } });
  const remotePlayers = new Map([['far', fox(0, -6)], ['near', fox(0, -3)], ['farther', fox(0, -8)], ['aside', fox(3, -3)]]);
  const under = (x: number, y: number, z: number) => {
    const from = new THREE.Vector3(0, 1.6, 0);
    return room.foxUnder.call({ remotePlayers } as never, new THREE.Ray(from, new THREE.Vector3(x, y, z).sub(from).normalize())) as { id: string; far: number } | null;
  };
  expect([under(0, 1.6, -3)?.id, under(0, 0.7, -3)?.id, under(0.25, 0.5, -3)?.id, under(0.4, 0.7, -3), under(3, 1.2, -3)?.id, under(0, 1.6, -9)?.id]).toEqual(['near', 'near', 'near', null, 'aside', 'near']);
  // Over their heads, between them, before their feet, and behind the player.
  expect([under(0, 2, -3), under(1.5, 0.7, -3), under(0, 0, -1.5), under(0, 1, 3)]).toEqual([null, null, null, null]);
  remotePlayers.delete('near');
  expect(under(0, 0.7, -6)?.id).toBe('far');
});

it('🎁 has a click meet a fox at its near side, however steep it comes: what stands close behind it is behind it', () => {
  const remotePlayers = new Map([['bo', { rig: { masterGroup: { position: new THREE.Vector3(2, 0, -1) } } }]]);
  const middle = new THREE.Line3(new THREE.Vector3(2, 0, -1), new THREE.Vector3(2, 1.35, -1));
  for (let steep = 0; steep <= 90; steep += 10) {
    const way = new THREE.Vector3(0, -Math.sin(THREE.MathUtils.degToRad(steep)), -Math.cos(THREE.MathUtils.degToRad(steep)));
    for (const aside of [0, 0.2]) {
      const ray = new THREE.Ray(new THREE.Vector3(2 + aside, 0.7, -1).addScaledVector(way, -4), way);
      // The first spot along it that is within 32 cm of the fox's middle.
      let [far, at, near] = [0, new THREE.Vector3(), new THREE.Vector3()];
      while (ray.at(far, at).distanceTo(middle.closestPointToPoint(at, true, near)) > 0.32) far += 0.005;
      const met = room.foxUnder.call({ remotePlayers } as never, ray) as { id: string; far: number };
      expect([met.id, Math.abs(met.far - far) < 0.03], `${steep}°, ${aside} m aside`).toEqual(['bo', true]);
    }
  }
  // From within it, too: somebody may stand in the same spot.
  expect(room.foxUnder.call({ remotePlayers } as never, new THREE.Ray(new THREE.Vector3(2, 1, -1), new THREE.Vector3(1, 0, 0)))).toEqual({ id: 'bo', far: expect.closeTo(0.32, 1) });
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

it('🎁 has a tap on a friend’s fox open the PACK page on them, and a tap on a sack go there', () => {
  const [main, world] = ['./main.ts', './world.ts'].map((file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'));
  const from = (text: string): string => main.slice(main.indexOf(text));
  const click = from('function onCanvasClick(');
  // In first person whatever is nearer has the click; in the room view everything that stands
  // there comes first, and the floor last.
  const [near, tv, devices, any, floor] = ['friendUnder(raycaster.ray, piece?.distance', '#258: a TV clicked', 'requestDeviceFocus(', 'friendUnder(raycaster.ray);', 'intersectObject(clickPlane'].map((text) => click.indexOf(text));
  expect([0 < near, near < tv, tv < devices, devices < any, any < floor]).toEqual([true, true, true, true, true]);
  // (Nor is there anything behind a door, or a lamp, for a click that those did not want, or
  // for one on the station from outside.)
  expect(click).toContain('const near = multiScaleZoom?.getLevel() === 1 ? friendUnder(raycaster.ray, piece?.distance ?? farToDoor(scene, raycaster)) : null;');
  const roomView = click.slice(click.indexOf('  if (!multiScaleZoom || multiScaleZoom.getLevel() === 2) {'));
  expect(roomView.slice(0, roomView.indexOf('\n  }\n'))).toContain('\n    const friend = friendUnder(raycaster.ray);\n    if (friend) return giveTo(friend);');
  // With nothing in the pack there is nothing to give, and a fox that two players claim is nobody's.
  expect(from('function friendUnder(')).toMatch(/^[^\n]+\n  const fox = oreTotal\(readPack\(\)\) > 0 \? world\.foxUnder\(ray\) : null;\n  return fox && fox\.far < far \? foxesHere\(\)\.get\(fox\.id\) \?\? null : null;/);
  expect(from('function foxesHere(')).toContain('foxes.set(peer, foxes.has(peer) ? null : provenPlayer(entry));');
  expect(from('.__ssfGiveTo = (key) =>')).toMatch(/^[\s\S]{0,250}giveTo = key;[\s\S]{0,150}showPhoneView\("pack"\);/);
  // The page is told once whom it opens on.
  expect(main).toMatch(/\}, giveTo\);\s+giveTo = null;/);
  expect(main).toMatch(/fetch: \(sack\) => \{\s+putPhoneAway\(\);\s+goToSack\(sack, world\.getPlayer\(\)\);\s+\},/);
  // All news of a moment is told at once.
  expect(from('function tendBuilds(').slice(0, 2500)).toMatch(/const \[left, taken, drawer\] = \[leftForMe\(\), tendSacks\(\), tendDrawer\(\)\];[^\n]*\n[^\n]*\n\s+const news = \[left\.length > 0 && leftForYou\(left\), taken\.length > 0 && takenWords\(taken\), drawer && drawerNews\(drawer\)\]\.filter\(\(words\) => typeof words === "string"\);\s+if \(news\.length > 0\) showHint\(news\.join\(" "\), [^\n]*\n\s+keepPackAppUp\(\);/);
  expect(world).toMatch(/if \(device\.kind === "giftSack"\) \{\s+goToSack\(deviceId, this\.player\);\s+return;/);
});

describe('🗄️ a drawer under a bunk bed', () => {
  const piece = (id: string, kind: FurnitureItem['kind'], x: number, z: number, rot: FurnitureItem['rot'] = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });
  const bed = piece('bunk', 'bunk-bed', 0, 0);
  function furnish(...items: FurnitureItem[]): FurnitureItem[] {
    const before = FURNITURE.splice(0, FURNITURE.length, ...items);
    rebuildObstacles();
    rebakeWalkableGrid();
    return before;
  }

  it('is gone to, and comes out as long as the player is at it and may look into it', async () => {
    const { deviceFocus } = await import('./deviceFocus');
    const before = furnish(bed);
    const doc = new Y.Doc();
    bindFurnitureDoc(doc);
    bindCratesDoc(doc);
    writeFurnitureItem(bed);
    const group = buildItemGroup(bed);
    const slides = drawersUnder(group)!.map((drawer) => vi.spyOn(drawer, 'slide'));
    const begin = vi.spyOn(deviceFocus, 'beginFocus').mockReturnValue(undefined);
    let there = false;
    const at = { isPlayerActive: () => there, player: { getPosition: () => new THREE.Vector3(0.4, 0, 3) }, furnitureGroups: new Map([['bunk', group]]) };
    const go = (berth: string): unknown => room.goToDrawer.call(at as never, berth);
    go('bunk:1');
    there = true;
    go('sofa:1');
    expect([begin.mock.calls, said.hints]).toEqual([[], []]);
    go('bunk:1');
    const [who, target, ui] = begin.mock.calls[0];
    expect([who, target.id, target.kind, target.front.z > 0.5]).toEqual([at.player, 'bunk', 'bunkDrawer', true]);
    const ready = vi.fn();
    target.prepare!(ready);
    expect([ready.mock.calls.length, slides[0].mock.calls, slides[1].mock.calls]).toEqual([1, [], [[1]]]);
    // Somebody was faster.
    writeCrate('drawer-a', { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [], berth: 'bunk:1' });
    ui.update(0.1);
    expect(slides[1]).toHaveBeenLastCalledWith(0);
    writeCrate('drawer-a', { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [] });
    ui.update(0.1);
    expect(slides[1]).toHaveBeenLastCalledWith(1);
    target.onRelease!();
    expect(slides[1]).toHaveBeenLastCalledWith(0);
    // There may be no way to it.
    furnish(
      bed, piece('w1', 'sofa-back', -1, 1.1), piece('w2', 'sofa-back', 1, 1.1), piece('w3', 'sofa-back', -1, -1.1), piece('w4', 'sofa-back', 1, -1.1),
      piece('w5', 'sofa-back', 1.6, 0, 1), piece('w6', 'sofa-back', -1.6, 0, 1),
    );
    go('bunk:1');
    expect([begin.mock.calls.length, said.hints]).toEqual([1, ['There is no way to get to it.']]);
    begin.mockRestore();
    furnish(...before);
  });

  it('has a click on it go there, in every view, and one on the bed itself be for a berth, however low', () => {
    const [main, world, edit] = ['./main.ts', './world.ts', './editMode.ts'].map((file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'));
    const from = (text: string): string => main.slice(main.indexOf(text));
    const click = from('function onCanvasClick(');
    const order = ['if (openDrawer(piece)) return;', 'world.requestDeviceFocus(piece.itemId, piece);', 'if (onBunkBed(raycaster, giveTo)) return;', 'const deviceMeshes: THREE.Object3D[] = [];'].map((text) => click.indexOf(text));
    expect([order[0] > 0, order]).toEqual([true, [...order].sort((a, b) => a - b)]);
    expect(from('function openDrawer(')).toMatch(/^[^\n]+\n  const berth = object\.userData\.drawer as string \| undefined;\n  if \(berth\) world\.goToDrawer\(berth\);\n  return berth !== undefined;\n\}/);
    // The nearest piece has it, or a friend who stands before the bed.
    expect(from('function onBunkBed(')).toMatch(/^[^\n]+\n  const piece = pickPiece\(ray, world\.furnitureGroups\);\n  if \(!piece\?\.object\.userData\.ofBunk\) return false;\n  if \(openDrawer\(piece\)\) return true;\n  const friend = friendUnder\(ray\.ray, piece\.distance\);\n  if \(friend\) giveTo\(friend\);\n  return friend !== null \|\| world\.sitOnPiece\(piece\.itemId, piece\.point\);\n\}/);
    expect(main).toMatch(/freeDrawer: \(\) => world && freeDrawerNear\(world\.getPlayer\(\)\.getPosition\(\)\),\s+toDrawer: \(berth\) => \{\s+putPhoneAway\(\);\s+world\.goToDrawer\(berth\);\s+\},/);
    // All news of a moment is told at once.
    expect(from('function tendBuilds(').slice(0, 2500)).toMatch(/const \[left, taken, drawer\] = \[leftForMe\(\), tendSacks\(\), tendDrawer\(\)\];[\s\S]{0,120}const news = \[left\.length > 0 && leftForYou\(left\), taken\.length > 0 && takenWords\(taken\), drawer && drawerNews\(drawer\)\]\.filter\(\(words\) => typeof words === "string"\);\s+if \(news\.length > 0\) showHint\(news\.join\(" "\), /);
    expect(world).toMatch(/if \(bed\) showDrawers\(group, drawersOf\(id\)\);/);
    // A bed goes only without anything of whoever takes it away, and they hear whose else is put away.
    expect(edit).toMatch(/const drawers = fullDrawersOf\(itemId\);\s+if \(drawers\.some\(isMine\)\) \{\s+showHint\("CAN'T REMOVE[^"]+"[^;]*;\s+return;/);
    expect(edit).toContain('${putAwayWords(drawers)}`');
  });
});
