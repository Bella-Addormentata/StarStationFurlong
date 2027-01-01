/**
 * ✋ What the room makes of full arms, and 🛒 of pallet jacks: others' foxes have with them what
 * their entries say, 🎒 on their backs as well, nobody sits down with something in their arms,
 * and the page's loop, clicks and keys get there. 🎁 And to a sack, or a friend to give something
 * to, 🗄️ to a drawer under a bunk bed, 🧰 to the room's trunk, 🏬 to a rack with crates in it, 🤝 and
 * to a mat that two players swap something on.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { JACK, type Held } from './arms';
import type { PackLook } from './backpack';
import { stubDom } from './computedCrapsUiKit';
import { bindCratesDoc, noteCrateCount, writeCrate } from './cratesDoc';
import { findDevice, rebuildDevices } from './devices';
import { drawersUnder } from './drawerBuild';
import { pickPiece } from './firstPersonPick';
import { FURNITURE, buildItemGroup, type FurnitureItem } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { getIdentityPub } from './keypair';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { rebuildObstacles } from './obstacles';
import { noOre, oreOf } from './ore';
import { rebakeWalkableGrid } from './pathfinding';
import type { Seat } from './seats';
import { otherSide, sideFor, swapIds } from './swaps';
import type { Side } from './swaps';
import { bindSwapsDoc } from './swapsDoc';
import { useTrunk } from './trunksHere';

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

describe('🎁 a click on a friend’s fox', () => {
  /** Foxes that stand here, by whose they are, and which of them somebody meets who looks from
   *  one spot at another. */
  const foxes = (...stand: Array<[id: string, x: number, z: number]>) => {
    const rigs = new Map(stand.map(([id, x, z]) => {
      const rig = new VoxelCharacter(new THREE.Scene());
      // (The paint on its face is not there to look at in a test.)
      rig.masterGroup.traverse((part) => { const { material } = part as THREE.Mesh; if ((material as THREE.MeshStandardMaterial | undefined)?.map) (material as THREE.MeshStandardMaterial).map = null; });
      rig.masterGroup.position.set(x, 0, z);
      rig.masterGroup.updateMatrixWorld(true);
      return [id, { rig }] as const;
    }));
    const under = (x: number, y: number, z: number, from = new THREE.Vector3(0, 1.6, 0)) =>
      room.foxUnder.call({ remotePlayers: rigs } as never, new THREE.Raycaster(from, new THREE.Vector3(x, y, z).sub(from).normalize())) as { id: string; far: number } | null;
    return { rigs, under };
  };

  it('meets it wherever on it that is, from its feet to its ears', () => {
    const { rigs, under } = foxes(['bo', 0, -4]);
    const on = { feet: [0.17, 0.08], body: [0, 0.9], face: [0, 1.9], cheek: [0.6, 1.9], ear: [-0.4, 2.7] };
    for (const [part, [x, y]] of Object.entries(on)) expect(under(x, y, -3.9)?.id, part).toBe('bo');
    // In the room view, too, from high up.
    for (const [part, [x, y]] of Object.entries(on)) expect(under(x, y, -4, new THREE.Vector3(6, 9, 4))?.id, part).toBe('bo');
    // Beside it, over its head and between its ears, and before its feet; and behind the player.
    for (const [x, y, z] of [[1.2, 0.9, -4], [0, 3.4, -4], [0, 2.9, -4], [0, 0, -2], [0, 1.6, 3]]) expect(under(x, y, z)).toBeNull();
    // Nor one that is not to be seen.
    rigs.get('bo')!.rig.masterGroup.visible = false;
    expect(under(0, 0.9, -4)).toBeNull();
  });

  it('meets the first of several, at its near side: what stands close behind a fox is behind it', () => {
    const { rigs, under } = foxes(['far', 0, -6], ['near', 0, -3], ['farther', 0, -8], ['aside', 3, -3]);
    const [front, other] = [under(0, 1.6, -3), under(3, 1.2, -3)];
    expect([front?.id, other?.id]).toEqual(['near', 'aside']);
    expect(front!.far).toBeGreaterThan(2.2);
    expect(front!.far).toBeLessThan(2.7);
    rigs.delete('near');
    expect(under(0, 1.6, -3)?.id).toBe('far');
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
  expect(main).toContain('...(held ? { arms: held } : arms?.yarn ? { yarn: arms.yarn, ...(arms.reads ? { reads: true as const } : {}) } : arms?.blocks ? { blocks: stockSaid(arms.blocks) } : {}),');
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
  expect(main).toMatch(/bindCratesDoc\(sync\.doc\);[\s\S]{0,400}bindMovesDoc\(sync\.doc\);|bindMovesDoc\(sync\.doc\);[\s\S]{0,200}bindCratesDoc\(sync\.doc\);/);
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
  // In first person whatever is nearer has the click. In the room view the TV and the like come
  // first, and then the nearer of a fox and a machine, and the floor last.
  const [near, tv, keypad, any, floor] = ['friendUnder(raycaster, piece?.distance', '#258: a TV clicked', 'const keypadHits', 'friendUnder(raycaster, deviceHits', 'intersectObject(clickPlane'].map((text) => click.indexOf(text));
  expect([0 < near, near < tv, tv < keypad, keypad < any, any < floor]).toEqual([true, true, true, true, true]);
  // (Nor is there anything behind a door, or a lamp, for a click that those did not want, or
  // for one on the station from outside.)
  expect(click).toContain('const near = multiScaleZoom?.getLevel() === 1 ? friendUnder(raycaster, piece?.distance ?? farToDoor(scene, raycaster)) : null;');
  const roomView = click.slice(click.indexOf('  if (!multiScaleZoom || multiScaleZoom.getLevel() === 2) {'));
  expect(roomView.slice(0, roomView.indexOf('\n  }\n'))).toMatch(
    /\n    const deviceHits = raycaster\.intersectObjects\(deviceMeshes, false\);\n    const friend = friendUnder\(raycaster, deviceHits\[0\]\?\.distance\);\n    if \(friend\) return giveTo\(friend\);\n    if \(\n      deviceHits/,
  );
  // With nothing in the pack there is nothing to give, and a fox that two players claim is nobody's.
  expect(from('function friendUnder(')).toMatch(/^[^\n]+\n  const fox = oreTotal\(readPack\(\)\) > 0 \? world\.foxUnder\(ray\) : null;\n  return fox && fox\.far < far \? foxesHere\(\)\.get\(fox\.id\) \?\? null : null;/);
  expect(from('function foxesHere(')).toContain('foxes.set(peer, foxes.has(peer) ? null : provenPlayer(entry));');
  expect(from('.__ssfGiveTo = (key) =>')).toMatch(/^[\s\S]{0,250}giveTo = key;[\s\S]{0,150}showPhoneView\("pack"\);/);
  // The page is told once whom it opens on.
  expect(main).toMatch(/\}, giveTo\);\s+giveTo = null;/);
  expect(main).toMatch(/fetch: \(sack\) => \{\s+putPhoneAway\(\);\s+goToSack\(sack, world\.getPlayer\(\)\);\s+\},/);
  // All news of a moment is told at once, and while the title is up none: it is told only once.
  expect(from('function tendBuilds(').slice(0, 900)).toMatch(/\n    tellWhatIsNew\(\);\n    void tendMats\(\);\n    keepPackAppUp\(\);/);
  expect(from('async function tendMats(')).toMatch(/^[^\n]+\n  if \(document\.body\.classList\.contains\("pre-entry"\)\) return;\n/);
  expect(from('function tellWhatIsNew(').slice(0, 1500)).toMatch(/^[^\n]+\n  if \(document\.body\.classList\.contains\("pre-entry"\)\) return;\n  const edits = canEditRoom\(\)\.ok;\n  const \[left, taken, drawer, trunk, shelf, share, pay, own, came, paid\] = \[leftForMe\(\), tendSacks\(\), tendDrawer\(\), tendTrunks\(\), tendShelves\(\), tendShare\(edits\), tendPay\(\), tendLeft\(\), tendTanks\(edits\), tendPaid\(\)\];\n  const beside = [^\n]+\n  tendSewing\(beside\);\n  tendMachining\(beside\);\n  tendPiles\(\);\n  tendPosters\(edits\);\n  tendOwnSuit\(\);\n  tendLoads\(beside\);\s+const news = \[\s+own && `🧬 \$\{waitsHere\(own\)\}`,\s+left\.length > 0 && leftForYou\(left, getIdentityPub\(\)\), \.\.\.tendFreight\(\)\.map\(\(one\) => freightWords\(one, getIdentityPub\(\)\)\), \.\.\.tendMakes\(\), \.\.\.tendSpinning\(\), \.\.\.tendKnitting\(beside\), \.\.\.tendSkills\(\),\s+taken\.length > 0 && takenWords\(taken\), drawer && drawerNews\(drawer\), trunk && trunkNews\(trunk\), shelf && shelfNews\(shelf\), share && shareNews\(share\), pay && `📮 \$\{restWords\(pay\)\}`,\s+came && tanksNews\(came\), paid && paidNews\(paid\), \.\.\.tendAsks\(isSoldHere\)\.map\(askWords\), \.\.\.tendJobs\(\)\.map\(jobWords\), \.\.\.ridesNews\(\), \.\.\.hearOfTickets\(ticketsSaid\(\)\)\.map\(handedInWords\), \.\.\.tendGuests\(\)\.map\(newGuestsWords\), \.\.\.tendFaxes\(\)\.map\(faxNews\),\s+\.\.\.newsToTell\(\)\.map\(\(\{ text \}\) => text\),\s+\]\.filter\(\(words\) => typeof words === "string"\);\s+tellNews\(news\.map\(\(says\) => \(\{ says \}\)\)\);\n\}/);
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
    expect([who, target.id, target.kind, target.front.z > 0.5]).toEqual([at.player, 'bunk/1', 'bunkDrawer', true]);
    const ready = vi.fn();
    target.prepare!(ready);
    expect([ready.mock.calls.length, slides[0].mock.calls, slides[1].mock.calls]).toEqual([1, [], [[1]]]);
    // Somebody was faster.
    writeCrate('drawer-a', { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [], berth: 'bunk:1', turn: 1 });
    ui.update(0.1);
    expect(slides[1]).toHaveBeenLastCalledWith(0);
    writeCrate('drawer-a', { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [] });
    ui.update(0.1);
    expect(slides[1]).toHaveBeenLastCalledWith(1);
    target.onRelease!();
    expect(slides[1]).toHaveBeenLastCalledWith(0);
    // The other one is somewhere else to go to, and neither is the bed that somebody lies in.
    go('bunk:0');
    expect(begin.mock.calls.map(([, { id }]) => id)).toEqual(['bunk/1', 'bunk/0']);
    // There may be no way to it.
    furnish(
      bed, piece('w1', 'sofa-back', -1, 1.1), piece('w2', 'sofa-back', 1, 1.1), piece('w3', 'sofa-back', -1, -1.1), piece('w4', 'sofa-back', 1, -1.1),
      piece('w5', 'sofa-back', 1.6, 0, 1), piece('w6', 'sofa-back', -1.6, 0, 1),
    );
    go('bunk:1');
    expect([begin.mock.calls.length, said.hints]).toEqual([2, ['There is no way to get to it.']]);
    begin.mockRestore();
    furnish(...before);
  });

  it('is left as its bed is moved or taken away, and no other', async () => {
    const { deviceFocus } = await import('./deviceFocus');
    const [active, at, leave] = [vi.spyOn(deviceFocus, 'isActive'), vi.spyOn(deviceFocus, 'getActiveDeviceId'), vi.spyOn(deviceFocus, 'forceRelease').mockReturnValue(undefined)];
    const goes = (id: string): boolean => {
      leave.mockClear();
      room.evictAndDefocusForItem.call({ player: { getSeatedSeatId: () => null } } as never, id);
      return leave.mock.calls.length > 0;
    };
    active.mockReturnValue(true);
    at.mockReturnValue('bunk/1');
    expect(['bunk', 'bunk-2', 'bun', 'sofa'].map(goes)).toEqual([true, false, false, false]);
    at.mockReturnValue('sofa');
    expect(['bunk', 'sofa'].map(goes)).toEqual([false, true]);
    active.mockReturnValue(false);
    expect(goes('sofa')).toBe(false);
    for (const spy of [active, at, leave]) spy.mockRestore();
  });

  it('has a click on it go there, in every view, and one on the bed itself be for a berth, however low', () => {
    const [main, world, edit] = ['./main.ts', './world.ts', './editMode.ts'].map((file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'));
    const from = (text: string): string => main.slice(main.indexOf(text));
    const click = from('function onCanvasClick(');
    const order = ['if (openDrawer(piece)) return;', 'world.requestDeviceFocus(deviceId, piece);', 'if (onBunkBed(raycaster, giveTo)) return;', 'const deviceMeshes: THREE.Object3D[] = [];'].map((text) => click.indexOf(text));
    expect([order[0] > 0, order]).toEqual([true, [...order].sort((a, b) => a - b)]);
    expect(from('function openDrawer(')).toMatch(/^[^\n]+\n  const berth = object\.userData\.drawer as string \| undefined;\n  if \(berth\) world\.goToDrawer\(berth\);\n  return berth !== undefined;\n\}/);
    // The nearest piece has it, or a friend who stands before the bed.
    expect(from('function onBunkBed(')).toMatch(/^[^\n]+\n  const piece = pickPiece\(ray, world\.furnitureGroups\);\n  if \(!piece\?\.object\.userData\.ofBunk\) return false;\n  const friend = friendUnder\(ray, piece\.distance\);\n  if \(friend\) giveTo\(friend\);\n  return friend !== null \|\| openDrawer\(piece\) \|\| world\.sitOnPiece\(piece\.itemId, piece\.point\);\n\}/);
    expect(main).toMatch(/freeDrawer: \(\) => world && freeDrawerNear\(world\.getPlayer\(\)\.getPosition\(\)\),\s+toDrawer: \(berth\) => \{\s+putPhoneAway\(\);\s+world\.goToDrawer\(berth\);\s+\},/);
    expect(world).toContain('  "bunk-bed": (piece, id) => showDrawers(piece, drawersOf(id)),');
    // A bed goes only without anything of whoever takes it away, and they hear whose else is put away.
    expect(edit).toMatch(/const drawers = fullDrawersOf\(itemId\);\s+if \(drawers\.some\(isMine\)\) \{\s+showHint\("CAN'T REMOVE[^"]+"[^;]*;\s+return;/);
    expect(edit).toContain('${putAwayWords(drawers)}${left}${books}`');
  });
});

