/**
 * 🏬 Racks in EDIT ROOM: a rack goes with the crates in it, on the screen as in the room's
 * records, a crate in one stays there, and a rack is only removed without any. And racks can
 * stand back to back, in rows. 🤝 A mat of two players goes away with what lies on it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as Y from 'yjs';

const said = vi.hoisted(() => {
  // (editMode.ts looks at the page's address as it loads.)
  const g = globalThis as unknown as { window?: unknown; localStorage?: unknown };
  g.window ??= { location: { search: '' }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  const store = new Map<string, string>();
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
  return { hints: [] as string[] };
});
vi.mock('./hud', () => ({ showHint: (text: string) => { said.hints.push(text); }, updateDebugHUD: () => undefined }));
vi.mock('./deviceFocus', () => ({ isDeviceFocusActive: () => false, deviceFocus: {} }));
vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann', getDefaultRoomId: () => 'home' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));

import { bindCratesDoc, noteCrateCount, writeCrate } from './cratesDoc';
import { rebuildDevices } from './devices';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { roomEdit, setRoomEditPermission, validatePlacement } from './editMode';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE, furnitureVisualYaw, itemAabb } from './furniture';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { rebuildObstacles } from './obstacles';
import { noOre, oreOf } from './ore';
import { rebakeWalkableGrid } from './pathfinding';
import type { Needed } from './rackFloor';
import { bayOf, highOf } from './racks';
import { rebuildSeats } from './seats';
import { collectRequiredReachable, findSpawnSpot } from './spawnSpot';
import { rebuildStands } from './stands';
import { swapIds } from './swaps';
import { bindSwapsDoc } from './swapsDoc';
import { startVat } from './vatJob';
import { bindWarehouseDoc, logsOf } from './warehouseDoc';
import type { World } from './world';

const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable: true });
const groups = new Map<string, THREE.Group>();
const changed = vi.fn();
const world = {
  furnitureGroups: groups,
  getPlayer: () => ({ getPosition: () => new THREE.Vector3(-4, 0, -4), getSeatedSeatId: () => null, isSwimming: () => false, onObstaclesChanged: changed, evictFromSeat() {} }),
  doorsInReach: () => [], getRemotePlayerPositions: () => [], refreshOutdoorFloor() {}, refreshRobots() {}, setEditMode() {}, removeFurnitureVisuals: (id: string) => groups.delete(id),
};
interface Carry { candidatePos: { x: number; z: number }; candidateRot: Rot; requiredReachable: Needed[] }
const edit = roomEdit as unknown as {
  world: unknown; active: boolean; selectedId: string | null; carrying: Carry | null;
  beginCarry(id: string): void; rotateCarry(): void; commitCarry(): void; cancelCarry(why: 'user' | 'teardown'): void; removeSelected(): void;
  showCarried(id: string, group: THREE.Object3D, at: { x: number; z: number }, rot: Rot): void;
};
const last = (): string | undefined => said.hints.splice(0).at(-1);
let doc: Y.Doc;

/** The room's furniture as its records have it (World.reconcileFurniture). */
function follow(): void {
  FURNITURE.splice(0, FURNITURE.length, ...[...readAllFurniture()].map(([id, { x, z, ...rec }]) => ({ id, pos: { x, z }, ...rec })));
  groups.clear();
  for (const item of FURNITURE) {
    const group = new THREE.Group();
    group.position.set(item.pos.x, highOf(item), item.pos.z);
    group.rotation.y = item.rot * (Math.PI / 2);
    groups.set(item.id, group);
  }
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
  rebuildStands();
  rebuildDevices();
}
const crate = (id: string, rack: string, no: number, by = 'ann-key'): void =>
  writeCrate(id, { by: { key: by, name: 'Ann' }, at: 1, opens: [] }, { ...piece(id, 'cargo-crate', 5, 5), bay: bayOf(rack, no) });
/** Where they are seen, and how they are turned. */
const seen = (...ids: string[]) => ids.map((id) => {
  const { position: { x, y, z }, rotation } = groups.get(id)!;
  return [x, y, z, rotation.y / (Math.PI / 2)].map((n) => Math.round(n * 1000) / 1000 + 0);
});

