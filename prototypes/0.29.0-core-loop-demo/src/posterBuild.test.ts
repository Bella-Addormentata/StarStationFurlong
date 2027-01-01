/**
 * 🖼️ What a poster on a wall looks like (posterBuild.ts): a sheet flat on it, with tape at its corners, and on it what was printed.
 */
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { PageKind } from './bookKinds';
import type { FurnitureItem, Rot } from './furniture';
import { DEFAULT_WALL_HEIGHT } from './hullSection';
import { noOre } from './ore';

vi.stubGlobal('window', { location: { search: '' } });
const c2d = { fillStyle: '', fillRect: () => {}, strokeRect: () => {}, fillText: () => {}, measureText: () => ({ width: 9 }) };
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d }) });
const { BANNER_SIZE, BANNER_Y, POSTER_SIZE, POSTER_Y, showPoster } = await import('./posterBuild');
const { kindOfPrint } = await import('./books');
const { FURNITURE_DEFS, buildItemGroup } = await import('./furniture');
const { DOOR_OPENING_HEIGHT } = await import('./doorLayout');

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

const sizeOn = (kind: 'poster' | 'banner', on?: PageKind): { wide: number; high: number; middle: number; tape: number[] } => {
  const group = buildItemGroup({ ...hung(), kind });
  showPoster(group, on ? { ...noOre(), [on]: 1 } : undefined);
  const [sheet, tape] = [new THREE.Box3(), [] as number[]];
  group.traverse((part) => {
    if (part.userData.poster) sheet.setFromObject(part);
    else if (part instanceof THREE.Mesh) tape.push(new THREE.Box3().setFromObject(part).getCenter(new THREE.Vector3()).y);
  });
  const size = sheet.getSize(new THREE.Vector3());
  return { wide: size.x, high: size.y, middle: sheet.getCenter(new THREE.Vector3()).y, tape: tape.sort() };
};
const near = (is: number, to: number): boolean => Math.abs(is - to) < 0.03;

it('🪧 a sign is as wide as a poster and half as high, with its tape at its corners', () => {
  const sign = kindOfPrint({ what: 'sign', title: 'To the ships', ink: 'black', look: 'frame', by: { key: 'ann-key', name: 'Ann' } }) as PageKind;
  const [plain, is, back] = [sizeOn('poster', race), sizeOn('poster', sign), sizeOn('poster')];
  expect([near(plain.high, POSTER_SIZE.h), near(is.wide, POSTER_SIZE.w), near(is.high, POSTER_SIZE.w / 2), near(is.middle, POSTER_Y), near(back.high, POSTER_SIZE.h)]).toEqual([true, true, true, true, true]);
  for (const { high, middle, tape } of [plain, is, back]) expect([tape.length, near(tape[0], middle - high / 2), near(tape[1], middle + high / 2)]).toEqual([2, true, true]);
});

it('🎉 a banner hangs over doors, on a wall that is high enough, and nothing ever hangs out of its frame', () => {
  const banner = kindOfPrint({ what: 'banner', title: 'Happy birthday', ink: 'black', look: 'flags', by: { key: 'ann-key', name: 'Ann' } }) as PageKind;
  const is = sizeOn('banner', banner);
  expect([near(is.wide, BANNER_SIZE.w), near(is.high, BANNER_SIZE.h), is.middle - is.high / 2 > DOOR_OPENING_HEIGHT, is.middle + is.high / 2 < DEFAULT_WALL_HEIGHT, is.middle === BANNER_Y]).toEqual([true, true, true, true, true]);
  // (Somebody's older game, or one that was tampered with, may have hung it up as the other.)
  const [poster, small] = [sizeOn('banner', race), sizeOn('poster', banner)];
  expect([poster.high <= BANNER_SIZE.h + 0.03, near(small.wide, POSTER_SIZE.w), small.high < 0.2]).toEqual([true, true, true]);
});

it('📒 a guest book lies open on a ledge at the height of a fox’s paws, and its pages are new only when somebody has written in it', async () => {
  const { GUESTS_SIZE, GUESTS_Y, showGuestBook } = await import('./guestBookBuild');
  const group = buildItemGroup({ ...hung(), kind: 'guest-book' });
  const box = new THREE.Box3().setFromObject(group);
  expect([box.min.z > -0.02, box.max.z < 0.5, box.max.x - box.min.x < GUESTS_SIZE.w + 0.2, box.min.y > 0.8, box.max.y < 1.5, FURNITURE_DEFS['guest-book'].footprint]).toEqual([true, true, true, true, true, null]);
  const face = (): THREE.Mesh => {
    let found: THREE.Mesh | null = null;
    group.traverse((part) => { if (part.userData.guests) found = part as THREE.Mesh; });
    return found!;
  };
  const map = () => (face().material as THREE.MeshStandardMaterial).map;
  // Its pages look up, and into the room.
  const normal = new THREE.Vector3().fromBufferAttribute(face().geometry.attributes.normal as THREE.BufferAttribute, 12);
  expect([normal.y > 0.5, normal.z > 0.3, GUESTS_Y]).toEqual([true, true, 1.12]);
  const book = { what: 'guests', title: 'Ours', ink: 'black', day: 20_000, by: { key: 'ann-key', name: 'Ann' } } as const;
  showGuestBook(group, { book: null, names: [] });
  expect(map()).toBeNull();
  showGuestBook(group, { book, names: [] });
  const first = map()!;
  expect((first.image as HTMLCanvasElement).width).toBe(352);
  showGuestBook(group, { book: { ...book }, names: [] });
  expect(map()).toBe(first);
  showGuestBook(group, { book, names: ['Bo'] });
  expect(map()).not.toBe(first);
  showGuestBook(group, { book: null, names: [] });
  expect(map()).toBeNull();
});
