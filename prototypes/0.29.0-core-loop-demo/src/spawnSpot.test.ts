// spawnSpot.ts tests: the free floor nearest to a spot that somebody has in mind, with room
// around what nobody bumps into.

import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

// (The drop gate comes with all of edit mode, which wants a page as it is loaded.)
vi.hoisted(() => {
  (globalThis as { window?: unknown }).window ??= { location: { search: '' }, addEventListener() {}, removeEventListener() {} };
});
vi.mock('./deviceFocus', () => ({ isDeviceFocusActive: () => false, deviceFocus: {} }));

import { DOOR_OPENING_WIDTH } from './doorLayout';
import { bindDoorLayoutDoc } from './doorLayoutDoc';
import { currentDoorOpenings, validatePlacement, validateWindowPlacement } from './editMode';
import { bindFloorPlan } from './floorPlanDoc';
import { FURNITURE, buildDeviceList } from './furniture';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { OBSTACLES, rebuildObstacles } from './obstacles';
import { fliesClear, solidAhead } from './planeBuild';
import { rebakeWalkableGrid } from './pathfinding';
import { rebuildSeats } from './seats';
import { findSpawnSpot, spotAhead, spotAtHand, spotFacingPlayer, spotForQuad, spotForRug, spotOnWall, type SpotWanted } from './spawnSpot';
import type { World } from './world';

const piece = (id: string, kind: FurnitureKind, x = 0, z = 0): FurnitureItem => ({ id, kind, pos: { x, z }, rot: 0, movable: true });
const me = { x: 0, z: 0 };
let others: Array<{ x: number; z: number }> = [];
let facing = 0;
/** (It is drawn in one of eight directions, whichever way it came.) */
let turned = 0;
/** What the room shows, where that matters. */
const drawn = new Map<string, THREE.Object3D>();
const world = {
  getPlayer: () => ({ getSeatedSeatId: () => null, getPosition: () => me, getFacing: () => facing + turned, getDrawnFacing: () => facing }),
  getRemotePlayerPositions: () => others,
  furnitureGroups: drawn,
} as unknown as World;
const FLUSH = [{ margin: 0, within: 3 }];
const spot = (kind: FurnitureKind, wanted?: SpotWanted, passes = FLUSH) => findSpawnSpot(world, piece('new', kind), passes, wanted);

beforeEach(() => {
  bindFloorPlan(new Y.Doc()); // 12 × 12 m
  bindDoorLayoutDoc(new Y.Doc());
  furnish();
  others = [];
});
function furnish(...items: FurnitureItem[]): void {
  FURNITURE.splice(0, FURNITURE.length, ...items);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
}

describe('a spot near another than the player', () => {
  // (The middle of a tile, where a piece of one by one stands.)
  const near = { x: 2.5, z: 1.5 };

  it('is that one if it is free, and else the next, but no further than it may be', () => {
    expect(spot('lamp-table', { near })).toEqual(near);
    furnish(piece('chair', 'armchair-left', 2.5, 1.5));
    const next = spot('lamp-table', { near })!;
    expect(Math.max(Math.abs(next.x - near.x), Math.abs(next.z - near.z))).toBeGreaterThanOrEqual(1);
    expect(Math.hypot(next.x - near.x, next.z - near.z)).toBeLessThan(2);
    expect(spot('lamp-table', { near }, [{ margin: 0, within: 0.9 }])).toBeNull();
  });

  it('is as far off as it has to be, either way', () => {
    const wide = [{ margin: 0, within: 9 }];
    // Sofas side by side take up all of that half of the room.
    furnish(...[0, 1, 2, 3, 4, 5].flatMap((x) => [-4.5, -1.5, 1.5, 4.5].map((z) => ({ ...piece(`s${x}${z}`, 'sofa-back', x + 0.5, z), rot: 1 as const }))));
    expect(spot('lamp-table', { near }, wide)).toMatchObject({ x: -0.5, z: 1.5 });
    furnish(...[0, 1, 2, 3, 4, 5].flatMap((z) => [-4.5, -1.5, 1.5, 4.5].map((x) => piece(`s${x}${z}`, 'sofa-back', x, z + 0.5))));
    expect(spot('lamp-table', { near }, wide)).toMatchObject({ x: 2.5, z: -0.5 });
  });

  it('is never where a player stands', () => {
    for (const kind of ['lamp-table', 'rose-bouquet'] as const) {
      others = [near];
      const at = spot(kind, { near, pad: 0.35 })!;
      expect(Math.max(Math.abs(at.x - near.x), Math.abs(at.z - near.z))).toBeGreaterThan(0.7);
      const mine = spot(kind, { near: me, pad: 0.35 })!;
      expect(Math.max(Math.abs(mine.x), Math.abs(mine.z))).toBeGreaterThan(0.7);
    }
  });

  it('is only where whoever asks agrees', () => {
    expect(spot('lamp-table', { near, ok: ({ x }) => x < 2 })).toEqual({ x: 1.5, z: 1.5 });
    expect(spot('lamp-table', { near, ok: () => false })).toBeNull();
  });
});

