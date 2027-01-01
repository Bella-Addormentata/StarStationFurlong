/**
 * 📐 Blueprints: what is on one (blueprints.ts), that one is drawn up of a room and built in another (blueprintsHere.ts), what it looks like (planPaint.ts), and what
 * TYPE and the PACK page say of it (crtPlan.ts, planPanel.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const me = vi.hoisted(() => {
  (globalThis as { window?: unknown }).window ??= { location: { search: '' }, addEventListener() {}, removeEventListener() {} };
  return { key: 'ann-key', name: 'Ann' };
});
vi.mock('./deviceFocus', () => ({ isDeviceFocusActive: () => false, deviceFocus: {} }));
vi.mock('./identity', () => ({ getPlayerId: () => me.name, getPlayerName: () => me.name, getDefaultRoomId: () => 'home' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => me.key, hasStoredIdentity: () => true }));

import { MAX_PLAN, MOST_PIECES, asBlueprint, boxAround, countOf, movedTo, piecesOn, sizeWords, turnedBox, type Blueprint } from './blueprints';
import { buildHere, drawUp, fitHere, initBlueprints, isToMake, keepPlan, planNow, type Fitted } from './blueprintsHere';
import { kindOfPrint, learnPrint, printIn } from './books';
import { MAX_CHALKBOARDS_PER_ROOM, isChalkboardKind } from './chalkDoc';
import { LEFT_OUT, NO_PLAN, planFacts } from './crtPlan';
import { setRoomStateArrivedCheck } from './croupier';
import { rebuildDevices } from './devices';
import { bindDoorLayoutDoc, readAllDoorLayout, writeDoorLayout } from './doorLayoutDoc';
import { rebuildDoors } from './doors';
import { bindFloorPlan, writeRoomDims } from './floorPlanDoc';
import { FURNITURE, FURNITURE_DEFS, itemAabb, rotXZ, snapInteriorWall, type FurnitureItem, type FurnitureKind, type RoomTheme } from './furniture';
import { bindFurnitureDoc, readAllFurniture, replaceAllFurniture } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { playerFitsAt, rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid, walkCanEndAt } from './pathfinding';
import { paintPlan, planScale } from './planPaint';
import { buildRefusal, builtWords, fitLines, planAsks } from './planPanel';
import { ROOM_TEMPLATES, reconcileConcurrentAdds, setRoomThemeWriter, templateItemsFor } from './roomTemplates';
import { SEATS, rebuildSeats } from './seats';
import { SHEET } from './sheetKit';
import { placementGate } from './spawnSpot';
import type { World } from './world';

const stored = new Map<string, string>();
let [edits, theme, name]: [boolean, RoomTheme, string] = [true, 'interior', 'The bar'];
let fox = { x: 0, z: 5 };
const world = { getPlayer: () => ({ getSeatedSeatId: () => null, getPosition: () => fox, getFacing: () => 0 }), getRemotePlayerPositions: () => [] } as unknown as World;
let built = 0;

let here: Y.Doc;
/** As the room is drawn. */
function follow(): void {
  FURNITURE.splice(0, FURNITURE.length, ...[...readAllFurniture()].map(([id, { kind, x, z, rot, movable, mountParent }]): FurnitureItem => ({ id, kind, pos: { x, z }, rot, movable, ...(mountParent !== undefined && { mountParent }) })));
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
  rebuildDoors(readAllDoorLayout());
  rebuildDevices();
}
const piece = (kind: FurnitureKind, x = 0, z = 0, rot: FurnitureItem['rot'] = 0): FurnitureItem => ({ id: `${kind}-${x}-${z}`, kind, pos: { x, z }, rot, movable: true });
const COMPUTER: FurnitureItem = { id: 'wall-computer', kind: 'wall-computer', pos: { x: 1.8, z: 5.97 }, rot: 2, movable: true };
/** Another room, with a door in its west wall, its computer and these. */
function room(items: readonly FurnitureItem[] = [], id = 'room', door = 0): void {
  const doc = here = new Y.Doc();
  bindFloorPlan(doc);
  bindDoorLayoutDoc(doc);
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, id);
  writeDoorLayout({ id: 'door', wall: 'x-', lateral: door, size: 'large' });
  replaceAllFurniture([COMPUTER, ...items]);
  [theme, built, fox] = ['interior', 0, { x: 0, z: 5 }];
  follow();
}
const kinds = (): string[] => FURNITURE.map(({ kind }) => kind).filter((kind) => kind !== 'wall-computer').sort();
const plan = (): Blueprint => {
  const is = drawUp();
  if (typeof is === 'string') throw new Error(is);
  return is;
};

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) });
  setRoomStateArrivedCheck(() => true);
  setRoomThemeWriter((is) => { theme = is; });
  [edits, name] = [true, 'The bar'];
  initBlueprints({ edits: () => edits, name: () => name, theme: () => theme, gate: (anew) => placementGate(world, anew), built: () => { built += 1; } });
  room();
});

