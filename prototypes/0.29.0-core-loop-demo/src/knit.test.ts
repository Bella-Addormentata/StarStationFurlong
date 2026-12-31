/**
 * 🧶 A knit: its stitches, what they are drawn with, and what it takes to make it (knit.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  DYES, KNIT_H, KNIT_W, PURL, REPEATS, STARTS, asKnit, asPattern, asYarns, at, blank, drawn, isPurl, lineOf, mirrored, packStitches, patchOf, repeated, startWith, takesOf, unpackStitches,
  yarnOf, yarnsIn, type Knit,
} from './knit';

const knit = (over: Partial<Knit> = {}): Knit => ({ name: 'ZIGZAG', by: { key: 'robin', name: 'Robin' }, yarns: ['white', 'rust', 'blue', 'black'], stitches: packStitches(startWith('FAIR ISLE')), ...over });

describe('its stitches', () => {
  it('go into a record and come out as they were, purl ones too', () => {
    const all = Uint8Array.from({ length: KNIT_W * KNIT_H }, (_, i) => (i * 7 + (i >> 5)) % 8);
    const packed = packStitches(all);
    expect(packed).toMatch(/^[\w-]{1536}$/);
    expect(unpackStitches(packed)).toEqual(all);
    expect([yarnOf(PURL | 2), isPurl(PURL | 2), isPurl(2)]).toEqual([2, true, false]);
  });

  it('are nothing else that somebody may have written', () => {
    const packed = packStitches(blank());
    for (const not of [undefined, null, 7, '', packed.slice(1), `${packed}A`, `${packed.slice(1)}!`, [packed]]) expect(unpackStitches(not)).toBeNull();
  });
});

it('one out of a record is whole, or none', () => {
  expect(asKnit(knit())).toEqual(knit());
  expect(asKnit({ ...knit(), more: 1, name: 'x'.repeat(99) })).toEqual(knit({ name: 'x'.repeat(24) }));
  expect(asKnit({ ...knit(), name: 7 })?.name).toBe('A KNIT');
  for (const not of [null, 7, {}, { ...knit(), by: 'robin' }, { ...knit(), yarns: ['white'] }, { ...knit(), yarns: ['white', 'rust', 'blue', 'constructor'] }, { ...knit(), stitches: 'AA' }]) expect(asKnit(not)).toBeNull();
  // A pattern is the same without colors, and four yarns are nothing else.
  const { yarns, ...pattern } = knit();
  expect([asPattern(knit()), asPattern(pattern), asKnit(pattern), asPattern({ ...pattern, stitches: 'AA' })]).toEqual([pattern, pattern, null, null]);
  expect([asYarns([...yarns]), asYarns([...yarns, 'rust']), asYarns('white'), asYarns(['white', 'rust', 'blue', 7])]).toEqual([yarns, null, null, null]);
});

it('takes cotton, and each colour that is in it once', () => {
  expect(takesOf(knit())).toEqual({ cotton: 4, ores: { iron: 1, silica: 1, copper: 1, anorthite: 1 }, co2: 1 });
  // Yarns that are not in it take nothing, nor does a colour that is on two of them take more.
  expect(takesOf(knit({ stitches: packStitches(blank()) }))).toEqual({ cotton: 4, ores: {}, co2: 0 });
  expect(takesOf(knit({ yarns: ['rust', 'rust', 'ochre', 'green'] }))).toEqual({ cotton: 4, ores: { iron: 2, anorthite: 1, copper: 1 }, co2: 0 });
  // And no two colours are made of the same.
  expect(new Set(DYES.map((dye) => JSON.stringify([dye.ores, 'co2' in dye]))).size).toBe(DYES.length);
});

describe('drawing on it', () => {
  it('a line has no gaps, and ends at the edge', () => {
    expect(lineOf([1, 1], [4, 2])).toEqual([[1, 1], [2, 1], [3, 2], [4, 2]]);
    expect(lineOf([5, 5], [5, 5])).toEqual([[5, 5]]);
    expect(lineOf([62, 0], [70, 0])).toEqual([[62, 0], [63, 0]]);
  });

  it('a fill goes as far as the stitches look the same', () => {
    const ring = drawn(blank(), [...lineOf([2, 2], [5, 2]), ...lineOf([2, 5], [5, 5]), ...lineOf([2, 2], [2, 5]), ...lineOf([5, 2], [5, 5])], 1);
    expect(patchOf(ring, 3, 3).sort()).toEqual([[3, 3], [3, 4], [4, 3], [4, 4]]);
    expect(patchOf(ring, 2, 2)).toHaveLength(12);
    expect(patchOf(ring, 0, 0)).toHaveLength(KNIT_W * KNIT_H - 16);
    expect(patchOf(ring, -1, 0)).toEqual([]);
  });

  it('a mirror draws it on the other side as well, and what is outside is on neither', () => {
    expect(mirrored([[0, 3], [31, 4]])).toEqual([[0, 3], [63, 3], [31, 4], [32, 4]]);
    const all = drawn(blank(), mirrored([[1, 0], [-1, 0]]), PURL | 3);
    expect([all[at(1, 0)], all[at(62, 0)], all.filter((n) => n > 0).length]).toEqual([7, 7, 2]);
  });

  it('a repeat has its corner everywhere, and leaves what it was made of alone', () => {
    const one = drawn(blank(), [[1, 2], [20, 20]], 2);
    for (const size of REPEATS) {
      const all = repeated(one, size);
      expect(all[at(1 + size, 2)]).toBe(2);
      expect(repeated(all, size)).toEqual(all);
    }
    expect(repeated(one, 8).filter((n) => n > 0)).toHaveLength(8 * 6);
    expect(one.filter((n) => n > 0)).toHaveLength(2);
  });
});

it('a new one begins blank, or with a pattern that is whole at its edges', () => {
  expect(STARTS.map((start) => yarnsIn(startWith(start)).length)).toEqual([1, 4, 4]);
  for (const start of STARTS) expect(repeated(startWith(start), 16)).toEqual(startWith(start));
});