it('has room around it for what nobody bumps into, if that is asked for', () => {
  const near = { x: 3, z: 2 };
  furnish(piece('sofa', 'sofa-back', 3, 2));
  // Flowers would stand in the sofa.
  expect(spot('rose-bouquet', { near })).toEqual(near);
  expect(Math.abs(spot('rose-bouquet', { near, pad: 0.35 })!.z - near.z)).toBeGreaterThan(0.7);
  // A robot's dock has it by itself.
  expect(Math.abs(spot('charging-dock', { near })!.z - near.z)).toBeGreaterThan(0.7);
});

it('is not where flowers stand, or a ball lies, for anything', () => {
  const near = { x: 2.5, z: 1.5 };
  const off = (at: { x: number; z: number } | null) => Math.max(Math.abs(at!.x - near.x), Math.abs(at!.z - near.z));
  for (const small of ['rose-bouquet', 'beach-ball', 'casino-orb-lamp', 'gift-sack', 'paper-plane', 'swap-mat'] as const) {
    furnish(piece('small', small, 2.5, 1.5));
    expect(off(spot('rose-bouquet', { near, pad: 0.35 }))).toBeGreaterThanOrEqual(0.7);
    expect(off(spot('lamp-table', { near }))).toBeGreaterThanOrEqual(0.85);
    expect(off(spot('charging-dock', { near }))).toBeGreaterThanOrEqual(0.97);
  }
  // Nor on a robot's dock, or a lamp that foxes bump into beside itself.
  furnish(piece('dock', 'charging-dock', 2.5, 1.5));
  expect(off(spot('rose-bouquet', { near, pad: 0.35 }))).toBeGreaterThanOrEqual(0.97);
  furnish({ ...piece('lamp', 'lamp-table', 2.5, 1.5), footprintOverride: { x0: 2, x1: 3, z0: 2, z1: 3 } });
  for (const kind of ['rose-bouquet', 'lamp-table'] as const) expect(off(spot(kind, { near, pad: 0.35 }))).toBeGreaterThanOrEqual(0.85);
  // A rug is there to stand on, and what hangs on the ceiling is in nobody's way.
  furnish(piece('rug', 'rug-back', 2.5, 1.5), piece('light', 'chandelier', 2.5, 1.5));
  for (const kind of ['rose-bouquet', 'lamp-table'] as const) expect(spot(kind, { near, pad: 0.35 })).toEqual(near);
});