beforeEach(() => {
  doc = new Y.Doc();
  for (const bind of [bindFloorPlan, bindDoorLayoutDoc, bindFurnitureDoc, bindCratesDoc, bindWarehouseDoc, bindSwapsDoc]) bind(doc); // 12 × 12 m
  bindModuleBuildDoc(doc, 'home');
  setRoomEditPermission(() => ({ ok: true }));
  for (const item of [piece('rack', 'cargo-rack', 0, 0), piece('other', 'cargo-rack', 3, 3), piece('computer', 'wall-computer', 5, 5.97, 2)]) writeFurnitureItem(item);
  crate('crate-a', 'rack', 0);
  crate('crate-b', 'rack', 3);
  crate('crate-c', 'other', 0);
  follow();
  changed.mockClear();
  said.hints.length = 0;
  Object.assign(edit, { world, active: true, selectedId: null, carrying: null });
});

describe('a rack that is moved', () => {
  it('has its crates with it wherever it is held, and back where they were if that is called off', () => {
    const before = seen('rack', 'crate-a', 'crate-b', 'crate-c');
    expect(before).toEqual([[0, 0, 0, 0], [0.5, 0.1, 0, 0], [-0.5, 1.1, 0, 0], [3.5, 0.1, 3, 0]]);
    edit.beginCarry('rack');
    edit.showCarried('rack', groups.get('rack')!, { x: -2, z: 1 }, 0);
    expect(seen('rack', 'crate-a', 'crate-b', 'crate-c')).toEqual([[-2, 0, 1, 0], [-1.5, 0.1, 1, 0], [-2.5, 1.1, 1, 0], [3.5, 0.1, 3, 0]]);
    edit.rotateCarry();
    const { candidatePos: { x, z } } = edit.carrying!;
    expect(seen('rack', 'crate-a', 'crate-b')).toEqual([[x, 0, z, 1], [x, 0.1, z - 0.5, 1], [x, 1.1, z + 0.5, 1]]);
    edit.cancelCarry('user');
    expect([seen('rack', 'crate-a', 'crate-b', 'crate-c'), last()]).toEqual([before, 'Move cancelled.']);
    expect(FURNITURE.find(({ id }) => id === 'crate-a')).toMatchObject({ pos: { x: 0.5, z: 0 }, rot: 0, bay: 'rack:0' });
  });

  it('is seen with its crates where somebody else put it while one had it in hand, and not where it was', () => {
    edit.beginCarry('rack');
    edit.showCarried('rack', groups.get('rack')!, { x: 2, z: -3 }, 0);
    // (As World.reconcileFurniture has it: the pieces of this room change, and that ends the carry.)
    writeFurnitureItem(piece('rack', 'cargo-rack', -2.5, 2, 1));
    const all = readAllFurniture();
    for (const item of FURNITURE) {
      const { x, z, rot } = all.get(item.id)!;
      Object.assign(item, { pos: { x, z }, rot });
    }
    edit.cancelCarry('teardown');
    expect([edit.carrying, seen('rack', 'crate-a', 'crate-b', 'crate-c')]).toEqual([null, [[-2.5, 0, 2, 1], [-2.5, 0.1, 1.5, 1], [-2.5, 1.1, 2.5, 1], [3.5, 0.1, 3, 0]]]);
  });

  it('is written down alone, and its crates are where they are to be by the time that the room hears of it', () => {
    const at: unknown[] = [];
    const wrote: string[][] = [];
    doc.getMap('furniture').observe((event) => {
      wrote.push([...event.keysChanged]);
      const all = readAllFurniture();
      at.push(FURNITURE.map(({ id, kind, pos, rot, movable, bay }) => [id, { kind, ...pos, rot, movable, ...(bay !== undefined && { bay }) }]).filter(([id, item]) => JSON.stringify(all.get(id as string)) !== JSON.stringify(item)));
    });
    edit.beginCarry('rack');
    edit.rotateCarry();
    edit.carrying!.candidatePos = { x: -2.5, z: 2 };
    edit.commitCarry();
    expect([edit.carrying, last(), wrote, at, changed.mock.calls]).toEqual([null, 'Placed.', [['rack']], [[]], [['rack']]]);
    expect(Object.fromEntries(readAllFurniture())).toMatchObject({
      rack: { x: -2.5, z: 2, rot: 1 }, 'crate-a': { x: -2.5, z: 1.5, rot: 1, bay: 'rack:0' }, 'crate-b': { x: -2.5, z: 2.5, rot: 1, bay: 'rack:3' }, 'crate-c': { x: 3.5, z: 3 },
    });
    expect(seen('crate-a', 'crate-b')).toEqual([[-2.5, 0.1, 1.5, 1], [-2.5, 1.1, 2.5, 1]]);
  });

  it('may go where it stands already in part, and what is in it is not in its way', () => {
    const from = { x: -4, z: -4 };
    const [rack, crate_] = ['rack', 'crate-a'].map((id) => FURNITURE.find((item) => item.id === id)!);
    const goes = (at: { x: number; z: number }): unknown => validatePlacement(rack, at, 0, { playerPositions: [from], floodFrom: from, requiredReachable: [] });
    expect([goes({ x: 1, z: 0 }), goes({ x: 0, z: 0.5 }), goes({ x: 3, z: 2.5 })]).toEqual([{ ok: true }, { ok: true }, { ok: false, reason: 'overlaps other' }]);
    expect(itemAabb(crate_)).toBeNull();
  });

  it('🗄️ has its machines with it, too, and stays as long as there are any in it', () => {
    writeFurnitureItem(piece('slots', 'machine-rack', -3.5, 3.5));
    for (const [id, kind, no] of [['a', 'air-scrubber', 0], ['b', 'fuel-cell-small', 3]] as const) writeFurnitureItem({ ...piece(id, kind, 0, 0), bay: bayOf('slots', no) });
    follow();
    edit.beginCarry('slots');
    edit.showCarried('slots', groups.get('slots')!, { x: -2.5, z: 3.5 }, 0);
    expect(seen('slots', 'a', 'b')).toEqual([[-2.5, 0, 3.5, 0], [-2.5, 0.1, 3.5, 0], [-2.5, 1.6, 3.5, 0]]);
    edit.cancelCarry('user');
    expect(seen('slots', 'a', 'b')).toEqual([[-3.5, 0, 3.5, 0], [-3.5, 0.1, 3.5, 0], [-3.5, 1.6, 3.5, 0]]);
    said.hints.length = 0;
    edit.selectedId = 'slots';
    edit.removeSelected();
    expect([readAllFurniture().has('slots'), last()]).toEqual([true, expect.stringMatching(/machine/)]);
    for (const id of ['a', 'b']) deleteFurnitureItem(id);
    follow();
    edit.selectedId = 'slots';
    edit.removeSelected();
    expect(readAllFurniture().has('slots')).toBe(false);
  });

  it('need not leave itself or its crates within reach where it was', () => {
    const places = (id: string): string[] => {
      edit.beginCarry(id);
      const all = edit.carrying!.requiredReachable.filter(({ or }) => or).map(({ x, z }) => `${x},${z}`);
      edit.cancelCarry('user');
      return all;
    };
    expect([places('rack'), places('other')]).toEqual([['3,1.95'], ['0,-1.05']]);
  });
});

