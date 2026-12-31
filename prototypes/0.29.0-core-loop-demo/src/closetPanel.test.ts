/**
 * 🧵 Clothes in words (closetPanel.ts).
 */
import { expect, it } from 'vitest';
import { closetPart, garmentPart, madeBy, notOnWords } from './closetPanel';
import { readyCuts } from './cuts';
import type { Garment } from './garment';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';

const [ann, bo] = [{ key: 'ann', name: 'Ann' }, { key: 'bo', name: 'Bo <b>' }];
const [cut] = readyCuts();
const garment: Garment = { cut, knit: KNITS[1], by: ann };
const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const presses = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

it('says who sewed it, and whose pattern and knit that is, where these are others', () => {
  expect(madeBy(garment)).toBe('sewn by Ann, out of STRIPES');
  expect(madeBy({ ...garment, cut: { ...cut, by: bo }, knit: { ...KNITS[1], by: bo, name: 'WAVES' } })).toBe('sewn by Ann, cut to a pattern of Bo <b>’s, out of WAVES, that Bo <b> drew');
  expect(madeBy({ ...garment, cut: { ...cut, by: ann }, knit: { ...KNITS[1], by: ann } })).toBe('sewn by Ann, out of STRIPES');
});

it('in its box: what it is, and to put it on or unravel it for who may open that', () => {
  const html = garmentPart({ ...garment, by: bo }, goodsOf(KNITS[1]), 'pic', { open: true, sure: false });
  expect(words(html)).toMatch(/SWEATER , sewn by Bo &lt;b&gt;, out of STRIPES\. It is made of .+ and 1 white cotton yarn\. PUT IT ON UNRAVEL IT$/);
  expect([presses(html), html.includes('src="pic"')]).toEqual([['wear', 'apart'], true]);
  expect(presses(garmentPart(garment, goodsOf(KNITS[1]), '', { open: false, sure: false }))).toEqual([]);
  expect(words(garmentPart(garment, goodsOf(KNITS[1]), '', { open: true, sure: true }))).toContain('PRESS AGAIN: ONLY COTTON AND DYES ARE LEFT THEN');
});

it('on the PACK page: all of them, the one that is on, and the one in the arms', () => {
  expect(closetPart([], null, () => '')).toBe('');
  const html = closetPart([{ id: 'crate-a', garment, on: true }, { id: 'crate-b', garment, on: false }], garment, () => '');
  expect(words(html)).toMatch(/^🧵 YOUR CLOTHES · 2 \/ 12 PUT ON WHAT IS IN YOUR ARMS: SWEATER SWEATER .+ You have it on\. TAKE IT OFF INTO YOUR ARMS, IN ITS BOX SWEATER .+ PUT IT ON INTO YOUR ARMS, IN ITS BOX$/);
  expect(presses(html)).toEqual(['wear:hand', 'bare', 'box:crate-a', 'wear:crate-b', 'box:crate-b']);
  expect(notOnWords('clothes')).toContain('12 clothes');
  expect(notOnWords('full')).not.toBe('');
});