it('🧶 a rug lies beside the others, and on top of one only where there is no more room', () => {
  const rug = piece('new', 'knit-rug');
  const rugs: FurnitureItem[] = [];
  const apart = (at: { x: number; z: number }, to: FurnitureItem): number => Math.max(Math.abs(at.x - to.pos.x), Math.abs(at.z - to.pos.z));
  for (let i = 0; i < 6; i++) {
    const at = spotForRug(world, rug)!;
    // (All of it is to be seen.)
    for (const other of rugs) expect(apart(at, other)).toBeGreaterThanOrEqual(2);
    rugs.push(piece(`rug-${i}`, 'knit-rug', at.x, at.z));
    furnish(...rugs);
  }
  // A floor that is full of them: never just where another one lies.
  furnish(...[-4, -2, 0, 2, 4].flatMap((x) => [-4, -2, 0, 2, 4].map((z) => piece(`rug${x}${z}`, 'knit-rug', x, z))));
  const at = spotForRug(world, rug)!;
  for (const other of FURNITURE) expect(apart(at, other)).toBeGreaterThan(0.4);
});

it('🖼️ for a poster is on a wall that the player sees, the next one beside it, and on another once that is full', () => {
  const all: FurnitureItem[] = [];
  const hang = (look?: { x: number; z: number }): string => {
    const { x, z, rot } = spotOnWall(world, piece('new', 'poster'), look)!;
    all.push({ ...piece(`poster-${all.length}`, 'poster', x, z), rot: rot! });
    furnish(...all);
    return Math.abs(x) > Math.abs(z) ? (x > 0 ? 'east' : 'west') : z > 0 ? 'south' : 'north';
  };
  // (They look down on the room from the south-east, say: at its walls in the north and west.)
  const seen = Array.from({ length: 12 }, () => hang({ x: -1, z: -1 }));
  expect([...new Set(seen)].sort()).toEqual(['north', 'west']);
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)).toBeGreaterThan(0.87);
  expect(new Set(Array.from({ length: 10 }, () => hang({ x: 1, z: 1 })))).toEqual(new Set(['south', 'east']));
  while (all.length < 80 && spotOnWall(world, piece('new', 'poster'), { x: -1, z: -1 })) hang({ x: -1, z: -1 });
  expect([all.length < 80, spotOnWall(world, piece('new', 'poster'))]).toEqual([true, null]);
});