describe('anything else that is moved', () => {
  it('stays as it was built, at a slant too, however it is turned and wherever it ends up', () => {
    writeFurnitureItem(piece('casino-cashier', 'cashier-atm', -2, -2, 1));
    follow();
    const group = groups.get('casino-cashier')!;
    const quarters = (): number => Math.round((group.rotation.y / (Math.PI / 2)) * 100) / 100;
    const at = (rot: Rot): number => furnitureVisualYaw({ id: 'casino-cashier', rot }) / (Math.PI / 2);
    group.rotation.y = furnitureVisualYaw({ id: 'casino-cashier', rot: 1 });
    edit.beginCarry('casino-cashier');
    edit.showCarried('casino-cashier', group, { x: -2.5, z: -2.5 }, edit.carrying!.candidateRot);
    expect([quarters(), at(1)]).toEqual([0.5, 0.5]);
    edit.rotateCarry();
    expect(quarters()).toBe(at(2));
    edit.cancelCarry('user');
    expect(quarters()).toBe(at(1));
    edit.beginCarry('casino-cashier');
    edit.rotateCarry();
    edit.carrying!.candidatePos = { x: -2.5, z: -2.5 };
    edit.commitCarry();
    expect([quarters(), last(), readAllFurniture().get('casino-cashier')]).toEqual([at(2), 'Placed.', expect.objectContaining({ x: -2.5, z: -2.5, rot: 2 })]);
  });
});