/** A small one, for what it says of itself isn't asked. */
const some: Blueprint = { what: 'plan', title: 'Some', half: [6, 6], theme: 'interior', rows: [{ kind: 'armchair-left', at: [[0, 0, 0]] }], by: { key: 'ben-key', name: 'Ben' } };
const kindsOn = ({ rows }: Blueprint): string[] => rows.map(({ kind, at }) => `${kind} ${at.length}`).sort();
const fitted = (from: Blueprint): Fitted => {
  const is = buildHere(from);
  if (typeof is === 'string') throw new Error(is);
  follow();
  return is;
};
/** Where all of it stands, but for the room's own computer. */
const layout = (): string[] => FURNITURE.filter(({ kind }) => kind !== 'wall-computer').map(({ kind, pos, rot }) => `${kind} ${pos.x} ${pos.z} ${rot}`).sort();

describe('the record of one', () => {
  const ann = { key: me.key, name: 'Ann' };
  const bar: Blueprint = { what: 'plan', title: 'The bar', half: [6, 6], theme: 'casino', rows: [{ kind: 'sofa', box: { x0: -1, z0: -0.5, x1: 1, z1: 0.5 }, at: [[1, 2.25, 1], [-3, 0, 0]] }, { kind: 'rug', at: [[0, 0, 0]] }], by: ann };
  it('comes back as it was, and is a sheet of its own kind in a pack', () => {
    expect(asBlueprint(JSON.parse(JSON.stringify(bar)))).toEqual(bar);
    expect([countOf(bar), sizeWords(bar.half), piecesOn(bar).length]).toEqual([3, '12 x 12 m', 3]);
    const kind = kindOfPrint(bar);
    learnPrint(kind, bar);
    expect([kind.startsWith('page'), printIn(kind)]).toEqual([true, bar]);
    expect(kindOfPrint({ ...bar, rows: [bar.rows[1]] })).not.toBe(kind);
  });
  it('and nonsense is none', () => {
    const wrong: Array<Partial<Record<keyof Blueprint, unknown>>> = [
      { what: 'sign' }, { title: '' }, { title: 7 }, { half: [6] }, { half: [6, 1000] }, { half: [6, Number.NaN] }, { half: [6.001, 6] }, { theme: 'toString' }, { theme: undefined }, { rows: [] }, { rows: {} }, { by: null },
      { rows: [{ kind: 'sofa', at: [] }] }, { rows: [{ kind: 'Sofa!', at: [[0, 0, 0]] }] }, { rows: [{ kind: 'sofa', at: [[0, 0, 4]] }] }, { rows: [{ kind: 'sofa', at: [[0, 0]] }] }, { rows: [{ kind: 'sofa', at: [[0, '0', 0]] }] },
      { rows: [{ kind: 'sofa', box: null, at: [[0, 0, 0]] }] }, { rows: [{ kind: 'sofa', box: { x0: 1, z0: 0, x1: -1, z1: 1 }, at: [[0, 0, 0]] }] }, { rows: [bar.rows[1], bar.rows[1]] },
      { rows: [{ kind: 'sofa', at: Array.from({ length: MOST_PIECES }, () => [0, 0, 0]) }, bar.rows[1]] }, { rows: [null] },
    ];
    for (const some of wrong) expect([some, asBlueprint({ ...bar, ...some })]).toEqual([some, null]);
    for (const none of [null, undefined, 7, 'plan', []]) expect(asBlueprint(none)).toBeNull();
    // What another game wrote beside it isn't taken along, and no title is longer than its line.
    expect(asBlueprint({ ...bar, more: 1, title: 'x'.repeat(99) })).toEqual({ ...bar, title: 'x'.repeat(MAX_PLAN) });
  });
  it('turns a piece as the room does', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      const box = { x0: -1, z0: -0.5, x1: 2, z1: 0.25 };
      const corners = [[-1, -0.5], [2, 0.25]].map(([x, z]) => rotXZ(x, z, rot));
      const is = turnedBox(box, rot);
      for (const at of corners) expect([is.x0, is.x1].some((x) => Math.abs(x - at.x) < 1e-9) && [is.z0, is.z1].some((z) => Math.abs(z - at.z) < 1e-9)).toBe(true);
      const sofa = { ...piece('casino-booth', 1, 2, rot) };
      room([sofa]);
      const on = piecesOn(plan())[0];
      const real = itemAabb(sofa)!;
      expect(boxAround(on)).toEqual({ x0: real.x0, z0: real.z0, x1: real.x1, z1: real.z1 });
    }
  });
  it('keeps to its wall in a room of another size', () => {
    const at = (x: number, z: number, to: readonly [number, number]) => { const is = movedTo({ x, z }, [6, 6], to); return [is.x, is.z]; };
    expect([at(5, 0, [9, 6]), at(-5, 5.5, [9, 9]), at(1, -2, [9, 9]), at(-5, 0, [3, 6]), at(5, -5, [6, 6])]).toEqual([[8, 0], [-8, 8.5], [1, -2], [-2, 0], [5, -5]]);
  });
});