it('🎉 a banner goes over the posters, screens and shelves at a wall, beside other banners and not over a door', () => {
  const west = (id: string, kind: FurnitureKind, z: number): FurnitureItem => ({ ...piece(id, kind, -5.97, z), rot: 1 });
  const lined = [...Array.from({ length: 11 }, (_, i) => west(`p${i}`, 'poster', i - 5)), ...[-4, -1, 2, 5].map((z) => piece(`table${z}`, 'lamp-table', -5.5, z + 0.5))];
  furnish(...lined);
  const look = { x: -1, z: 0 };
  expect(spotOnWall(world, piece('new', 'poster'), look)?.rot).not.toBe(1);
  const hung: FurnitureItem[] = [];
  for (;;) {
    const at = spotOnWall(world, piece('new', 'banner'), look);
    if (at?.rot !== 1) break;
    hung.push(west(`poster-wide_${hung.length}`, 'banner', at.z));
    furnish(...lined, ...hung);
  }
  expect(hung.length).toBeGreaterThan(0);
  for (const [i, a] of hung.entries()) for (const b of hung.slice(i + 1)) expect(Math.abs(a.pos.z - b.pos.z)).toBeGreaterThanOrEqual(3);
  const doors = currentDoorOpenings().filter(({ wall }) => wall === 'x-');
  for (const { lateral } of doors) for (const { pos } of hung) expect(Math.abs(pos.z - lateral)).toBeGreaterThan(1.5 + DOOR_OPENING_WIDTH / 2);
  // What is put there later doesn't mind it: a shelf on the floor, or a window that ends under it.
  furnish(west('poster-wide_0', 'banner', hung[0].pos.z));
  const ctx = { playerPositions: [], floodFrom: me, requiredReachable: [] };
  const shelf = { ...piece('shelf', 'bookshelf'), rot: 1 as const };
  const verdict = (kind: FurnitureKind) => {
    furnish(west('hangs', kind, hung[0].pos.z));
    return validatePlacement(shelf, { x: -5.5, z: hung[0].pos.z }, 1, ctx);
  };
  const [under, before] = [verdict('banner'), verdict('wall-computer')];
  expect([under, before]).toEqual([{ ok: true }, { ok: false, reason: 'in front of hangs on the wall' }]);
  // It goes over what reaches far into the room, too, and is looked at from where there is floor to stand on.
  const over = (...on: FurnitureItem[]) => {
    furnish(...on);
    return validatePlacement(piece('new', 'banner'), hung[0].pos, 1, ctx);
  };
  const open = { x: -4.47, z: hung[0].pos.z };
  const table = piece('table', 'lamp-table', open.x, open.z);
  expect(over(table)).toEqual({ ok: true });
  const [{ front }] = buildDeviceList([table, west('hangs', 'banner', open.z)], (x, z) => Math.hypot(x - table.pos.x, z - table.pos.z) > 0.6).filter(({ id }) => id === 'hangs');
  expect([Math.hypot(front.x - table.pos.x, front.z - table.pos.z) > 0.6, Math.abs(front.z - open.z) <= 1, front.x < 0]).toEqual([true, true, true]);
  expect(over(...[-1, 0, 1].flatMap((z) => Array.from({ length: 6 }, (_, i) => piece(`full${z}${i}`, 'lamp-table', -4.47 + i / 2, open.z + z))))).toMatchObject({ ok: false });
  const pane = (kind: FurnitureKind, middle: number) => {
    furnish(west('hangs', kind, hung[0].pos.z));
    return validateWindowPlacement('wall-neg', hung[0].pos.z, middle, 1, 1).ok;
  };
  expect([pane('banner', 2), pane('banner', 3), pane('poster', 2)]).toEqual([true, false, false]);
});

it('is not in the sea, nor in a pool or a river, for what nobody bumps into', () => {
  for (const water of ['beach-sea', 'beach-river', 'infinity-pool'] as const) {
    furnish(piece('water', water));
    expect(OBSTACLES.length).toBeGreaterThan(0);
    for (const { x0, x1, z0, z1 } of OBSTACLES.slice(0, 4)) {
      const near = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
      const at = spot('rose-bouquet', { near, pad: 0.35 }, [{ margin: 0, within: 12 }]);
      expect(at === null || OBSTACLES.every((b) => at.x + 0.35 <= b.x0 || at.x - 0.35 >= b.x1 || at.z + 0.35 <= b.z0 || at.z - 0.35 >= b.z1), `${water} ${JSON.stringify([near, at])}`).toBe(true);
    }
  }
});

describe('something that one player gives another', () => {
  const sack = piece('new', 'gift-sack');
  /** How far off it is, and how far from the way that the player means. */
  const lies = (to?: { x: number; z: number }) => {
    const at = spotAtHand(world, sack, to)!;
    const way = to ? Math.atan2(to.x, to.z) : facing;
    const turn = Math.atan2(at.x, at.z) - way;
    return { far: Math.hypot(at.x, at.z), aside: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) };
  };

  it('is put down right before them, whichever way they look, or towards who it is for', () => {
    for (const [way, to] of [[0], [Math.PI / 2], [2.5], [-2], [0, { x: 4, z: 0 }], [0, { x: -3, z: -3 }], [0, { x: 1, z: -5 }]] as const) {
      facing = way;
      const { far, aside } = lies(to);
      expect([far > 0.6, far < 1.5, aside < 0.5], `${way} ${JSON.stringify(to)} ${far} ${aside}`).toEqual([true, true, true]);
    }
  });

  it('is beside what stands there, where one gets to it, and no further off than a few steps if there is room', () => {
    facing = 0;
    furnish(piece('sofa', 'sofa-back', 0, 1.5));
    const { x, z } = spotAtHand(world, sack)!;
    expect([Math.abs(x) > 1.8 || z < 0.7, Math.hypot(x, z) < 3]).toEqual([true, true]);
    // Right behind a rail across the whole room there would be floor enough, but no way to it.
    furnish({ ...piece('rail', 'sofa-back', 0, 0.6), footprintOverride: { x0: -6, x1: 6, z0: 0.45, z1: 0.75 } });
    expect(spotAtHand(world, sack)!.z).toBeLessThan(0.5);
  });
});