describe('a warehouse', () => {
  /** May this one stand there, as the others do, for a player over there? */
  const goes = (item: FurnitureItem, from = { x: -4, z: -4 }) => {
    const said = validatePlacement(item, item.pos, item.rot, { playerPositions: [from], floodFrom: from, requiredReachable: collectRequiredReachable(from) });
    return said.ok || said.reason;
  };
  const stand = (...items: FurnitureItem[]): void => {
    for (const id of [...readAllFurniture().keys()]) deleteFurnitureItem(id);
    for (const item of [piece('computer', 'wall-computer', 5, 5.97, 2), ...items]) writeFurnitureItem(item);
    follow();
  };
  const next = (z: number, x = 0): FurnitureItem => piece('next', 'cargo-rack', x, z);

  it('has its racks stand back to back, whichever comes first, as long as one side of each is free', () => {
    stand(piece('rack', 'cargo-rack', 0, 0));
    crate('crate-a', 'rack', 0);
    follow();
    // (It looks to −z, as far as that can be said of one that is open on both sides.)
    expect([goes(next(-1)), goes(next(1)), goes(next(-1.5)), goes(next(-2.5)), goes(next(0.5))]).toEqual([true, true, true, true, 'overlaps rack']);
    stand(piece('rack', 'cargo-rack', 0, 0), piece('behind', 'cargo-rack', 0, 1));
    crate('crate-a', 'rack', 0);
    follow();
    expect([goes(next(-1)), goes(next(-2.5)), goes(next(2)), goes(next(3.5))]).toEqual(['would seal off part of the room', true, 'would seal off part of the room', true]);
    // Nor may the way to that side be shut.
    const wall = [-5, -3, 3, 5].map((x) => piece(`wall${x}`, 'cargo-rack', x, 0));
    stand(piece('rack', 'cargo-rack', 0, 0), piece('before', 'cargo-rack', 0, -1), ...wall, piece('left', 'cargo-rack', -1.5, 0, 1));
    expect(goes(piece('next', 'cargo-rack', 1.5, 0, 1))).toBe('would seal off part of the room');
    // (From in there it is the other side that has to stay open, which it does.)
    expect(goes(piece('next', 'cargo-rack', 1.5, 0, 1), { x: -4, z: 4 })).toBe('would seal off part of the room');
  });

  it('lets one of them go to the other side of the next, which is open on the first side then', () => {
    stand(piece('rack', 'cargo-rack', 0, 0), piece('behind', 'cargo-rack', 0, 1));
    const from = { x: -4, z: -4 };
    const moved = (z: number): unknown => {
      edit.beginCarry('behind');
      const { requiredReachable } = edit.carrying!;
      const item = FURNITURE.find(({ id }) => id === 'behind')!;
      const said = validatePlacement(item, { x: 0, z }, 0, { playerPositions: [from], floodFrom: from, requiredReachable });
      edit.cancelCarry('user');
      return said.ok || said.reason;
    };
    expect([moved(-1), moved(1.5), moved(4)]).toEqual([true, true, true]);
    // But not where something else is on that side by then, or too near to it for a fox.
    for (const [z, shut] of [[1.6, true], [1.95, true], [2, false]] as const) {
      stand(piece('rack', 'cargo-rack', 0, 0), piece('behind', 'cargo-rack', 0, 1), { ...piece('third', 'cargo-rack', 0, 0), pos: { x: 0, z } });
      expect([z, moved(-1)]).toEqual([z, shut ? 'would seal off part of the room' : true]);
    }
  });

  it('🗄️ or a data center has its racks for machines so, too, but each with its front open', () => {
    const slots = (id: string, z: number, rot: Rot = 0): FurnitureItem => piece(id, 'machine-rack', 0.5, z, rot);
    stand(slots('rack', 0.5));
    // Back to back, and side by side, whichever way that one looks.
    expect([goes(slots('next', 1.5, 2)), goes({ ...slots('next', 0.5), pos: { x: 1.5, z: 0.5 } }), goes(slots('next', -0.5, 2))]).toEqual([true, true, 'would block a stand-point']);
    // Its own front may not be to the back of the next, nor the front of that shut.
    expect([goes(slots('next', 1.5, 0)), goes(slots('next', -0.5, 0)), goes(piece('next', 'sofa-back', 0.5, -0.5))])
      .toEqual(['nobody could get to it there', 'would block a stand-point', 'would block a stand-point']);
    // Nor is it to a wall.
    const byTheWall = (rot: Rot): FurnitureItem => ({ ...slots('next', -5.5, rot), pos: { x: 3.5, z: -5.5 } });
    expect([goes(byTheWall(0)), goes(byTheWall(2))]).toEqual(['nobody could get to it there', true]);
  });

  it('has none that nobody could get to', () => {
    const around = [piece('a', 'cargo-rack', 0, -1), piece('b', 'cargo-rack', 0, 1), piece('c', 'cargo-rack', -1.5, 0, 1), piece('d', 'cargo-rack', 1.5, 0, 1)];
    stand(...around);
    expect(goes(next(0))).toBe('nobody could get to it there');
    // Nor from one end only.
    stand(...around.slice(0, 3));
    expect(goes(next(0))).toBe('nobody could get to it there');
    // (Nothing but a rack has to be open like that.)
    stand(...around.slice(0, 2));
    expect([goes(next(0)), goes(piece('next', 'sofa-back', 0, 0))]).toEqual(['nobody could get to it there', true]);
    // One side will do, and it goes by how it is turned.
    stand(...around.slice(1));
    expect([goes(next(0)), goes(piece('next', 'cargo-rack', 0, -0.5, 1))]).toEqual([true, 'nobody could get to it there']);
    stand(around[1], piece('e', 'cargo-rack', 0, -2.2));
    expect([goes(next(0)), goes(next(-0.2)), goes(next(-0.3))]).toEqual([true, true, 'nobody could get to it there']);
    // Nor does one come there from a pallet jack, or the DEV menu.
    stand(...around);
    const player = { getPosition: () => new THREE.Vector3(-4, 0, -4), getSeatedSeatId: () => null };
    const spot = (within: number) => findSpawnSpot({ ...world, getPlayer: () => player } as unknown as World, next(0), [{ margin: 0, within }], { near: { x: 0, z: 0 } });
    expect([spot(0.6), spot(9)]).toEqual([null, expect.anything()]);
  });

  it('has nothing stand so near to the last free side of a rack that nobody gets there any more', () => {
    // A row from wall to wall, but for a gap at the left of the rack.
    const row = [-5, -3, 2, 4, 5].map((x) => piece(`row${x}`, 'cargo-rack', x, 0));
    stand(piece('rack', 'cargo-rack', 0, 0), ...row);
    const from = { x: -4, z: -4 };
    const [before, behind] = [{ x: 0, z: -1.05 }, { x: 0, z: 1.05 }];
    const says = (needs: Needed): unknown => {
      const said = validatePlacement(next(-1), { x: -1.4, z: -1 }, 0, { playerPositions: [from], floodFrom: from, requiredReachable: [needs] });
      return said.ok || said.reason;
    };
    // This shuts the gap, and a fox can walk past it, but not stand where it has to before the rack.
    expect([says({ ...before, or: [behind] }), says({ ...behind, or: [before] })]).toEqual(['would seal off part of the room', 'would seal off part of the room']);
    expect(says(before)).toBe('would block a stand-point');
    // With another gap there is a way behind it.
    deleteFurnitureItem('row2');
    follow();
    expect([says({ ...before, or: [behind] }), says({ ...behind, or: [before] })]).toEqual([true, true]);
  });

  it('has a rack from a pallet jack, or the DEV menu, stand there too', () => {
    stand(piece('rack', 'cargo-rack', 0, 0.5));
    const player = { getPosition: () => new THREE.Vector3(-4, 0, -4), getSeatedSeatId: () => null };
    const spot = findSpawnSpot({ ...world, getPlayer: () => player } as unknown as World, next(0), [{ margin: 0, within: 0.2 }], { near: { x: 0, z: -0.5 } });
    expect([spot!.x + 0, spot!.z]).toEqual([0, -0.5]);
  });
});