describe('drawing up a room', () => {
  it('has its furniture, and nothing that is somebody’s own or the room’s', () => {
    room([piece('casino-booth', 2, 2), piece('casino-booth', -2, 2, 2), piece('armchair-left', 0, 0), piece('cargo-crate', 4, 4), piece('poster', 0, -5.9), piece('guest-book', 3, 5.9, 2), piece('knit-rug', 1, 1), piece('gas-can', -4, 4), piece('gift-sack', -3, 4), piece('paper-plane', -3, -4)]);
    expect([kindsOn(plan()), plan().title, plan().half, plan().by.key]).toEqual([['armchair-left 1', 'casino-booth 2'], 'The bar', [6, 6], me.key]);
    keepPlan({ title: 'Ann’s own' });
    expect(plan().title).toBe('Ann’s own');
    expect(planNow()).toEqual(plan());
    // (That name is for this room alone.)
    const here = plan();
    room([piece('armchair-left')], 'another');
    expect([plan().title, here.title]).toEqual(['The bar', 'Ann’s own']);
    keepPlan({ title: '' });
    // It is drawn anew as soon as something moves.
    FURNITURE.find(({ kind }) => kind === 'armchair-left')!.pos.x = 1;
    expect(piecesOn(plan()).some(({ kind, x }) => kind === 'armchair-left' && x === 1)).toBe(true);
  });
  it('is for who may edit it, once it is all there, if there is anything and not too much', () => {
    room([piece('armchair-left')]);
    edits = false;
    expect([drawUp(), planNow(), buildHere({ ...some })]).toEqual(['not yours', null, 'not yours']);
    edits = true;
    setRoomStateArrivedCheck(() => false);
    expect([drawUp(), buildHere({ ...some })]).toEqual(['coming', 'coming']);
    setRoomStateArrivedCheck(() => true);
    room();
    expect(drawUp()).toBe('empty');
    room(Array.from({ length: MOST_PIECES + 1 }, (_, i) => piece('cherry-tree', (i % 20) / 4, Math.floor(i / 20) / 4)));
    expect(drawUp()).toBe('many');
  });
  it('says in TYPE what it has', () => {
    room([piece('storage-trunk', 2, 2), piece('armchair-left')]);
    expect(planFacts(plan())).toEqual(['12 X 12 M, 2 PIECES', '1 OF THEM IS MADE AT A WORKBENCH. WHOEVER BUILDS THE ROOM SEES WHERE IT STANDS, AND MAKES IT.']);
    for (const words of [...Object.values(NO_PLAN), LEFT_OUT]) expect(words).toBe(words.toUpperCase());
  });
});

