/**
 * 🧵 SEW-CAD's window: what it says, and its picture on the tube (crtSewApp.ts). What its buttons do is in cutEditor.test.ts.
 */
import { expect, it } from 'vitest';
import type { CrtScreenSurface } from './crtDeskScreen';
import { TRAIT_WORDS, layoutWord, paintSewOnTube, turnWord } from './crtSewApp';
import { MOST, TRAITS, type PieceId } from './garment';

it('has a word for all that can be chosen, and for each choice where numbers say nothing', () => {
  expect(TRAIT_WORDS.map(({ trait }) => trait).sort()).toEqual([...TRAITS].sort());
  for (const { trait, is } of TRAIT_WORDS) if (is) expect(is).toHaveLength(MOST[trait] + 1);
});

it('says how far a piece is turned, the shorter way', () => {
  expect([0, 3, 18, 36, 54, 71].map(turnWord)).toEqual(['0°', '+15°', '+90°', '180°', '−90°', '−5°']);
});

it('says what is wrong with how the pieces lie', () => {
  const on = (...ids: PieceId[]): Set<PieceId> => new Set(ids);
  expect(layoutWord({ auto: true, fits: true, wrong: on() })).toBeNull();
  expect(layoutWord({ auto: true, fits: false, wrong: on('front') })).toBe('TOO BIG FOR ONE ROLL');
  expect(layoutWord({ auto: false, fits: null, wrong: on('left') })).toBe("LEFT SLEEVE CAN'T BE CUT OUT THERE");
  expect(layoutWord({ auto: false, fits: null, wrong: on('left', 'front') })).toBe("2 PIECES CAN'T BE CUT OUT THERE");
});

it('the tube in the room has it small, inside its window, with the pieces in other colours than what is left', () => {
  const [boxes, colors] = [[] as number[][], new Set<string>()];
  const surface = { fillStyle: '', globalAlpha: 1, fillRect(this: { fillStyle: string }, ...box: number[]) { boxes.push(box); colors.add(this.fillStyle); } } as unknown as CrtScreenSurface;
  const rect = { x: 40, y: 20, w: 200, h: 150 };
  paintSewOnTube(surface, rect);
  for (const [x, y, w, h] of boxes) expect(x >= rect.x && y >= rect.y && x + w <= rect.x + rect.w && y + h <= rect.y + rect.h).toBe(true);
  // (Stripes of four yarns, on the pieces and beside them, and the letters.)
  expect(colors.size).toBe(9);
});