const piece = (id: string, kind: FurnitureItem['kind'], x: number, z: number, over: Partial<FurnitureItem> = {}): FurnitureItem => ({ id, kind, pos: { x, z }, rot: 0, movable: true, ...over });
const label = { by: { key: 'bo-key', name: 'Bo' }, at: 1, opens: [] };
const ORBIT = new THREE.Vector3(0, 0, -3);
/** A room that follows its records, as far as it goes for its furniture. */
function follow() {
  const before = FURNITURE.splice(0, FURNITURE.length);
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  const groups = new Map<string, THREE.Group>();
  const world = Object.assign(Object.create(room) as Room, {
    furnitureBuilt: true, furnitureGroups: groups, arcadeCabinetVisuals: new Map(), cratesShown: [], cratesDrawn: new WeakSet(), standsDrawn: new Map(), remotePlayers: new Map(), around: {},
    player: { onObstaclesChanged: vi.fn(), getPosition: () => ORBIT },
    isPlayerActive: () => true, hasPower: () => true, followRoomShift() {}, evictAndDefocusForItem: vi.fn(), updateNorthDoorForFireplace() {}, updateSideWallCoverage() {},
    refreshOutdoorFloor() {}, reconcileRobots() {}, computeRobotPatrol() {}, removeFurnitureVisuals: (id: string) => groups.delete(id),
    registerFurnitureGroup(item: FurnitureItem) {
      groups.set(item.id, buildItemGroup(item));
      room.placeFurniture.call(world as never, item);
    },
    rebakeRoom() {
      rebuildObstacles();
      rebakeWalkableGrid();
      rebuildDevices();
    },
  });
  doc.getMap('furniture').observe(() => { room.reconcileFurniture.call(world as never, readAllFurniture(), true); });
  const seen = (id: string): number[] => {
    const { position, rotation } = groups.get(id)!;
    return [...position.toArray(), Math.round(rotation.y / (Math.PI / 2))].map((n) => Math.round(n * 1000) / 1000 + 0);
  };
  return { world, groups, seen, done: () => { FURNITURE.splice(0, FURNITURE.length, ...before); rebuildDevices(); } };
}

