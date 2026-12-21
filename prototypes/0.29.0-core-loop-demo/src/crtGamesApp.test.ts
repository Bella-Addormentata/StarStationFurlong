import { describe, expect, it } from 'vitest';
import { snakeFit } from './crtGamesApp';
import { SNAKE_H, SNAKE_W } from './crtSnake';

describe('SNAKE field size', () => {
  it('scales the usual field up by the largest whole number that fits', () => {
    expect(snakeFit(600, 400)).toEqual({ cell: 8, k: 2 });
    expect(snakeFit(800, 330)).toEqual({ cell: 8, k: 2 });
    expect(snakeFit(256, 160)).toEqual({ cell: 8, k: 1 });
  });

  it('draws smaller square cells where the usual field would not fit (the glass at its narrowest)', () => {
    for (const [w, h] of [[244, 188], [324, 111], [140, 90]] as const) {
      const f = snakeFit(w, h);
      expect(f.k).toBe(1);
      expect(Number.isInteger(f.cell)).toBe(true);
      expect(f.cell).toBeLessThan(8);
      expect(SNAKE_W * f.cell).toBeLessThanOrEqual(w);
      expect(SNAKE_H * f.cell).toBeLessThanOrEqual(h);
      // As big as fits: one more pixel a cell would not.
      expect(SNAKE_W * (f.cell + 1) > w || SNAKE_H * (f.cell + 1) > h).toBe(true);
    }
  });

  it('never under 2 pixels a cell, a field with no room at all too', () => {
    expect(snakeFit(20, 300)).toEqual({ cell: 2, k: 1 });
    expect(snakeFit(-4, -4)).toEqual({ cell: 2, k: 1 });
    expect(snakeFit(356, 0)).toEqual({ cell: 2, k: 1 });
    expect(snakeFit(Number.NaN, 200)).toEqual({ cell: 2, k: 1 });
  });
});
