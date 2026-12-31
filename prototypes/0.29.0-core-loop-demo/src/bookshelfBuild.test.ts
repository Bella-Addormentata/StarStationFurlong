/**
 * 📚 What a bookshelf looks like (bookshelfBuild.ts): a spine for each book, inside the case, in the colours of its cover.
 */
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { BookKind } from './bookKinds';
import type { FurnitureItem, Rot } from './furniture';
import { noOre } from './ore';

vi.stubGlobal('window', { location: { search: '' } });
const c2d = { fillRect: () => {}, strokeRect: () => {}, fillText: () => {}, measureText: () => ({ width: 9 }) };
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
const { showShelf, spinesOf } = await import('./bookshelfBuild');
const { CARD, coverColors, kindOfPrint } = await import('./books');
const { SHELF_LIMIT } = await import('./crates');
const { FURNITURE_DEFS, buildItemGroup, itemAabb } = await import('./furniture');
const { KNITS } = await import('./knitTestKit');

const shelf = (rot: Rot = 0): FurnitureItem => ({ id: 'shelf', kind: 'bookshelf', pos: { x: 0, z: 0 }, rot, movable: true });
const book = { what: 'skill', skill: 'metalwork', vol: 1, to: 25, title: 'Hot metal', by: { key: 'ann-key', name: 'Ann' } } as const;
const [card, knit] = [{ ...book, cover: 'card' as const }, { ...book, cover: KNITS[2] }].map(kindOfPrint) as BookKind[];

function built(ore = {}): { group: THREE.Group; books: THREE.InstancedMesh[]; boxes: THREE.Box3[] } {
  const group = buildItemGroup(shelf());
  showShelf(group, { ...noOre(), ...ore });
  group.updateMatrixWorld(true);
  const books: THREE.InstancedMesh[] = [];
  group.traverse((part) => { if ((part as THREE.InstancedMesh).isInstancedMesh) books.push(part as THREE.InstancedMesh); });
  const boxes = Array.from({ length: books[0].count }, (_, i) => {
    const at = new THREE.Matrix4();
    books[0].getMatrixAt(i, at);
    books[0].geometry.computeBoundingBox();
    return books[0].geometry.boundingBox!.clone().applyMatrix4(at);
  });
  return { group, books, boxes };
}

it('stands on one square of floor, with its back to the wall, as high as a fox can see', () => {
  expect(itemAabb(shelf())).toEqual({ x0: -0.5, x1: 0.5, z0: -0.5, z1: 0.5 });
  const box = new THREE.Box3().setFromObject(built().group);
  expect([box.min.x >= -0.501, box.max.x <= 0.501, box.max.z <= 0.5, box.max.z > 0.45, box.min.y > -1e-6, box.max.y < 2.2]).toEqual([true, true, true, true, true, true]);
  const { device, footprint } = FURNITURE_DEFS.bookshelf;
  expect([device?.kind, footprint, device!.front.z < -0.5]).toEqual(['bookshelf', { w: 1, d: 1 }, true]);
});

it('has a spine for each book, each at its own place inside, the first at eye level', () => {
  expect(built().books.map(({ count }) => count)).toEqual([0, 0]);
  const { books, boxes } = built({ [card]: 3, [knit]: SHELF_LIMIT - 3 });
  expect([books.map(({ count }) => count), books.every(({ count }) => count === SHELF_LIMIT)]).toEqual([[40, 40], true]);
  for (const [i, one] of boxes.entries()) {
    expect([one.min.x > -0.445, one.max.x < 0.445, one.min.z > 0.06, one.max.z < 0.46, one.max.y < 2.06, one.min.y > 0.1]).toEqual([true, true, true, true, true, true]);
    const inside = one.clone().expandByScalar(-1e-6);
    expect(boxes.slice(i + 1).some((other) => other.intersectsBox(inside))).toBe(false);
  }
  expect([boxes[0].min.y > 0.9, boxes[0].min.y < 1.3]).toEqual([true, true]);
  // From the left to the right, for who stands before it.
  expect(boxes[0].min.x).toBeGreaterThan(boxes[1].min.x);
});

it('has them in the colours of their covers, and of one that nobody told of yet in white', () => {
  const spines = spinesOf({ ...noOre(), [card]: 2, iron: 4, [knit]: 1, pageblank: 3, bookaaaaaaaaaaaa: 1 });
  expect(spines.map(([cover]) => cover).sort()).toEqual([CARD.metalwork, CARD.metalwork, coverColors({ what: 'skill', skill: 'metalwork', vol: 1, to: 25, title: '', by: { key: '', name: '' }, cover: KNITS[2] })[0], 0xf4efe2].sort());
  expect([spines.every(([, , tall]) => tall > 0.8 && tall <= 1), spinesOf(undefined), spinesOf({ ...noOre(), [card]: 99 }).length]).toEqual([true, [], SHELF_LIMIT]);
});
