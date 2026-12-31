/**
 * 🖼️ What a poster on a wall looks like (posterBuild.ts): a sheet flat on it, with tape at its corners, and on it what was printed.
 */
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { PageKind } from './bookKinds';
import type { FurnitureItem, Rot } from './furniture';
import { noOre } from './ore';

vi.stubGlobal('window', { location: { search: '' } });
const c2d = { fillStyle: '', fillRect: () => {}, strokeRect: () => {}, fillText: () => {}, measureText: () => ({ width: 9 }) };
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
const { POSTER_SIZE, POSTER_Y, showPoster } = await import('./posterBuild');
const { kindOfPrint } = await import('./books');
const { FURNITURE_DEFS, buildItemGroup } = await import('./furniture');

const hung = (rot: Rot = 0): FurnitureItem => ({ id: 'poster-a', kind: 'poster', pos: { x: 0, z: 0 }, rot, movable: true });
const poster = { what: 'poster', title: 'Race night', ink: 'rust', look: 'frame', by: { key: 'ann-key', name: 'Ann' } } as const;
const [race, moon] = [poster, { ...poster, title: 'To the moon' }].map(kindOfPrint) as PageKind[];

it('is flat on its wall, at the height of a fox’s eyes, and takes no floor', () => {
  const box = new THREE.Box3().setFromObject(buildItemGroup(hung()));
  expect([box.min.z >= 0, box.max.z < 0.06, box.max.x - box.min.x < POSTER_SIZE.w + 0.2, box.min.y > 0.9, box.max.y < 2.5]).toEqual([true, true, true, true, true]);
  const { footprint, wallMount, device } = FURNITURE_DEFS.poster;
  expect([footprint, wallMount, device?.kind, POSTER_Y]).toEqual([null, { halfW: POSTER_SIZE.w / 2 }, 'poster', 1.72]);
});

it('shows what is on it, and is blank for as long as nobody has told this game of that', () => {
  const group = buildItemGroup(hung());
  const map = (): THREE.Texture | null => {
    let found: THREE.Texture | null = null;
    group.traverse((part) => { if (part.userData.poster) found = ((part as THREE.Mesh).material as THREE.MeshStandardMaterial).map; });
    return found;
  };
  showPoster(group, undefined);
  expect(map()).toBeNull();
  showPoster(group, { ...noOre(), pagezzzzzzzzzzzz: 1 });
  expect(map()).toBeNull();
  showPoster(group, { ...noOre(), [race]: 1 });
  const first = map()!;
  expect((first.image as HTMLCanvasElement).width).toBe(256);
  showPoster(group, { ...noOre(), [race]: 1 });
  expect(map()).toBe(first);
  const gone = vi.fn();
  first.addEventListener('dispose', gone);
  showPoster(group, { ...noOre(), [moon]: 1 });
  expect([map() !== first, gone.mock.calls.length]).toEqual([true, 1]);
  showPoster(group, noOre());
  expect(map()).toBeNull();
});