describe('🏬 a rack', () => {
  it('has its crates in the room where it stands, and takes them along when somebody moves it', () => {
    const { world, groups, seen, done } = follow();
    writeFurnitureItem(piece('rack', 'cargo-rack', 0, 0));
    writeCrate('crate-a', label, piece('crate-a', 'cargo-crate', 4, 4, { bay: 'rack:2' }));
    const { evictAndDefocusForItem: left, player } = world as unknown as { evictAndDefocusForItem: ReturnType<typeof vi.fn>; player: { onObstaclesChanged: ReturnType<typeof vi.fn> } };
    expect(seen('crate-a')).toEqual([0.5, 1.1, 0, 0]);
    const crate = groups.get('crate-a');
    writeFurnitureItem(piece('rack', 'cargo-rack', -2, 1, { rot: 1 }));
    expect([seen('rack'), seen('crate-a'), groups.get('crate-a') === crate]).toEqual([[-2, 0, 1, 1], [-2, 1.1, 0.5, 1], true]);
    // Whoever is at the crate is not there any more, or on the way to where it was.
    expect([left.mock.calls, player.onObstaclesChanged.mock.calls.slice(-2)]).toEqual([[['rack'], ['crate-a']], [['rack'], ['crate-a']]]);
    // Into the bay under that, which is the same place on the floor; and out of the rack.
    writeFurnitureItem(piece('crate-a', 'cargo-crate', 4, 4, { bay: 'rack:0' }));
    expect([seen('crate-a'), left.mock.calls.length]).toEqual([[-2, 0.1, 0.5, 1], 3]);
    writeFurnitureItem(piece('crate-a', 'cargo-crate', -2, 0.5, { rot: 1 }));
    expect([seen('crate-a'), FURNITURE.find(({ id }) => id === 'crate-a')]).toEqual([[-2, 0, 0.5, 1], piece('crate-a', 'cargo-crate', -2, 0.5, { rot: 1 })]);
    writeFurnitureItem(piece('crate-a', 'cargo-crate', 4, 4, { bay: 'rack:1' }));
    // Without its rack it stands on the floor.
    deleteFurnitureItem('rack');
    expect([seen('crate-a'), groups.has('rack')]).toEqual([[4, 0, 4, 0], false]);
    done();
  });

  it('has a click in a free bay be for the rack, and one on a crate for that', () => {
    const { world, groups, done } = follow();
    writeFurnitureItem(piece('rack', 'cargo-rack', 0, 0));
    writeCrate('crate-a', label, piece('crate-a', 'cargo-crate', 4, 4, { bay: 'rack:0' }));
    const meets = (x: number, y: number): string | undefined => {
      room.updateCrates.call(world as never);
      for (const group of groups.values()) group.updateMatrixWorld(true);
      return pickPiece(new THREE.Raycaster(new THREE.Vector3(x, y, -4), new THREE.Vector3(0, 0, 1)), groups)?.itemId;
    };
    expect([meets(0.5, 0.6), meets(-0.5, 0.6), meets(0.5, 1.6), meets(-0.5, 1.6), meets(0.5, 2.6)]).toEqual(['crate-a', 'rack', 'rack', 'rack', undefined]);
    writeCrate('crate-b', label, piece('crate-b', 'cargo-crate', 4, 4, { bay: 'rack:3' }));
    deleteFurnitureItem('crate-a');
    expect([meets(0.5, 0.6), meets(-0.5, 1.6)]).toEqual(['rack', 'crate-b']);
    done();
  });

  it('is gone to from the side that the player comes from, and so is what stands in it', async () => {
    const { deviceFocus } = await import('./deviceFocus');
    const { world, groups, done } = follow();
    const begin = vi.spyOn(deviceFocus, 'beginFocus').mockReturnValue(undefined);
    writeFurnitureItem(piece('rack', 'cargo-rack', 0, 0));
    writeCrate('crate-a', label, piece('crate-a', 'cargo-crate', 4, 4, { bay: 'rack:3' }));
    writeCrate('crate-b', label, piece('crate-b', 'cargo-crate', 4, 4));
    const go = (id: string, z: number): { front: { x: number; z: number }; eye: THREE.Vector3; anchor: THREE.Vector3; faceAngle: number; id: string; kind: string } => {
      ORBIT.z = z;
      room.requestDeviceFocus.call(world as never, id);
      return begin.mock.calls.at(-1)![1] as never;
    };
    for (const [id, kind] of [['rack', 'cargoRack'], ['crate-a', 'cargoCrate']]) {
      const [before, behind] = [go(id, -3), go(id, 3)];
      expect([before.id, before.kind, before.front.z < -0.5, before.eye.z < -1.5, Math.cos(before.faceAngle) > 0.9]).toEqual([id, kind, true, true, true]);
      expect([behind.front.z > 0.5, behind.eye.z > 1.5, Math.cos(behind.faceAngle) < -0.9]).toEqual([true, true, true]);
    }
    expect(go('crate-a', -3).anchor.y).toBeGreaterThan(1.2);
    // From before the rack at one's back.
    writeCrate('crate-c', label, piece('crate-c', 'cargo-crate', 4, 4, { bay: 'rack:0' }));
    const eyes = (): number[] => ['rack', 'crate-c'].map((id) => go(id, -1).eye.z);
    expect(Math.max(...eyes())).toBeLessThan(-2);
    writeFurnitureItem(piece('opposite', 'cargo-rack', 0, -2));
    for (const group of groups.values()) group.updateMatrixWorld(true);
    expect(Math.min(...eyes())).toBeGreaterThan(-1.4);
    deleteFurnitureItem('opposite');
    // One on the floor is as before, from wherever they come.
    expect(go('crate-b', -3)).toMatchObject({ front: findDevice('crate-b')!.front, eye: findDevice('crate-b')!.eye });
    // There may be no way to it, nor to what is in it.
    said.hints.length = 0;
    const calls = begin.mock.calls.length;
    for (const [i, [x, z, rot]] of ([[-1, -1.1, 0], [1, -1.1, 0], [-1, 1.1, 0], [1, 1.1, 0], [1.6, 0, 1], [-1.6, 0, 1]] as const).entries()) writeFurnitureItem(piece(`w${i}`, 'sofa-back', x, z, { rot }));
    for (const id of ['rack', 'crate-a']) room.requestDeviceFocus.call(world as never, id);
    expect([begin.mock.calls.length, said.hints]).toEqual([calls, Array(2).fill('There is no way to get to it.')]);
    begin.mockRestore();
    done();
  });

  it('has its panel, and the PACK page, send the fox on, and puts in what that brought', () => {
    const [main, world, dev] = ['./main.ts', './world.ts', './devMenu.ts'].map((file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'));
    expect(world).toContain('goTo: (id) => deviceFocus.releaseThen(() => this.requestDeviceFocus(id)),');
    expect(world).toContain('putIn: (bay, quote) => deviceFocus.releaseThen(() => this.onPutIn?.(bay, quote)),');
    expect(main).toContain('world.onPutIn = (bay, quote) => void arms?.setItDown(bay, quote);');
    expect(main).toMatch(/toCrate: \(crate\) => \{\s+putPhoneAway\(\);\s+world\.requestDeviceFocus\(crate\);\s+\},/);
    expect(dev).toMatch(/'cargo-rack': '[^']*RACK/);
  });
});

describe('🤝 a mat that two players swap something on', () => {
  const [me, bo] = [{ key: getIdentityPub(), name: 'Me' }, { key: 'bo-key', name: 'Bo' }];

  it('has the player go to their own end of it, and nobody else', async () => {
    const { deviceFocus } = await import('./deviceFocus');
    const { world, groups, done } = follow();
    bindSwapsDoc(new Y.Doc());
    const begin = vi.spyOn(deviceFocus, 'beginFocus').mockReturnValue(undefined);
    const ids = swapIds('home', me.key, bo.key);
    const mine = sideFor(me.key, bo.key);
    writeFurnitureItem(piece('chair', 'armchair-left', 4, 4));
    writeFurnitureItem(piece(ids.mat, 'swap-mat', 0, 0));
    ORBIT.set(0, 0, -3);
    const go = (): { id: string; kind: string; front: { x: number; z: number } } | undefined => {
      room.requestDeviceFocus.call(world as never, ids.mat);
      return begin.mock.calls.splice(0).at(-1)?.[1];
    };
    /** How far from the end of it that is at this z they stand then. */
    const off = (z: number): number => {
      const { x, z: at } = go()!.front;
      return Math.hypot(x, at - z);
    };
    // Nothing says yet between whom it is.
    expect([go(), said.hints.splice(0)]).toEqual([undefined, ['Nothing says whose this one is.']]);
    const between = (one: typeof bo, other: typeof bo): void => {
      writeCrate(ids[mine], { by: one, at: 1, opens: [other] });
      writeCrate(ids[otherSide(mine)], { by: other, at: 1, opens: [one] });
    };
    between(me, bo);
    const end = (side: Side): number => (side === 'a' ? -1 : 1);
    expect([go(), said.hints.splice(0)]).toMatchObject([{ id: ids.mat, kind: 'swapMat' }, []]);
    expect(off(end(mine) * 1.4)).toBeLessThan(0.55);
    // As it is turned, and from beside it where something stands at that end.
    writeFurnitureItem(piece(ids.mat, 'swap-mat', 0, 0, { rot: 2 }));
    expect(off(-end(mine) * 1.4)).toBeLessThan(0.55);
    writeFurnitureItem(piece('sofa', 'sofa-back', 0, -end(mine) * 1.6));
    expect(off(-end(mine) * 1.4)).toBeGreaterThan(0.55);
    // Or there is no way to it.
    for (const [i, [x, z, rot]] of ([[0, 1.5, 0], [0, -1.5, 0], [1.2, 0, 1], [-1.2, 0, 1]] as const).entries()) writeFurnitureItem(piece(`w${i}`, 'sofa-back', x, z, { rot }));
    expect([go(), said.hints.splice(0)]).toEqual([undefined, ['There is no way to get to it.']]);
    // What lies on it shows, and changes with every word of either.
    const lumps = (): number => {
      room.updateCrates.call(world as never);
      let count = 0;
      groups.get(ids.mat)!.traverse((part) => { if (part instanceof THREE.InstancedMesh) count += part.count; });
      return count;
    };
    expect(lumps()).toBe(0);
    noteCrateCount(ids[mine], 'packA', { in: oreOf({ iron: 7 }), out: oreOf({ iron: 2 }) });
    expect(lumps()).toBeGreaterThan(0);
    // To anybody else it is none of theirs.
    between({ key: 'cy-key', name: 'Cy' }, bo);
    const names = mine === 'a' ? 'Cy and Bo' : 'Bo and Cy';
    expect([go(), said.hints.splice(0)]).toEqual([undefined, [`🤝 This is between ${names}.`]]);
    begin.mockRestore();
    done();
  });

  it('is looked at once a second and whenever one of the two says something, and gone to from the PACK page', () => {
    const [main, world] = ['./main.ts', './world.ts'].map((file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'));
    const from = (text: string): string => main.slice(main.indexOf(text));
    expect(from('async function tendMats(').slice(0, 900)).toMatch(/isHere: isPlayerHere,[\s\S]+tellNews\(news\.map\(\(one\) => \(\{ says: swapWords\(one\), about: `swap:\$\{one\.other\.key\}` \}\)\)\);/);
    // (Not in the middle of what the room is just being told.)
    expect(main).toContain('subscribeSwaps(() => { setTimeout(() => void tendMats(), 0); });');
    expect(main).toMatch(/toMat: \(mat\) => \{\s+putPhoneAway\(\);\s+world\.requestDeviceFocus\(mat\);\s+\},/);
    expect(main).toContain('world.isPlayerHere = isPlayerHere;');
    expect(world).toMatch(/if \(device\.kind === "swapMat"\) \{\s+this\.goToMat\(device\);\s+return;/);
  });
});

describe('🧰 the room’s trunk', () => {
  const item: FurnitureItem = { id: 'storage-trunk', kind: 'storage-trunk', pos: { x: 0, z: 0 }, rot: 0, movable: true };

  it('shows what is in it once it stands there, and whenever that changes', () => {
    const before = FURNITURE.splice(0, FURNITURE.length, item);
    const doc = new Y.Doc();
    bindFurnitureDoc(doc);
    bindModuleBuildDoc(doc, 'home');
    bindCratesDoc(doc);
    writeFurnitureItem(item);
    const lumps = (trunk: THREE.Group): number => {
      let count = -1;
      trunk.traverse((part) => { if (part instanceof THREE.InstancedMesh) count = part.count; });
      return count;
    };
    const world = { furnitureGroups: new Map([[item.id, buildItemGroup(item)]]), cratesShown: [], cratesDrawn: new WeakSet(), standsDrawn: new Map(), remotePlayers: new Map() };
    const look = (): number => {
      room.updateCrates.call(world as never);
      return lumps(world.furnitureGroups.get(item.id)!);
    };
    const { id } = useTrunk(item.id)!;
    noteCrateCount(id, 'packA', { in: oreOf({ iron: 7 }), out: oreOf({ iron: 2 }) });
    expect(look()).toBe(5);
    noteCrateCount(id, 'packB', { in: oreOf({ ice: 3 }), out: noOre() });
    expect(look()).toBe(8);
    // (It may be drawn anew, as when the room has other colours.)
    world.furnitureGroups.set(item.id, buildItemGroup(item));
    expect(look()).toBe(8);
    FURNITURE.splice(0, FURNITURE.length, ...before);
  });

  it('has its panel, which asks who may edit the room, and goes only without anything of whoever takes it away', () => {
    const [world, edit, dev] = ['./world.ts', './editMode.ts', './devMenu.ts'].map((file) => readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8'));
    expect(world).toMatch(/if \(device\.kind === "storageTrunk"\) \{\s+const ui = createTrunkUI\(\{\s+itemId: deviceId, left: cargoLeft, people: \(\) => this\.peopleToName\(\), editsRoom: \(\) => canEditRoom\(\)\.ok,\s+wear: \(outfit\) => \{ this\.applyLocalOutfit\(outfit\); \},\s+find: \(item\) => spotFacingPlayer\(this, item, device\),\s+\}\);/);
    expect(edit).toMatch(/const trunk = item\.kind === 'storage-trunk' \? trunkAt\(itemId\) : null;\s+if \(trunk && oreTotal\(ownInTrunk\(trunk\)\) > 0\) \{\s+showHint\("CAN'T REMOVE[^"]+"[^;]*;\s+return;\s+\}\s+const left = trunk && oreTotal\(trunk\.ore\) > 0 \? trunkAwayWords\(trunk\.ore\) : '';/);
    // 📚 And so is a bookshelf.
    expect(world).toMatch(/if \(device\.kind === "bookshelf"\) \{\s+const ui = createShelfUI\(\{\s+itemId: deviceId, left: cargoLeft, people: \(\) => this\.peopleToName\(\), editsRoom: \(\) => canEditRoom\(\)\.ok,/);
    expect(edit).toMatch(/const shelf = item\.kind === BOOKSHELF \? shelfAt\(itemId\) : null;\s+if \(shelf && oreTotal\(ownInTrunk\(shelf\)\) > 0\) \{\s+showHint\("CAN'T REMOVE[^"]+"[^;]*;\s+return;/);
    // What the DEV menu puts in there is for everybody.
    expect(dev).toContain('const slot = addThing(trunk.id, def);');
  });
});
