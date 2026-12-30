/**
 * 🧶 What the KNITTING MACHINE's panel says (knittingPanel.ts), and the box of a roll (benchPanel.ts boxPart).
 */
import { expect, it } from 'vitest';
import { boxPart } from './benchPanel';
import type { Knit } from './knit';
import { KNIT_MS, PATTERNS, goodsOf } from './knitting';
import { knitOf, knitRefusal, knittingPanelHtml, type KnittingState } from './knittingPanel';
import { noMaterials } from './moduleBuild';
import { noOre } from './ore';

const ANN = { key: 'ann-key', name: 'Ann <b>' };
const MINE: Knit = { ...PATTERNS[2], name: 'FOX <i>', by: ANN };
const of = (over: Partial<KnittingState> = {}): KnittingState => ({
  on: null, me: ANN.key, now: 0, blocked: null, mayStop: false, sure: false, kept: [], pack: { ...noOre(), cotton: 5, iron: 1 }, co2: 0, refused: '', picture: () => 'data:image/png;base64,AA', ...over,
});
const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const presses = (html: string): string[] => [...html.matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what);

it('shows the patterns that it comes with, and what each takes of what there is', () => {
  const html = knittingPanelHtml(of());
  expect(text(html)).toContain('4/4 cotton');
  expect(text(html)).toMatch(/FAIR ISLE 4\/4 cotton , 0\/1 copper ore , 1\/1 iron ore , 0\/1 CO₂/);
  // Only what there is enough for can be begun.
  expect(presses(html)).toEqual(['knit:own0']);
  expect(text(html)).toMatch(/Draw a pattern of your own with KNIT-CAD/);
});

it('has the player’s own first, by the names that they gave them', () => {
  const html = knittingPanelHtml(of({ kept: [{ id: 'k1', knit: MINE }], pack: { ...noOre(), cotton: 50, iron: 9, copper: 9 }, co2: 1.5 }));
  expect(presses(html)).toEqual(['knit:k1', 'knit:own0', 'knit:own1', 'knit:own2']);
  expect(html).toContain('FOX &lt;i&gt;');
  expect(html).not.toContain('<i>');
  expect(text(html)).not.toMatch(/Draw a pattern/);
  expect([knitOf('k1', [{ id: 'k1', knit: MINE }]), knitOf('own1', []), knitOf('k1', [])]).toEqual([MINE, PATTERNS[1], undefined]);
});

it('says how far it is, for whom, and lets whoever may call it off, after a second press', () => {
  const on = { by: ANN, at: 0, box: 'crate-a', knit: MINE };
  const mine = knittingPanelHtml(of({ on, now: KNIT_MS / 2, mayStop: true }));
  expect(text(mine)).toMatch(/IT KNITS YOUR FOX.*24 \/ 48.*2 min to go/);
  expect(presses(mine)).toEqual(['off']);
  expect(text(knittingPanelHtml(of({ on, now: 5, mayStop: true, sure: true })))).toMatch(/PRESS AGAIN/);
  const theirs = knittingPanelHtml(of({ on, now: 5, me: 'bo-key' }));
  expect(theirs).toContain('IT KNITS FOR ANN &lt;B&gt;:');
  expect(presses(theirs)).toEqual([]);
  expect(text(knittingPanelHtml(of({ on, now: KNIT_MS, blocked: 'there is no free floor near the bench', mayStop: true })))).toMatch(/can’t be put down yet: there is no free floor/);
});

it('has words for whatever came of a button', () => {
  for (const why of ['coming', 'gone', 'busy', 'lacks', 'no co2', 'unsaved'] as const) expect(knitRefusal(why)).toMatch(/\.$/);
});

it('a roll in its box says what it is, who drew it, and that it can lie as a rug', () => {
  const box = { kind: 'fabric', parts: noMaterials(), goods: goodsOf(MINE), knit: MINE };
  const open = boxPart(box, { why: null, open: true, sure: false });
  expect(text(open)).toMatch(/a roll of fabric, drawn by Ann &lt;b&gt;. It is made of 1 iron ore, 1 copper ore and 4 cotton\. LAY IT OUT AS A RUG UNRAVEL IT/);
  expect(presses(open)).toEqual(['unpack', 'apart']);
  expect(presses(boxPart(box, { why: 'shut', open: false, sure: false }))).toEqual([]);
  const away = boxPart(box, { why: 'not yours', open: true, sure: true });
  expect(presses(away)).toEqual(['apart']);
  expect(text(away)).toMatch(/PRESS AGAIN/);
  expect(text(boxPart({ ...box, knit: PATTERNS[0], goods: goodsOf(PATTERNS[0]) }, { why: null, open: true, sure: false }))).not.toMatch(/drawn by/);
});