describe('what stands in a rack', () => {
  it('is not moved by itself', () => {
    edit.beginCarry('crate-a');
    expect([edit.carrying, last()]).toEqual([null, 'CAN\'T MOVE — it stands in a rack. Take it out in your arms, or with a pallet jack.']);
  });

  it('can be put away, and keeps its rack from that', () => {
    const remove = (id: string): string | undefined => {
      edit.selectedId = id;
      edit.removeSelected();
      return last();
    };
    expect([remove('rack'), readAllFurniture().has('rack')]).toEqual(['CAN\'T REMOVE — there are crates in this rack. Take them out first.', true]);
    expect(remove('crate-a')).toBe('The empty crate is gone.');
    expect([remove('rack'), readAllFurniture().has('crate-a')]).toEqual(['CAN\'T REMOVE — there are crates in this rack. Take them out first.', false]);
    remove('crate-b');
    // (Its log says who took them out, and goes with it.)
    const log = (): unknown[] => logsOf('rack').map(({ by, lines }) => [by.name, lines.map(({ did, crate: id, no }) => [did, id, no])]);
    expect(log()).toEqual([['Ann', [['took', 'crate-a', 0], ['took', 'crate-b', 3]]]]);
    expect(remove('rack')).toContain('Removed rack → room inventory');
    expect(log()).toEqual([]);
    expect([...readAllFurniture().keys()]).toEqual(['other', 'computer', 'crate-c']);
  });
});