describe('building from one', () => {
  it('makes the same room of each of the game’s own', () => {
    for (const template of ROOM_TEMPLATES) {
      const items = templateItemsFor(template);
      if (items.every(({ kind }) => kind === 'wall-computer')) continue;
      room(items.filter(({ kind }) => kind !== 'wall-computer'));
      // (The fox stands where nothing will be, not even water.)
      const takes = FURNITURE.flatMap((item) => itemAabb(item) ?? FURNITURE_DEFS[item.kind].obstacleBoxes?.(item, FURNITURE) ?? []);
      const free = [[0, 5], [3, -3.5], [-2.5, 3], [0, 0], [5, 5], [-5, 5], [5, 2.5], [2, 2]].find(([x, z]) => !takes.some((box) => x > box.x0 - 0.5 && x < box.x1 + 0.5 && z > box.z0 - 0.5 && z < box.z1 + 0.5))!;
      const from = plan();
      const was = piecesOn(from).map(({ kind, x, z, rot }) => `${kind} ${x} ${z} ${rot}`);
      room([], 'other', -3);
      fox = { x: free[0], z: free[1] };
      const is = fitted(from);
      const toMake = [...is.toMake].reduce((sum, [, many]) => sum + many, 0);
      expect([template.id, is.items.length + toMake + is.noRoom, is.unknown, is.there]).toEqual([template.id, countOf(from), 0, 0]);
      // Nothing is missing but what would stand before the door of this room.
      const missing = was.filter((one) => !layout().includes(one) && !isToMake(one.split(' ')[0]));
      expect([template.id, missing.length, missing.filter((one) => { const [, x, z] = one.split(' ').map(Number); return x > -2.9 || Math.abs(z + 3) > 1.9; })]).toEqual([template.id, is.noRoom, []]);
      const now = layout();
      expect([template.id, now.filter((one) => !was.includes(one))]).toEqual([template.id, []]);
      expect(now.length).toBe(is.items.length);
      expect(built).toBe(is.items.length > 0 ? 1 : 0);
    }
  }, 20_000);
  it('adds only what is missing, and takes nothing away', () => {
    room([piece('casino-booth', 2, 2), piece('armchair-left', -2, 2), piece('cherry-tree', 4, -4)]);
    const from = plan();
    room([piece('casino-booth', 2, 2), piece('game-table', -2, 2)]);
    const first = fitHere(from);
    expect([first.items.map(({ kind }) => kind), first.there, first.noRoom]).toEqual([['cherry-tree'], 1, 1]);
    expect(layout().length).toBe(2);
    fitted(from);
    expect(layout()).toEqual(['casino-booth 2 2 0', 'cherry-tree 4 -4 0', 'game-table -2 2 0']);
    const again = fitted(from);
    expect([again.items, again.there, again.noRoom, built]).toEqual([[], 2, 1, 1]);
    // The table is gone, and so there is room for the chair.
    replaceAllFurniture([...readAllFurniture()].filter(([, { kind }]) => kind !== 'game-table').map(([id, { kind, x, z, rot, movable }]) => ({ id, kind, pos: { x, z }, rot, movable })));
    follow();
    fitted(from);
    expect(layout()).toEqual(['armchair-left -2 2 0', 'casino-booth 2 2 0', 'cherry-tree 4 -4 0']);
  });
  it('lets what stood in one another do so here, also if one of them stands already', () => {
    room([piece('casino-booth', 2, 2), piece('armchair-left', 2.5, 2)]);
    const [from, was] = [plan(), layout()];
    room([piece('casino-booth', 2, 2)]);
    fitted(from);
    expect(layout()).toEqual(was);
  });
  it('is never in the way of a door, a panel on a wall, or somebody who stands there', () => {
    const from: Blueprint = { ...some, rows: [{ kind: 'armchair-left', at: [[0, 5, 0], [-5.4, 0, 0]] }, { kind: 'cherry-tree', at: [[-5.5, 0.5, 0], [1.8, 5.6, 0], [0, -5.5, 0]] }] };
    const is = fitted(from);
    expect([layout(), is.noRoom]).toEqual([['cherry-tree 0 -5.5 0'], 4]);
    fox = { x: 3, z: 0 };
    fitted(from);
    expect(layout()).toEqual(['armchair-left 0 5 0', 'cherry-tree 0 -5.5 0']);
  });
  it('has a river with its bridge, and nobody’s chair in that', () => {
    room([piece('beach-river', 0, 1.5), piece('plank-bridge', 0, 1.5), piece('armchair-left', 3, -4)], 'room', -4);
    const [from, was] = [plan(), layout()];
    for (const z of [-5, 5]) {
      room([], 'other', -4);
      fox = { x: 4.5, z };
      expect(fitted(from).noRoom).toBe(0);
      expect(layout()).toEqual(was);
    }
    // In a larger room it is a wider one: what stood beside it there has no place in it here.
    const near = { ...from, rows: [...from.rows.filter(({ kind }) => kind !== 'armchair-left'), { kind: 'armchair-left', box: { x0: -0.5, z0: -0.5, x1: 0.5, z1: 0.5 }, at: [-4, -2, 0, 2, 4].flatMap((x) => [0, 1, 2, 3].map((z) => [x, z, 0] as const)) }] };
    room([], 'wide', -12);
    writeRoomDims(5, 5);
    fox = { x: 0, z: -12 };
    follow();
    const is = fitted(near);
    const river = FURNITURE.find(({ kind }) => kind === 'beach-river')!;
    const water = FURNITURE_DEFS['beach-river'].obstacleBoxes!(river, FURNITURE);
    expect([is.noRoom > 0, water.length > 0]).toEqual([true, true]);
    for (const item of FURNITURE.filter(({ kind }) => kind === 'armchair-left')) {
      const box = itemAabb(item)!;
      expect(water.some((one) => box.x0 < one.x1 && box.x1 > one.x0 && box.z0 < one.z1 && box.z1 > one.z0)).toBe(false);
    }
  });
  it('is never before a door, and in another room one gets to each seat of it', () => {
    const table = { kind: 'game-table', box: { x0: -1, z0: -0.5, x1: 1, z1: 0.5 }, at: [[-4.5, 0.5, 1]] as const };
    expect([fitted({ ...some, rows: [table] }).noRoom, layout()]).toEqual([1, []]);
    // All around a bench, in a smaller room: what would shut it in is left out.
    const around = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((z) => [x * 1.1, z * 1.1, 0] as const)).filter(([x, z]) => x !== 0 || z !== 0);
    const shut: Blueprint = { ...some, half: [9, 9], rows: [{ kind: 'casino-booth', box: { x0: -1, z0: -0.5, x1: 1, z1: 0.5 }, at: [[0, 0, 0]] }, { kind: 'armchair-left', box: { x0: -0.45, z0: -0.45, x1: 0.45, z1: 0.45 }, at: around.map(([x, z]) => [Math.round(x * 180) / 100, Math.round(z * 120) / 100, 0] as const) }] };
    room();
    const is = fitted(shut);
    expect([kinds().includes('casino-booth'), is.noRoom > 0]).toEqual([true, true]);
    const booth = SEATS.filter(({ id }) => id.includes('casino-booth'));
    expect(booth.length).toBeGreaterThan(0);
    for (const { front } of booth) expect(walkCanEndAt(front.x, front.z) && playerFitsAt(front.x, front.z)).toBe(true);
  });
  it('says what is to make at a workbench, and never makes it', () => {
    room([piece('storage-trunk', 2, 2), piece('storage-trunk', -2, 2), piece('bookshelf', 4, -4), piece('armchair-left')]);
    const from = plan();
    room([piece('storage-trunk', 4, 4)]);
    const is = fitted(from);
    expect([kinds(), [...is.toMake], is.there]).toEqual([['armchair-left', 'storage-trunk'], [['storage-trunk', 1], ['bookshelf', 1]], 1]);
    expect(isToMake('storage-trunk') && !isToMake('armchair-left') && !isToMake('toString')).toBe(true);
  });
  it('goes by what this game knows of a kind, whatever the sheet says that it takes up', () => {
    // Apart in a room of 30 m, and in one another here: no box of theirs makes that right.
    const box = { x0: -40, z0: -40, x1: 40, z1: 40 };
    const is = fitted({ ...some, half: [15, 15], rows: [{ kind: 'game-table', box, at: [[13, 0, 0]] }, { kind: 'casino-booth', box, at: [[4, 0, 0]] }] });
    expect([is.items.length, is.noRoom]).toEqual([1, 1]);
  });
  it('puts nothing where nobody gets to', () => {
    // A corner of this room is shut off by what stands there.
    const wall = [[2.5, -5.5], [2.5, -4.5], [2.5, -3.5], [2.5, -2.5], [3.5, -2.5], [4.5, -2.5], [5.5, -2.5]].map(([x, z]) => piece('lamp-table', x, z));
    const from: Blueprint = { ...some, half: [9, 9], rows: [{ kind: 'casino-booth', at: [[7.5, -7.5, 0]] }, { kind: 'cherry-tree', at: [[7, -7, 0]] }] };
    room(wall);
    expect([fitted(from).noRoom, kinds().filter((kind) => kind !== 'lamp-table')]).toEqual([1, ['cherry-tree']]);
    room(wall.slice(1));
    expect([fitted(from).noRoom, kinds().filter((kind) => kind !== 'lamp-table')]).toEqual([0, ['casino-booth', 'cherry-tree']]);
  });
  it('once, where two press it at the same moment, if it is a single piece, too', () => {
    const tree = { kind: 'cherry-tree', at: [[4, 4, 0]] as const };
    for (const rows of [[...some.rows], [...some.rows, tree]]) {
      room();
      const [mine, theirs] = [new Y.Doc(), new Y.Doc()];
      for (const doc of [mine, theirs]) Y.applyUpdate(doc, Y.encodeStateAsUpdate(here));
      const press = (doc: Y.Doc, what: Blueprint['rows']): void => {
        for (const bind of [bindFloorPlan, bindDoorLayoutDoc, bindFurnitureDoc]) bind(doc);
        follow();
        expect(buildHere({ ...some, rows: what })).toMatchObject({ noRoom: 0 });
      };
      press(mine, some.rows);
      press(theirs, rows);
      Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs));
      Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
      const left = [mine, theirs].map((doc) => {
        bindFurnitureDoc(doc);
        expect(reconcileConcurrentAdds()).toHaveLength(1);
        expect(reconcileConcurrentAdds()).toEqual([]);
        follow();
        return layout();
      });
      expect(left[0]).toEqual(left[1]);
      expect(left[0]).toEqual(['armchair-left 0 0 0', ...(rows.length > 1 ? ['cherry-tree 4 4 0'] : [])]);
    }
  });
  it('hangs no more boards than a room may have', () => {
    const at = [[-3, -6], [3, -6], [6, -3], [6, 3]].map(([x, z]) => snapInteriorWall('chalkboard', x, z)!).map((wall) => [Math.round(wall.x * 100) / 100, Math.round(wall.z * 100) / 100, wall.rot] as const);
    const is = fitted({ ...some, rows: [{ kind: 'chalkboard', box: { x0: -6, z0: -6, x1: 6, z1: 6 }, at }] });
    expect([is.items.length, is.noRoom, FURNITURE.filter(({ kind }) => isChalkboardKind(kind)).length]).toEqual([MAX_CHALKBOARDS_PER_ROOM, 2, MAX_CHALKBOARDS_PER_ROOM]);
  });
  it('leaves out what may not be on one, and what this game doesn’t know', () => {
    const at = [[1, 1, 0]] as const;
    const is = fitted({ ...some, rows: [{ kind: 'cargo-crate', at }, { kind: 'pallet-jack', at }, { kind: 'wall-computer', at }, { kind: 'clone-vat', at }, { kind: 'oven-of-2028', at }, { kind: 'constructor', at }] });
    expect([layout(), is.noRoom, is.unknown, built]).toEqual([[], 4, 2, 0]);
  });
  it('gives a bare room the look of the one on it, and leaves that of any other', () => {
    fitted({ ...some, theme: 'casino' });
    expect(theme).toBe('casino');
    // (🧶 With a rug in it, it isn't bare, though that is on no blueprint.)
    for (const kind of ['cherry-tree', 'knit-rug'] as const) {
      room([piece(kind, 4, 4)]);
      fitted({ ...some, theme: 'casino' });
      expect([kind, theme, kinds().includes('armchair-left')]).toEqual([kind, 'interior', true]);
    }
  });
  it('fits into a larger and a smaller room, by the walls that it stood by', () => {
    room([piece('armchair-left', 5, 0), piece('armchair-left', -4.5, -5, 2), piece('game-table', 0, 0), piece('armchair-right', 0, 5)]);
    const from = plan();
    room();
    writeRoomDims(3, 3);
    fox = { x: -7, z: 5 };
    follow();
    fitted(from);
    expect(layout()).toEqual(['armchair-left -7.5 -8 2', 'armchair-left 8 0 0', 'armchair-right 0 8 0', 'game-table 0 0 0']);
    room();
    writeRoomDims(1, 1);
    fox = { x: -2, z: 2 };
    follow();
    const small = fitted(from);
    expect(small.items.length).toBeGreaterThan(0);
    expect(small.items.length + small.noRoom).toBe(4);
    for (const item of FURNITURE) { const box = item.kind === 'wall-computer' ? null : itemAabb(item); if (box) expect(Math.max(-box.x0, -box.z0, box.x1, box.z1)).toBeLessThanOrEqual(3.35); }
  });
});