it('✈️ for a paper plane is as far ahead of the player as one flies, or nearer where something stands or a wall is', () => {
  const plane = piece('new', 'paper-plane');
  const at = () => spotAhead(world, plane);
  Object.assign(me, { x: 0, z: -4.5 });
  facing = 0;
  expect(at()).toEqual({ x: 0, z: 2.5 });
  furnish(piece('sofa', 'sofa-back', 0, 2.5));
  const before = at()!;
  expect([Math.abs(before.x) <= 1, before.z < 2.5 && before.z > 0]).toEqual([true, true]);
  // (Nobody throws one through a wall.)
  furnish();
  facing = Math.PI / 2;
  const side = at()!;
  expect([side.x > 4 && side.x <= 5.5, Math.abs(side.z + 4.5) <= 0.6]).toEqual([true, true]);
  // (It goes where the fox is drawn looking.)
  turned = 0.3;
  expect(at()).toEqual(side);
  turned = 0;
  // (Through the fox's eyes one may look another way than it stands.)
  expect(spotAhead(world, plane, { x: 0, z: 0.1 })).toEqual({ x: 0, z: 2.5 });
  facing = Math.PI;
  expect(at()).toBeNull();
  Object.assign(me, { x: 0, z: 0 });
  facing = 0;
});

it('✈️ and it flies through nothing, nor further than it can', () => {
  const plane = piece('new', 'paper-plane');
  const at = () => spotAhead(world, plane);
  furnish();
  Object.assign(me, { x: 0, z: -4.2 });
  const far = at()!;
  expect([Math.hypot(far.x, far.z + 4.2) <= 7, far.z > 2]).toEqual([true, true]);
  // A cabinet that a fox walks around, as high as this…
  const cabinet = (tall: number, more: Partial<THREE.MeshBasicMaterialParameters> = {}) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, tall, 1), new THREE.MeshBasicMaterial(more));
    box.position.y = tall / 2;
    const group = new THREE.Group().add(box);
    group.position.set(0, 0, -1.5);
    return group;
  };
  furnish(piece('box', 'lamp-table', 0, -1.5));
  drawn.set('box', cabinet(1.9));
  expect(at()!.z).toBeLessThan(-2);
  // …also where its mesh isn't shown, as World does with all of them for who looks at the room from outside…
  drawn.get('box')!.children[0].visible = false;
  expect(at()!.z).toBeLessThan(-2);
  // …or if it is as thin as the pole of a parasol, whichever part of the plane that would hit, also where one mesh has many of them…
  for (const x of [0, 0.08, -0.2]) {
    const pole = new THREE.CylinderGeometry(0.02, 0.02, 1.9, 6);
    const many = new THREE.InstancedMesh(pole, new THREE.MeshBasicMaterial(), 2);
    many.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    many.setMatrixAt(1, new THREE.Matrix4().makeTranslation(x, 0.95, -1.5));
    const one = new THREE.Mesh(pole, new THREE.MeshBasicMaterial());
    one.position.set(x, 0.95, -1.5);
    for (const thin of [one, many]) {
      drawn.set('box', new THREE.Group().add(thin));
      const to = at()!;
      expect(to.z < -2 || Math.abs(to.x) > 0.2).toBe(true);
      expect(fliesClear({ from: me, to: { x: 0, z: 2.8 } }, solidAhead(drawn.values(), me, 0))).toBe(false);
    }
  }
  // …but not if it is so low that it flies over it, or only there to be clicked, or hidden.
  const turned = cabinet(1.9);
  turned.visible = false;
  for (const other of [cabinet(0.5), cabinet(1.9, { colorWrite: false }), turned]) {
    drawn.set('box', other);
    expect(at()!.z).toBeGreaterThan(2);
  }
  // (All of the floor around a pool is a deck that is a little higher.)
  furnish(piece('pool', 'lazy-pool'));
  const deck = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.157, 2.3), new THREE.MeshBasicMaterial());
  deck.position.set(0, 0.0785, -4.05);
  drawn.set('box', new THREE.Group().add(deck));
  me.x = -4.5;
  facing = Math.PI / 2;
  expect(at()!.x).toBeGreaterThan(1);
  furnish();
  expect(at()).toBeNull();
  facing = 0;
  drawn.clear();
  Object.assign(me, { x: 0, z: 0 });
});