it.each([['clone', 'vat-site'], ['quad', 'quad-vat-site']] as const)('🧬 has the place where robots build a %s vat moved like any piece, and leaves calling that off to its panel', (vat, kind) => {
  const [x, z, rot] = vat === 'quad' ? [1, -2, 0] as const : [3, -3, 1] as const;
  startVat('home', 'site', { x: -3, z: vat === 'quad' ? -3 : 3, rot: 0 }, vat === 'quad');
  follow();
  edit.selectedId = 'site';
  edit.removeSelected();
  expect([last(), readAllFurniture().has('site')]).toEqual(["CAN'T REMOVE — the robots build a vat here. Click it outside EDIT ROOM to call that off.", true]);
  edit.selectedId = null;
  edit.beginCarry('site');
  Object.assign(edit.carrying!, { candidatePos: { x, z }, candidateRot: rot });
  edit.commitCarry();
  expect([last(), readAllFurniture().get('site')]).toEqual(['Placed.', { kind, x, z, rot, movable: true }]);
});

it('has a mat of two players cleared away, and says what was on it', () => {
  const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];
  const { mat, a, b } = swapIds('home', ann.key, bo.key);
  const remove = (): [string | undefined, boolean] => {
    writeFurnitureItem(piece(mat, 'swap-mat', -3, 3));
    follow();
    edit.selectedId = mat;
    edit.removeSelected();
    return [last(), readAllFurniture().has(mat)];
  };
  expect(remove()).toEqual(['The empty mat is gone.', false]);
  writeCrate(a, { by: ann, at: 1, opens: [bo] });
  writeCrate(b, { by: bo, at: 1, opens: [ann] });
  noteCrateCount(a, 'p', { in: oreOf({ ice: 3 }), out: noOre() });
  expect(remove()).toEqual(['Rolled up your mat with Bo, with 3 ice on it. It comes out again from the PACK page of your phone, or theirs.', false]);
});
