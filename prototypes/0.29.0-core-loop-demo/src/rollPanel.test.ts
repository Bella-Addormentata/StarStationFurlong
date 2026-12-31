/**
 * 🧶 Rolls of fabric in words and pictures (rollPanel.ts), as every panel shows them that has some.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { PILE_LIMIT } from './crates';
import { KNITS } from './knitTestKit';
import { oreOf } from './ore';
import type { RollKind } from './rollKinds';
import { pilePart, rollChip, rollPicture, rollRefusal, rollRow, yarnsOf, type PileState } from './rollPanel';
import { rollOf } from './rolls';

beforeEach(() => { vi.stubGlobal('document', { createElement: () => ({ getContext: () => null, toDataURL: () => 'data:image/png;base64,x' }) }); });
const [plain, , isle] = KNITS.map(rollOf);
const unknown: RollKind = 'rollaaaaaaaaaaaa';
const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const presses = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);
const pile = (over: Partial<PileState> = {}): string => pilePart({ ore: oreOf({ [isle]: 2, [plain]: 1 }), opens: true, lays: true, sure: null, own: [], full: false, uses: true, ...over });

it('a pile has a row for each kind, with its yarns, and what the player can do with one', () => {
  const html = pile();
  expect(words(html)).toMatch(/^ROLLS ON ONE ANOTHER 3 \/ 10 2 rolls of FAIR ISLE White cotton, .+ yarn TAKE IT LAY AS RUG UNRAVEL Roll of PLAIN White cotton yarn TAKE IT LAY AS RUG UNRAVEL A roll that you take is in your paws\./);
  expect(presses(html)).toEqual([isle, plain].flatMap((kind) => [`out1:${kind}`, `rug:${kind}`, `ravel:${kind}`]));
  expect(PILE_LIMIT).toBe(10);
});

it('offers no more than they may do', () => {
  expect(presses(pile({ lays: false }))).toEqual([isle, plain].flatMap((kind) => [`out1:${kind}`, `ravel:${kind}`]));
  expect([presses(pile({ opens: false })), words(pile({ opens: false }))]).toEqual([[], expect.not.stringContaining('in your paws')]);
  // Nobody can make something of one that they don't know; it can be carried all the same.
  expect(presses(pile({ ore: oreOf({ [unknown]: 1 }) }))).toEqual([`out1:${unknown}`]);
  expect(words(pile({ ore: oreOf({ [unknown]: 1 }) }))).toContain('Roll of fabric TAKE IT');
});

it('asks once more before one is unraveled', () => {
  expect(words(pile({ sure: plain }))).toMatch(/FAIR ISLE .* UNRAVEL Roll of PLAIN .* PRESS AGAIN: ONLY ITS YARN IS LEFT THEN/);
});

it('has the player put one of theirs on top, for as long as there is room', () => {
  expect(presses(pile({ own: [plain, isle] })).slice(-2)).toEqual([`in1:${plain}`, `in1:${isle}`]);
  expect(words(pile({ own: [plain] }))).toMatch(/PUT ONE OF YOURS ON TOP PLAIN$/);
  const full = pile({ own: [plain], full: true });
  expect([presses(full).some((what) => what.startsWith('in1')), words(full).endsWith('No more go on this pile.')]).toEqual([false, true]);
  expect(words(pile({ own: [plain], uses: false }))).not.toContain('ON TOP');
});

it('shows what is on each, wherever there is one', () => {
  expect([rollPicture(isle).startsWith('<img src="data:image/png'), rollPicture(unknown)]).toEqual([true, '']);
  expect([presses(rollChip(isle, 'hold:x')), words(rollChip(isle, 'hold:x')), words(rollChip(isle, 'x', false, '+ 1'))]).toEqual([['hold:x'], 'FAIR ISLE', '+ 1']);
  expect([yarnsOf(plain), yarnsOf(unknown)]).toEqual(['white cotton yarn', '']);
  expect([words(rollRow(plain, 1, [])), presses(rollRow(plain, 1, []))]).toEqual(['Roll of PLAIN White cotton yarn', []]);
  for (const why of ['coming', 'gone', 'shut', 'unknown', 'unsaved', 'no floor'] as const) expect(rollRefusal(why)).toMatch(/\.$/);
});
