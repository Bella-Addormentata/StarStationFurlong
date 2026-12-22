/**
 * 👁️ What a first-person click is on (#328).
 *
 * dorkmo: "Some games and furniture don't let you click on the and interact
 * when you are in first person mode, even though they often are used while in
 * first person." The room view reads a click off the floor under the pointer;
 * from the player's eye that floor is a metre behind the chair they clicked,
 * and the door on the far wall lines up behind the cashier. These cases pin
 * the rule that replaced it: the nearest piece under the pointer is the one,
 * and on it the nearest place to sit.
 */

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { FURNITURE, FURNITURE_DEFS, buildItemGroup, type FurnitureItem, type FurnitureKind } from './furniture';
import { rebuildObstacles } from './obstacles';
import { rebakeWalkableGrid } from './pathfinding';
import { SEATS, findSeatAt, rebuildSeats, seatNearest } from './seats';
import { pickPiece } from './firstPersonPick';

// ── Picking ──────────────────────────────────────────────────────────────────

/** A 1 m box standing on the floor at (0, z). */
function piece(z: number, material: THREE.Material = new THREE.MeshStandardMaterial()): THREE.Group {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.5), material);
  mesh.position.y = 0.5;
  group.add(mesh);
  group.position.z = z;
  group.updateMatrixWorld(true);
  return group;
}

/** Looking along +z from a standing eye at the origin, slightly down. */
function look(dir = new THREE.Vector3(0, -0.12, 1)): THREE.Raycaster {
  return new THREE.Raycaster(new THREE.Vector3(0, 1.25, 0), dir.normalize());
}

const glass = (opacity: number): THREE.Material => new THREE.MeshStandardMaterial({ transparent: true, opacity });

describe('👁️ the piece under the pointer', () => {
  it('is the nearest one, whatever order the room holds them in', () => {
    const chair = piece(3);
    const cashier = piece(5);
    for (const pieces of [
      new Map([['chair', chair], ['cashier', cashier]]),
      new Map([['cashier', cashier], ['chair', chair]]),
    ]) {
      const hit = pickPiece(look(), pieces);
      expect(hit?.itemId).toBe('chair');
      // The point is on the piece itself, not on the floor behind it.
      expect(hit!.point.z).toBeCloseTo(2.75, 5);
      expect(hit!.point.y).toBeGreaterThan(0.5);
    }
  });

  it('is none when the pointer is on bare floor or wall', () => {
    expect(pickPiece(look(new THREE.Vector3(1, 0, 0.2)), new Map([['chair', piece(3)]]))).toBeNull();
    expect(pickPiece(look(), new Map())).toBeNull();
  });

  it('is never a part that is not drawn, on its own or by its parent', () => {
    const hiddenPart = piece(3);
    hiddenPart.children[0].visible = false;
    const hiddenPiece = piece(3);
    hiddenPiece.visible = false;
    const cashier = piece(5);
    expect(pickPiece(look(), new Map([['a', hiddenPart], ['cashier', cashier]]))?.itemId).toBe('cashier');
    expect(pickPiece(look(), new Map([['a', hiddenPiece], ['cashier', cashier]]))?.itemId).toBe('cashier');
  });

  it("looks through glass and steam to what is behind, but not through a device's own glass", () => {
    const cashier = piece(5);
    expect(pickPiece(look(), new Map([['screen', piece(3, glass(0.2))], ['cashier', cashier]]))?.itemId).toBe('cashier');
    const vat = piece(3, glass(0.2));
    vat.children[0].userData.isDevice = true;
    expect(pickPiece(look(), new Map([['vat', vat], ['cashier', cashier]]))?.itemId).toBe('vat');
    // Furniture materials are transparent for the room's fade in; solid is solid.
    expect(pickPiece(look(), new Map([['chair', piece(3, glass(1))], ['cashier', cashier]]))?.itemId).toBe('chair');
  });

  it.each([
    ['a bouquet, a photo cut out of its background', { alphaTest: 0.4 }],
    ['a neon sign, on nothing', { transparent: true, opacity: 1 }],
  ])('looks past the air around %s, but not past what is drawn', (_what, how) => {
    // A picture 2 m square, drawn in its lower right quarter alone.
    const context = {
      canvas: { width: 10, height: 10 },
      getImageData: (x: number, y: number) => ({ data: [0, 0, 0, x >= 5 && y >= 5 ? 255 : 0] }),
    };
    const canvas = { ...context.canvas, getContext: () => context } as unknown as HTMLCanvasElement;
    const material = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(canvas), ...how });
    const picture = new THREE.Group();
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    plane.position.set(0, 1, 3);
    plane.rotation.y = Math.PI; // facing the eye, whose right is -x
    picture.add(plane);
    picture.updateMatrixWorld(true);
    const door = piece(5);
    door.scale.setScalar(8);
    door.updateMatrixWorld(true);
    const pieces = new Map([['picture', picture], ['door', door]]);
    const clicked = (right: number, y: number) => pickPiece(look(new THREE.Vector3(-right, y - 1.25, 3)), pieces)?.itemId;
    expect(clicked(0.5, 0.5)).toBe('picture');
    expect(clicked(-0.5, 0.5)).toBe('door');
    expect(clicked(0.5, 1.5)).toBe('door');
    // A solid thing shows the whole of its picture, whatever its alpha.
    plane.material = new THREE.MeshStandardMaterial({ map: material.map });
    expect(clicked(-0.5, 0.5)).toBe('picture');
  });
});

