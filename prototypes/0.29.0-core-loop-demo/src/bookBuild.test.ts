/**
 * 📖 What a book looks like: on a panel and in a crate (coverPaint.ts, bookBuild.ts), and in a fox's paws, shut or open (heldView.ts), for as long as it
 * stands, walks or sits.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let words: string[] = [];
const c2d = new Proxy({} as Record<PropertyKey, unknown>, { get: (target, key) => (key in target ? target[key] : () => undefined), set: (target, key, value) => { target[key] = value; return true; } });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => c2d, toDataURL: () => 'data:image/png;base64,AA' }) });
vi.stubGlobal('window', { location: { search: '' } });
vi.stubGlobal('ImageData', class {});
vi.mock('./pixelFont', async (original) => {
  const real = await original<typeof import('./pixelFont')>();
  return { ...real, drawPixelText: (ctx: never, text: string, ...at: [number, number, string]) => { words.push(text); return real.drawPixelText(ctx, text, ...at); } };
});
const { BOOK, buildBook, lyingBook } = await import('./bookBuild');
const { PAPER } = await import('./bookKinds');
const { kindOfPrint } = await import('./books');
const { coverImage, inLines, paintCover } = await import('./coverPaint');
const { buildPrint, buildSpool } = await import('./heldView');
const { Holding } = await import('./holding');
const { KNITS } = await import('./knitTestKit');
const { plain } = await import('./yarn');
const { VoxelCharacter } = await import('./voxelCharacter');

const text = { what: 'skill', skill: 'electronics', vol: 3, to: 70, title: 'Boards & motors for everybody', by: { key: 'ann-key', name: 'Ann' } } as const;
const [pages, card, wool] = [text, { ...text, cover: 'card' as const }, { ...text, cover: KNITS[2] }].map(kindOfPrint);
beforeEach(() => { words = []; });

describe('its cover', () => {
  it('has the title, the levels and the author on it', () => {
    for (const book of [text, { ...text, cover: 'card' as const }, { ...text, cover: KNITS[1] }]) {
      words = [];
      paintCover(c2d as never, book);
      expect(words).toEqual(['Boards & motors', 'for everybody', '50-70', 'Ann']);
    }
    expect(coverImage(card)).toMatch(/^<img src="data:image\/png;base64,AA" alt="ELECTRONICS 3" width="42" height="56"/);
    expect(coverImage('bookaaaaaaaaaaaa')).toBe('');
  });
  it('breaks a title between words, and cuts one that is too long', () => {
    expect([inLines('Hot metal', 16, 3), inLines('a b c d e f', 3, 2)]).toEqual([['Hot metal'], ['a b', expect.stringMatching(/^c/)]]);
    for (const line of inLines('Donaudampfschifffahrtsgesellschaft in space', 16, 3)) expect([...line].length).toBeLessThanOrEqual(16);
  });
});

describe('in the paws', () => {
  it('is as big whatever it is bound in, and nothing is left of it', () => {
    for (const kind of [PAPER, pages, card, wool, 'bookaaaaaaaaaaaa'] as const) for (const open of [false, true]) {
      const book = buildBook(kind, open);
      const size = new THREE.Box3().setFromObject(book.group).getSize(new THREE.Vector3());
      expect(Math.max(size.x, size.y, size.z), kind).toBeLessThan(open ? 2.2 * BOOK.wide : 1.2 * BOOK.tall);
      const gone = vi.fn();
      book.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.addEventListener('dispose', gone); });
      let meshes = 0;
      book.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
      const parent = new THREE.Group().add(book.group);
      book.dispose();
      expect([gone.mock.calls.length, parent.children.length]).toEqual([meshes, 0]);
    }
  });

  it('stays in the paws of a fox that sits down, which yarn does not', () => {
    let clock = 5000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const fox = new VoxelCharacter(new THREE.Scene());
    const step = (state: 'idle' | 'sit_chair' | 'walk'): void => {
      fox.setState(state, 0);
      for (let i = 0; i < 10; i++) { clock += 16; fox.update(); }
    };
    const view = buildPrint(card as never, true);
    fox.hold(view);
    step('idle');
    expect(view.group.visible).toBe(true);
    step('sit_chair');
    expect(view.group.visible).toBe(true);
    const spool = buildSpool(plain('blue'));
    fox.hold(spool);
    step('sit_chair');
    expect(spool.group.visible).toBe(false);
    vi.restoreAllMocks();
  });

  it('looks like itself as soon as the game knows what is in it', async () => {
    // Another game wrote it, and this one hears of it a little later.
    const theirs = { ...text, title: 'Theirs', cover: 'card' as const };
    const { learnPrint } = await import('./books');
    vi.resetModules();
    const kind = (await import('./books')).kindOfPrint(theirs);
    const held: unknown[] = [];
    const holding = new Holding({ hold: (one) => { held.push(one); } });
    holding.show(null, kind, null, true);
    holding.tend();
    expect(held).toHaveLength(1);
    expect(learnPrint(kind, theirs)).toBe(true);
    holding.tend();
    holding.tend();
    expect(held).toHaveLength(2);
    // It has something else by the time.
    holding.show(null, 'bookcccccccccccc');
    holding.show(null);
    holding.tend();
    expect(held.slice(3)).toEqual([null]);
  });
});

it('in a crate it is as long and as high as it is said to be', () => {
  const { cover, leaves } = lyingBook(0.2, 0.08);
  const [out, inside] = [cover, leaves].map((geometry) => { geometry.computeBoundingBox(); return geometry.boundingBox!; });
  expect([out.min.y, out.max.y, out.max.x - out.min.x]).toEqual([expect.closeTo(0), expect.closeTo(0.08), expect.closeTo(0.2)]);
  expect([inside.min.y > 0, inside.max.y < 0.08]).toEqual([true, true]);
});
