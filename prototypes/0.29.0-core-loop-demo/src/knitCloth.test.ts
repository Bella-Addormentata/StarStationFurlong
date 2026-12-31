/**
 * 🧶 A knit on something in a room (knitCloth.ts).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { blank, packStitches, startWith, type Yarns } from './knit';
import { knitCloth } from './knitCloth';
import { FABRIC_W } from './knitPaint';
import { plain } from './yarn';

/** What was painted last on each canvas. */
const painted = new Map<unknown, Uint8ClampedArray>();
beforeAll(() => {
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray) {} });
  vi.stubGlobal('document', { createElement: () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ putImageData: ({ data }: { data: Uint8ClampedArray }) => painted.set(canvas, data) }) };
    return canvas;
  } });
});
afterAll(() => vi.unstubAllGlobals());

const stitches = packStitches(startWith('STRIPES'));
const PLAIN: Yarns = [plain('white'), plain('rust'), plain('green'), plain('black')];
const GLOWS: Yarns = [plain('white'), plain('glow'), plain('green'), plain('black')];
const at = (map: THREE.Texture | null, x: number, y: number): number[] => [...painted.get(map!.image)!.slice((y * FABRIC_W + x) * 4, (y * FABRIC_W + x) * 4 + 3)];

it('a thing has the picture of it, and some light of its own', () => {
  const thing = new THREE.MeshStandardMaterial();
  const cloth = knitCloth(thing, 0.2);
  expect(cloth.show({ yarns: PLAIN, stitches })).toBe(true);
  expect([thing.emissiveMap === thing.map, thing.emissiveIntensity]).toEqual([true, 0.2]);
  // Nothing is painted anew for the same one, nor for what is no knit.
  expect(cloth.show({ yarns: PLAIN, stitches })).toBe(false);
  expect(cloth.show({ yarns: PLAIN, stitches: 'x' })).toBe(false);
});

it('yarn that glows gives off all of its color, and stops with the next knit', () => {
  const thing = new THREE.MeshToonMaterial();
  const cloth = knitCloth(thing, 0.2);
  cloth.upTo(0.5);
  cloth.show({ yarns: GLOWS, stitches });
  expect([thing.emissiveMap === thing.map, thing.emissiveIntensity, thing.emissiveMap!.repeat.y]).toEqual([false, 1, 0.5]);
  // The first four rows are white, and the next four glow.
  expect(at(thing.emissiveMap, 0, 4 * 6)).toEqual(at(thing.map, 0, 4 * 6));
  expect(at(thing.emissiveMap, 0, 0)[0]).toBeLessThan(0.6 * at(thing.map, 0, 0)[0]);
  cloth.upTo(1);
  expect([thing.map, thing.emissiveMap].map((map) => map!.repeat.y)).toEqual([1, 1]);
  // (That it is one of the four yarns is not enough: it has to be in it.)
  cloth.show({ yarns: GLOWS, stitches: packStitches(blank()) });
  expect([thing.emissiveMap === thing.map, thing.emissiveIntensity]).toEqual([true, 0.2]);
  cloth.dispose();
});