// ── Where to sit on it ───────────────────────────────────────────────────────

const ORIGINAL_FURNITURE = [...FURNITURE];
const load = (items: readonly FurnitureItem[]): void => {
  FURNITURE.splice(0, FURNITURE.length, ...items);
  rebuildObstacles();
  rebakeWalkableGrid();
  rebuildSeats();
};
const at = (id: string, kind: FurnitureKind, x: number, z: number): FurnitureItem => ({ id, kind, pos: { x, z }, rot: 0, movable: true });

describe('🪑 the place to sit on the piece clicked', () => {
  beforeAll(() => load([at('bunk', 'bunk-bed', -3, 0), at('sofa', 'sofa-front', 3, 0), at('chair', 'armchair-left', 0, 3)]));
  afterAll(() => load(ORIGINAL_FURNITURE));

  it('a chair is a chair wherever it is clicked, where the floor behind it is not', () => {
    const seat = SEATS.find((s) => s.id === 'chair:0')!;
    // Its cushion, clicked from 2.5 m in front at standing eye height.
    const cushion = { x: seat.sit.x, y: 0.45, z: seat.sit.z };
    const n = { x: seat.front.x - seat.sit.x, z: seat.front.z - seat.sit.z };
    const l = Math.hypot(n.x, n.z);
    const eye = { x: seat.sit.x + (n.x / l) * 2.5, y: 1.25, z: seat.sit.z + (n.z / l) * 2.5 };
    const t = eye.y / (eye.y - cushion.y);
    const floor = { x: eye.x + (cushion.x - eye.x) * t, z: eye.z + (cushion.z - eye.z) * t };
    expect(findSeatAt(floor.x, floor.z)).toBeNull(); // what first person used to go by
    expect(seatNearest('chair', cushion)?.id).toBe('chair:0');
    expect(seatNearest('chair', { ...cushion, y: 0.9 })?.id).toBe('chair:0');
  });

  it("each berth of a bunk answers for itself, by the click's height", () => {
    const [top, bottom] = [SEATS.find((s) => s.id === 'bunk:0')!, SEATS.find((s) => s.id === 'bunk:1')!];
    expect(top.sitY).toBeGreaterThan(bottom.sitY);
    for (const x of [-0.8, 0, 0.8]) {
      expect(seatNearest('bunk', { x: -3 + x, y: 1.4, z: 0.4 })?.id).toBe('bunk:0');
      expect(seatNearest('bunk', { x: -3 + x, y: 0.2, z: 0.4 })?.id).toBe('bunk:1');
    }
  });

  it('a sofa gives the end that was clicked', () => {
    const mine = SEATS.filter((s) => s.id.startsWith('sofa:'));
    expect(mine.length).toBeGreaterThan(1);
    for (const s of mine) expect(seatNearest('sofa', { x: s.sit.x, y: 0.7, z: s.sit.z })?.id).toBe(s.id);
  });

  it("a pool's loungers are seats; its deck, water and dive board are not", () => {
    load([at('pool', 'classic-pool', 0, 0)]);
    const lounger = SEATS.find((s) => s.lie)!;
    expect(seatNearest('pool', { x: lounger.sit.x + 0.3, y: 0.4, z: lounger.sit.z - 0.3 })?.id).toBe(lounger.id);
    const water = SEATS.find((s) => s.swim)!;
    const board = SEATS.find((s) => s.dive)!;
    expect(seatNearest('pool', { x: water.sit.x, y: 0, z: water.sit.z })).toBeNull();
    expect(seatNearest('pool', { x: board.sit.x, y: board.sitY, z: board.sit.z })).toBeNull();
    expect(seatNearest('pool', { x: lounger.clickBox.x0 - 0.6, y: 0, z: lounger.sit.z })).toBeNull();
    expect(seatNearest('nobody', { x: 0, y: 0, z: 0 })).toBeNull();
  });

  afterEach(() => vi.unstubAllGlobals());

  // Every part of every chair, sofa, stool, bed and tub: no dead patch, turned
  // any way round.
  const SITTERS = (Object.keys(FURNITURE_DEFS) as FurnitureKind[]).filter((k) => {
    const { seats, device } = FURNITURE_DEFS[k];
    return seats && !device && !seats.some((s) => s.swim);
  });
  it.each(SITTERS)('%s: a click on any part of it finds a seat', (kind) => {
    // A canvas that draws nothing: a tub's tiles are painted through one.
    const ctx: Record<PropertyKey, unknown> = new Proxy({} as Record<PropertyKey, unknown>, {
      get: (target, key) => (key in target ? target[key] : () => ctx), // gradients too
    });
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
    for (const rot of [0, 1] as const) {
      const item = { ...at('it', kind, 0, 0), rot };
      load([item]);
      const group = buildItemGroup(item);
      group.updateMatrixWorld(true);
      const dead: string[] = [];
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const c = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
        if (!seatNearest('it', c)) dead.push(c.toArray().map((n) => n.toFixed(2)).join(','));
      });
      expect(dead).toEqual([]);
    }
  });
});