describe('what is said and shown of it', () => {
  const fit = (more: Partial<Fitted> = {}): Fitted => ({ items: [], there: 0, noRoom: 0, toMake: new Map(), unknown: 0, ...more });
  it('on the phone, before and after', () => {
    room([piece('casino-booth', 2, 2), piece('storage-trunk', -2, 2), piece('armchair-left')]);
    const from = plan();
    const lines = fitLines(from, fit({ items: [piece('armchair-left')], noRoom: 1, toMake: new Map([['storage-trunk', 1], ['bookshelf', 2]]) })).join('\n');
    expect(lines).toContain('1 of its 3 pieces can be built here.');
    expect(lines).toContain('1 has no room here');
    expect(lines).toMatch(/left for you to make: .*trunk.* and 2 × .*shelf/i);
    expect(fitLines(from, fit({ there: 3 }))).toEqual(['Nothing of it can be built here.', '3 stand here already.']);
    const html = planAsks('page' as never, { ...from, title: '<b>' }, fit({ items: [piece('armchair-left')] }), '');
    expect([html.includes('YES, BUILD IT'), html.includes('<b>')]).toEqual([true, false]);
    expect(planAsks('page' as never, from, null, buildRefusal('not yours'))).toContain('Only who may edit');
    expect(builtWords(from, fit({ items: [piece('armchair-left')] }))).toContain('1 piece of furniture stands here now, as in “The bar”.');
  });
  it('and on the sheet: each piece in its place, and nothing outside of it, however large the room', () => {
    room([piece('casino-booth', 2, 2), piece('storage-trunk', -2, 2), piece('cherry-tree')]);
    const bar = plan();
    for (const half of [[6, 6], [3, 30], [60, 2]] as const) for (const title of ['The bar', 'W'.repeat(MAX_PLAN)]) {
      const boxes: number[][] = [];
      paintPlan({ fillStyle: '', fillRect: (...box: number[]) => { boxes.push(box); } } as never, { ...bar, half, title });
      expect(boxes.length).toBeGreaterThan(30);
      for (const [x, y, w, h] of boxes) expect(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= SHEET.w && y + h <= SHEET.h, `${half} ${title} ${[x, y, w, h]}`).toBe(true);
    }
    const { by, x, y } = planScale([6, 6]);
    const boxes: number[][] = [];
    paintPlan({ fillStyle: '', fillRect: (...box: number[]) => { boxes.push(box); } } as never, bar);
    // The booth of 2 x 1 m around (2, 2): its upper edge.
    // What stands in the box around something larger isn't painted over, whichever came first.
    const small = bar.rows.filter(({ kind }) => kind === 'casino-booth');
    const last = (rows: Blueprint['rows']): number[] => { const all: number[][] = []; paintPlan({ fillStyle: '', fillRect: (...box: number[]) => { all.push(box); } } as never, { ...bar, rows }); return all.at(-12)!; };
    const sea = { kind: 'beach-sea', box: { x0: -5, z0: -5, x1: 5, z1: 5 }, at: [[0, 0, 0]] as const };
    expect(last([...small, sea])).toEqual(last([sea, ...small]));
    expect(boxes.some(([left, top, wide]) => Math.abs(left - (x + 7 * by)) <= 1 && Math.abs(top - (y + 7.5 * by)) <= 1 && Math.abs(wide - 2 * by) <= 1.5)).toBe(true);
  });
});