it('is not in front of what the player looks at, unless there is no other', () => {
  const free = (sight?: Parameters<typeof spotFacingPlayer>[2]) => { const at = spotFacingPlayer(world, piece('new', 'gas-can'), sight); return at && [at.x, at.z]; };
  const [west, east] = [{ x: -3, z: -0.5 }, { x: 3, z: -0.5 }];
  // That is the nearest to a player in the middle of the room, and it is in the way of one who looks west.
  expect([free(), free({ eye: me, anchor: east }), free({ eye: west, anchor: west })]).toEqual([[-1.5, -0.5], [-1.5, -0.5], [-1.5, -0.5]]);
  expect([free({ eye: me, anchor: west }), free({ eye: west, anchor: me })]).toEqual([[-0.5, -1.5], [-0.5, -1.5]]);
  // With tables all over but for two rows there is no other.
  const row = Array.from({ length: 12 }, (_, i) => i - 5.5);
  furnish(...row.flatMap((x) => row.filter((z) => Math.abs(z) > 1).map((z) => piece(`t${x}${z}`, 'lamp-table', x, z))));
  expect([free(), free({ eye: { x: 6, z: 0 }, anchor: { x: -6, z: 0 } })]).toEqual([[-1.5, -0.5], [-1.5, -0.5]]);
});

describe('a quad vat, 10 by 2 m', () => {
  const quad = () => spotForQuad(world, piece('new', 'quad-vat'));
  const line = [-5, -3, -1, 1, 3, 5];
  it('has its front to the player, and the floor before it is free', () => {
    const at = quad()!;
    expect([Math.abs(at.x), at.z, at.rot]).toEqual([0, -2, 0]);
    // A table there, with the player beside it: it looks at them from the side, where nothing is in front of it.
    furnish(piece('t', 'lamp-table', 2.5, -0.5));
    expect([quad()!.x, quad()!.rot]).toEqual([-2, 1]);
    // And between rows of them there is the floor for it, but none to step out on.
    furnish(...line.flatMap((x) => [-4.5, -1.5, 1.5, 4.5].map((z) => piece(`t${x},${z}`, 'lamp-table', x + 0.5, z))));
    expect(quad()).toBeNull();
  });
  it('is turned as the free floor is', () => {
    others = line.map((x) => ({ x, z: -3 })).concat(line.map((x) => ({ x, z: 3 })), [{ x: -5, z: 0 }, { x: -3, z: 0 }]);
    expect(quad()).toBeNull();
    others = [-5, -3, -1, 1, 3, 5].map((z) => ({ x: -3, z }));
    expect(quad()!.rot! % 2).toBe(1);
  });
  it('and has no place where somebody is in every one', () => {
    others = line.flatMap((x) => line.map((z) => ({ x, z })));
    expect(quad()).toBeNull();
  });
});
